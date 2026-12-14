import { localProvider, readLocalModels } from '@sedge-hq/core';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import type { Machine } from './machine';
import { makeLocalModels } from './store';

/*
 * The whole way, against a stand-in Hugging Face (one model of 3 MB, sent slowly enough to pause) and
 * a stand-in llama.cpp server, which answers as the real one does.
 */

const REPO = 'maker/Tiny-1B-GGUF';
const content = new Uint8Array(3_000_000).map((_, i) => (i * 31) % 251);
const sha256 = createHash('sha256').update(content).digest('hex');
const here: Machine = {
    name: 'Test',
    memory: 64 * 1024 ** 3,
    fast: 48 * 1024 ** 3,
    graphics: true,
    bandwidth: 400e9,
};

/** What the fake llama.cpp does: lists its presets, asks for its key, and refuses a "Broken" model. */
const FAKE_SERVER = `#!/usr/bin/env bun
import { readFileSync } from 'node:fs';
const arg = (name) => process.argv[process.argv.indexOf(name) + 1];
const presets = () => [...readFileSync(arg('--models-preset'), 'utf8').matchAll(/^\\[([^*\\]]+)\\]$/gm)].map((m) => m[1]);
let models = presets();
Bun.serve({ port: Number(arg('--port')), hostname: '127.0.0.1', async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === '/health') return Response.json({ status: 'ok' });
    if (request.headers.get('authorization') !== 'Bearer ' + process.env.LLAMA_API_KEY) return new Response('no', { status: 401 });
    if (pathname === '/models') { models = presets(); return Response.json({ data: models.map((id) => ({ id })) }); }
    const { model } = await request.json();
    if (!models.includes(model)) return Response.json({ error: { message: 'model not found' } }, { status: 400 });
    if (model.startsWith('Broken')) return Response.json({ error: { message: 'unknown model architecture' } }, { status: 500 });
    return Response.json({ choices: [], timings: { predicted_per_second: 42.5 } });
} });
`;

let home: string;
let fakes: string;
let fakeServer: string;
let hub: ReturnType<typeof Bun.serve>;
let ranges: Array<string | null>;
let broken: boolean;
let offline: boolean;
const env = { ...process.env };

beforeAll(async () => {
    fakes = await mkdtemp(join(tmpdir(), 'sedge-fake-llama-'));
    const script = join(fakes, 'fake-llama-server.js');
    await writeFile(script, FAKE_SERVER);
    await chmod(script, 0o755);
    fakeServer = script;
    if (process.platform !== 'win32') return;
    // Windows runs no scripts by their first line: a program of it, as the real one is.
    fakeServer = join(fakes, 'fake-llama-server.exe');
    const built = Bun.spawnSync([
        process.execPath,
        'build',
        '--compile',
        script,
        '--outfile',
        fakeServer,
    ]);
    if (!built.success) throw new Error(built.stderr.toString());
}, 120_000);
afterAll(() => rm(fakes, { recursive: true, force: true }));

beforeEach(async () => {
    home = await mkdtemp(join(tmpdir(), 'sedge-models-'));
    ranges = [];
    broken = false;
    offline = false;
    hub = Bun.serve({
        port: 0,
        fetch(request) {
            const { pathname } = new URL(request.url);
            if (pathname.startsWith('/api/models/')) {
                const repo = pathname.slice('/api/models/'.length);
                return Response.json({
                    id: repo,
                    gguf: { total: 5e6, context_length: 65_536, chat_template: '{{ tools }}' },
                    siblings: [
                        {
                            rfilename: 'Tiny-Q4_K_M.gguf',
                            size: content.length,
                            lfs: { sha256: broken ? 'b'.repeat(64) : sha256 },
                        },
                    ],
                });
            }
            const range = request.headers.get('range');
            ranges.push(range);
            if (offline) return new Response(null, { status: 503 });
            const from = range ? Number(/bytes=(\d+)-/.exec(range)![1]) : 0;
            const body = new ReadableStream({
                async start(controller) {
                    try {
                        for (let at = from; at < content.length; at += 100_000) {
                            controller.enqueue(content.slice(at, at + 100_000));
                            await Bun.sleep(10);
                        }
                        controller.close();
                    } catch {
                        // Whoever asked has gone.
                    }
                },
            });
            return new Response(body, { status: range ? 206 : 200 });
        },
    });
    process.env.SEDGE_LLAMA_SERVER = fakeServer;
    process.env.HF_ENDPOINT = `http://127.0.0.1:${hub.port}`;
});

afterEach(async () => {
    await hub.stop(true);
    process.env = { ...env };
    await rm(home, { recursive: true, force: true });
});

const open = () =>
    makeLocalModels({
        home,
        log: join(home, 'models.log'),
        report: () => undefined,
        machine: () => Promise.resolve(here),
    });

const until = async (what: () => Promise<boolean> | boolean) => {
    for (let i = 0; i < 400; i++) {
        if (await what()) return;
        await Bun.sleep(25);
    }
    throw new Error('It never happened.');
};
const settled = (store: ReturnType<typeof open>) =>
    until(async () => {
        const { downloads } = await store.status();
        return downloads.every((d) => d.state === 'failed' || d.state === 'paused');
    });

const ask = (model: string) => {
    const local = readLocalModels(home)!;
    return fetch(`http://127.0.0.1:${local.port}/v1/chat/completions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${local.key}` },
        body: JSON.stringify({ model }),
    });
};

test('a model is downloaded, tried, offered to chats, and gone once removed', async () => {
    const store = open();
    const id = await store.download(REPO, 'Q4_K_M');
    await settled(store);
    const { models, downloads } = await store.status();
    expect(downloads).toEqual([]);
    expect(models).toMatchObject([{ id: 'Tiny-1B-Q4_K_M', speed: 42.5, context: 65_536 }]);
    expect(localProvider(readLocalModels(home))?.models.map((m) => m.id)).toEqual([id]);
    expect((await ask(id)).status).toBe(200);

    await store.remove(id);
    expect(localProvider(readLocalModels(home))).toBeUndefined();
    expect(existsSync(join(home, 'models', 'maker'))).toBe(false);
    await store.close();
});

test('cancelling twice during a transfer leaves no partial file or download after restart', async () => {
    const store = open();
    try {
        const id = await store.download(REPO, 'Q4_K_M');
        await until(async () => (await store.status()).downloads[0]!.received > 100_000);
        const cancelled = await Promise.allSettled([store.remove(id), store.remove(id)]);
        expect(cancelled).toEqual([
            { status: 'fulfilled', value: undefined },
            { status: 'fulfilled', value: undefined },
        ]);
        expect((await store.status()).downloads).toEqual([]);
        expect(existsSync(join(home, 'models', REPO, 'Tiny-Q4_K_M.gguf.part'))).toBe(false);
    } finally {
        await store.close();
    }
    const again = open();
    await again.start();
    try {
        expect((await again.status()).downloads).toEqual([]);
        const id = await again.download(REPO, 'Q4_K_M');
        await settled(again);
        expect((await again.status()).models.map((m) => m.id)).toEqual([id]);
    } finally {
        await again.close();
    }
});

test('cancelling several downloads together keeps only the paused one after restart', async () => {
    const store = open();
    const keep = await store.download(REPO, 'Q4_K_M');
    await store.pause(keep);
    try {
        const ids = await Promise.all(
            ['Alpha', 'Beta', 'Gamma'].map((name) =>
                store.download('maker/' + name + '-GGUF', 'Q4_K_M'),
            ),
        );
        await Promise.all(ids.map((id) => store.remove(id)));
        expect((await store.status()).downloads).toMatchObject([{ id: keep, state: 'paused' }]);
    } finally {
        await store.close();
    }
    const again = open();
    await again.start();
    try {
        expect((await again.status()).downloads).toMatchObject([{ id: keep, state: 'paused' }]);
    } finally {
        await again.close();
    }
});

test('two download clicks share one transfer and cancelling it stops both', async () => {
    const store = open();
    try {
        const [id] = await Promise.all([
            store.download(REPO, 'Q4_K_M'),
            store.download(REPO, 'Q4_K_M'),
        ]);
        await until(async () => (await store.status()).downloads[0]!.received > 100_000);
        expect(ranges).toEqual([null]);
        await store.remove(id);
        expect((await store.status()).downloads).toEqual([]);
    } finally {
        await store.close();
    }
});

test('cancel during a connection retry stops immediately, even before starting again', async () => {
    const store = open();
    try {
        offline = true;
        const id = await store.download(REPO, 'Q4_K_M');
        await until(() => ranges.length > 0);
        await Bun.sleep(60);
        const cancelled = await Promise.race([
            store.remove(id).then(() => true),
            Bun.sleep(1200).then(() => false),
        ]);
        expect(cancelled).toBe(true);
        expect((await store.status()).downloads).toEqual([]);
        expect(ranges).toHaveLength(1);
    } finally {
        await store.close();
    }
});

test('starting again immediately after Cancel keeps only the new transfer', async () => {
    const store = open();
    try {
        const id = await store.download(REPO, 'Q4_K_M');
        await until(() => ranges.length > 0);
        const [, again] = await Promise.all([store.remove(id), store.download(REPO, 'Q4_K_M')]);
        expect(again).toBe(id);
        await settled(store);
        const status = await store.status();
        expect(status.downloads).toEqual([]);
        expect(status.models.map((m) => m.id)).toEqual([id]);
        expect((await ask(id)).status).toBe(200);
    } finally {
        await store.close();
    }
});

test('a paused download goes on from where it was, also after sedge restarted', async () => {
    const store = open();
    const id = await store.download(REPO, 'Q4_K_M');
    await until(async () => (await store.status()).downloads[0]!.received > 500_000);
    await store.close();
    expect(readLocalModels(home)).toBeUndefined();

    const again = open();
    await again.start();
    const [waiting] = (await again.status()).downloads;
    expect(waiting).toMatchObject({ id, state: 'paused' });
    expect(waiting!.received).toBeGreaterThan(500_000);
    await again.resume(id);
    await settled(again);
    expect((await again.status()).models).toHaveLength(1);
    // Only the rest was asked for, and the whole still matched its checksum.
    expect(ranges).toEqual([null, expect.stringMatching(/^bytes=[5-9]\d{5}-|^bytes=[1-2]\d{6}-/)]);
    await again.close();
});

test("a file that isn't the one asked for is never used", async () => {
    broken = true;
    const store = open();
    await store.download(REPO, 'Q4_K_M');
    await until(async () => ranges.length > 1);
    expect((await store.status()).models).toEqual([]);
    expect(existsSync(join(home, 'models', REPO, 'Tiny-Q4_K_M.gguf'))).toBe(false);
    await store.close();
});

test("a model that doesn't run here says so and isn't offered", async () => {
    const store = open();
    await store.download('maker/Broken-1B-GGUF', 'Q4_K_M');
    await settled(store);
    const { models, downloads } = await store.status();
    expect(models).toEqual([]);
    expect(downloads[0]).toMatchObject({ state: 'failed' });
    expect(downloads[0]!.problem).toContain('unknown model architecture');
    await store.close();
});

test('the models are there again after a restart, with the same address and key', async () => {
    const store = open();
    const id = await store.download(REPO, 'Q4_K_M');
    await settled(store);
    const before = readLocalModels(home)!;
    await store.close();
    await expect(ask(id)).rejects.toThrow();

    const again = open();
    await again.start();
    expect(readLocalModels(home)).toEqual(before);
    expect((await ask(id)).status).toBe(200);
    await again.close();
});
