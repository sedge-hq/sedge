import { type LocalModel, localModelsDir } from '@sedge-hq/core';
import { existsSync } from 'node:fs';
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { basename, join } from 'node:path';
import { fetchFile } from './download';

/*
 * llama.cpp's server, which runs the models: one build, checked against its checksum, kept in
 * sedge's home. It's a router: one small process that starts a model when something asks for it and
 * puts it to sleep when nothing has for a while.
 */

/** The build behind llama.cpp 1.1.1. Change the checksums with it (GitHub lists them). */
const BUILD = 'b12977';
const ASSETS: Record<string, { name: string; size: number; sha256: string }> = {
    'darwin-arm64': {
        name: 'macos-arm64.tar.gz',
        size: 17_066_377,
        sha256: '3eca6041c3a4e1a42c56136c34b88c55f5dc52028b8947f3e688548de1d7b1c9',
    },
    'darwin-x64': {
        name: 'macos-x64.tar.gz',
        size: 12_780_508,
        sha256: '3c8fd1a9910907f13bb47481499222bad2ad47d23772347cb1c16663ace83a0f',
    },
    'linux-arm64': {
        name: 'ubuntu-vulkan-arm64.tar.gz',
        size: 29_302_450,
        sha256: 'de471cf4f19b56cf41e08ea224ab821977a5d04073e493719e1b37fea0148611',
    },
    'linux-x64': {
        name: 'ubuntu-vulkan-x64.tar.gz',
        size: 36_505_403,
        sha256: '0c594d3959fc30b3bec61f7a6a488552bc78d97f3793ebd9e96400a4c168381a',
    },
    'win32-arm64': {
        name: 'win-vulkan-arm64.zip',
        size: 26_096_892,
        sha256: '11536dfbebeeecb78a628d7d25cc21cc620f685e90d1493b8cbf334078f79563',
    },
    'win32-x64': {
        name: 'win-vulkan-x64.zip',
        size: 38_599_391,
        sha256: '7eb25d19b6279242eadcd6bca45a1ffb2660b7de7fe074014ae6e2dc739c511f',
    },
};

const asset = () => ASSETS[`${process.platform}-${process.arch}`];

/** What getting the server adds to the first download; 0 once it's here. */
export const serverSize = (home: string) => (findServer(home) ? 0 : (asset()?.size ?? 0));

const serverDir = (home: string) => join(home, 'llama.cpp', BUILD);

/** The server: your own (SEDGE_LLAMA_SERVER), else the one sedge fetched. */
export const findServer = (home: string): string | undefined => {
    const own = process.env.SEDGE_LLAMA_SERVER;
    if (own) return own;
    const name = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
    return [join(serverDir(home), `llama-${BUILD}`, name), join(serverDir(home), name)].find(
        existsSync,
    );
};

export const installServer = async (
    home: string,
    signal: AbortSignal,
    onBytes: (have: number) => void,
) => {
    if (findServer(home)) return;
    const build = asset();
    if (!build)
        throw new Error('llama.cpp, which runs the models, has no build for this computer.');
    const dir = serverDir(home);
    const archive = join(dir, build.name);
    await fetchFile(
        {
            url: `https://github.com/ggml-org/llama.cpp/releases/download/${BUILD}/llama-${BUILD}-bin-${build.name}`,
            to: archive,
            size: build.size,
            sha256: build.sha256,
        },
        signal,
        onBytes,
    );
    // Windows' own tar reads zip files too.
    const tar = Bun.spawn(['tar', '-xf', archive, '-C', dir], { stdout: 'ignore', stderr: 'pipe' });
    if ((await tar.exited) !== 0)
        throw new Error(
            `llama.cpp couldn't be unpacked: ${(await new Response(tar.stderr).text()).trim()}`,
        );
    await rm(archive, { force: true });
    const server = findServer(home);
    if (!server) throw new Error("llama.cpp was unpacked, but its server isn't in it.");
    await chmod(server, 0o755);
};

/** The router's list of models, in its own format. */
export const preset = (home: string, models: ReadonlyArray<LocalModel>) => {
    // Forward slashes on Windows too: a backslash can mean something in such a file.
    const at = (file: string) => join(localModelsDir(home), file).replaceAll('\\', '/');
    return [
        'version = 1',
        '',
        '[*]',
        'jinja = true',
        // One conversation at a time, each with all of the context; others wait their turn.
        'parallel = 1',
        'cache-ram = 2048',
        '',
        ...models.flatMap((model) => [
            `[${model.id}]`,
            `model = ${at(model.files[0]!)}`,
            ...(model.vision ? [`mmproj = ${at(model.vision)}`] : []),
            `ctx-size = ${model.context}`,
            '',
        ]),
    ].join('\n');
};

/** A free loopback port: `wanted` when nothing is on it, so what's written down stays true. */
export const freePort = (wanted = 0) =>
    new Promise<number>((resolve, reject) => {
        const server = createServer();
        server.once('error', (error) => (wanted ? resolve(freePort()) : reject(error)));
        server.listen(wanted, '127.0.0.1', () => {
            const { port } = server.address() as { port: number };
            server.close(() => resolve(port));
        });
    });

/** Ends a server an earlier daemon left behind when it was killed. Only ever one of sedge's own. */
const endLeftover = async (pidFile: string, server: string) => {
    const pid = Number.parseInt(await readFile(pidFile, 'utf8').catch(() => ''), 10);
    if (!pid || process.platform === 'win32') return;
    const ps = Bun.spawn(['ps', '-p', String(pid), '-o', 'command='], {
        stdout: 'pipe',
        stderr: 'ignore',
    });
    if (!(await new Response(ps.stdout).text()).startsWith(server)) return;
    process.kill(pid, 'SIGTERM');
    for (let i = 0; i < 50; i++) {
        await Bun.sleep(100);
        try {
            process.kill(pid, 0);
        } catch {
            return;
        }
    }
};

export interface LlamaServer {
    readonly port: number;
    readonly url: string;
    /** Tells it the models changed. */
    readonly reload: () => Promise<void>;
    readonly stop: () => Promise<void>;
    readonly exited: Promise<number>;
}

export const startServer = async (options: {
    readonly home: string;
    readonly port: number | undefined;
    readonly key: string;
    readonly models: ReadonlyArray<LocalModel>;
    readonly log: string;
}): Promise<LlamaServer> => {
    const { home, key, log } = options;
    const server = findServer(home);
    if (!server) throw new Error("llama.cpp, which runs the models, isn't here yet.");
    const dir = localModelsDir(home);
    await mkdir(dir, { recursive: true });
    const presets = join(dir, 'presets.ini');
    const pidFile = join(dir, 'server.pid');
    await endLeftover(pidFile, server);
    const port = await freePort(options.port);
    await writeFile(presets, preset(home, options.models));
    const proc = Bun.spawn(
        [
            server,
            '--host',
            '127.0.0.1',
            '--port',
            String(port),
            '--models-preset',
            presets,
            '--models-max',
            '1',
            '--sleep-idle-seconds',
            '600',
        ],
        {
            cwd: dir,
            // The key isn't an argument: those are everyone's to read.
            env: { ...process.env, LLAMA_API_KEY: key, LLAMA_CACHE: join(dir, 'cache') },
            stdin: 'ignore',
            stdout: Bun.file(log),
            stderr: Bun.file(log),
        },
    );
    await writeFile(pidFile, String(proc.pid));
    const url = `http://127.0.0.1:${port}`;
    const stop = async () => {
        proc.kill('SIGTERM');
        const late = setTimeout(() => proc.kill('SIGKILL'), 5_000);
        await proc.exited;
        clearTimeout(late);
        await rm(pidFile, { force: true });
    };
    const deadline = Date.now() + 60_000;
    for (;;) {
        if (proc.exitCode !== null)
            throw new Error(
                `${basename(server)} stopped as soon as it started. Its log is ${log}.`,
            );
        const up = await fetch(`${url}/health`, { signal: AbortSignal.timeout(2_000) }).then(
            (response) => response.ok,
            () => false,
        );
        if (up) break;
        if (Date.now() > deadline) {
            await stop();
            throw new Error(`${basename(server)} didn't start. Its log is ${log}.`);
        }
        await Bun.sleep(150);
    }
    return {
        port,
        url,
        stop,
        exited: proc.exited,
        reload: async () => {
            // Written by whoever changed the models; here it's only read again.
            const response = await fetch(`${url}/models?reload=1`, {
                headers: { authorization: `Bearer ${key}` },
            });
            if (!response.ok) throw new Error(`The model server answered ${response.status}.`);
        },
    };
};

/** Asks a model for a few words: whether it runs here at all, and how fast. */
export const tryModel = async (
    server: LlamaServer,
    key: string,
    model: string,
    signal: AbortSignal,
) => {
    const response = await fetch(`${server.url}/v1/chat/completions`, {
        method: 'POST',
        signal,
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({
            model,
            max_tokens: 48,
            messages: [{ role: 'user', content: 'Say hello and tell me what you can help with.' }],
        }),
    });
    const body = (await response.json().catch(() => ({}))) as {
        error?: { message?: string };
        timings?: { predicted_per_second?: number };
    };
    if (!response.ok) throw new Error(body.error?.message ?? `it answered ${response.status}`);
    return body.timings?.predicted_per_second;
};
