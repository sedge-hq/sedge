import { readdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { testFolder } from './test-folder';
import { packageSpec } from '@sedge-hq/protocol';
import { Effect } from 'effect';
import {
    bundleModule,
    kitPackage,
    registerConnectionTools,
    runWithProgress,
} from './connection-tools';

describe('install progress', () => {
    const script = (body: string) => [process.execPath, '-e', body];

    it('shows what the install is doing while it runs, then its output', async () => {
        const seen: string[] = [];
        const run = await runWithProgress(
            script(
                "console.log('resolving @sedge-hq/local'); await Bun.sleep(400); console.log('installed @sedge-hq/local 0.3.1');",
            ),
            'Installing @sedge-hq/local…',
            (partial) => seen.push(partial.content[0]!.text),
        );
        expect(run.code).toBe(0);
        expect(seen[0]).toMatch(/^Installing @sedge-hq\/local… \(0s\)/);
        expect(seen.some((s) => s.includes('resolving @sedge-hq/local'))).toBe(true);
        expect(run.out).toContain('installed @sedge-hq/local 0.3.1');
    });

    it('gives up on a command that hangs instead of waiting for ever', async () => {
        const run = await runWithProgress(
            script('await Bun.sleep(60_000)'),
            'Installing x…',
            undefined,
            300,
        );
        expect(run.timedOut).toBe(true);
    });

    it('never waits on a prompt: the command gets no input', async () => {
        const run = await runWithProgress(
            script('const t = await Bun.stdin.text(); console.log(JSON.stringify(t));'),
            'x',
            undefined,
            5000,
        );
        expect(run.out.trim()).toBe('""');
    });
});

describe('create_signal', () => {
    it('recognises a file that belongs to a package of channels and signals, so the package is installed instead', async () => {
        const owner = await kitPackage(
            resolve(import.meta.dirname, '../../../packages/telegram/src'),
        );
        expect(owner?.name).toBe('@sedge-hq/telegram');
    });

    it('bundles a module with the files it imports, leaving nothing to resolve later', async () => {
        const dir = await testFolder('kind-test');
        await writeFile(
            join(dir, 'helper.ts'),
            "export const greeting = 'hello from the helper';\n",
        );
        await writeFile(
            join(dir, 'signal.ts'),
            "import { greeting } from './helper';\nexport default { sedge: 1, kind: 'signal', name: 'hello', summary: greeting };\n",
        );
        expect(await kitPackage(dir)).toBeUndefined();
        const bundled = await bundleModule(join(dir, 'signal.ts'), dir);
        if ('error' in bundled) throw new Error(bundled.error);
        expect(bundled.code).toContain('hello from the helper');
        expect(bundled.code).not.toContain("from './helper'");
        expect((await readdir(dir)).sort()).toEqual(['helper.ts', 'signal.ts']);
    }, 30_000);

    it('keeps the original file but removes temporary output after a build failure', async () => {
        const dir = await testFolder('kind-test');
        const file = join(dir, 'signal.ts');
        await writeFile(file, 'export default {');
        expect(await bundleModule(file, dir)).toHaveProperty('error');
        expect(await readdir(dir)).toEqual(['signal.ts']);
    }, 30_000);
});

describe('install names', () => {
    it('scopes the official short names, and installs any other name as written', () => {
        expect(packageSpec('telegram')).toBe('@sedge-hq/telegram');
        expect(packageSpec('mqtt')).toBe('@sedge-hq/mqtt');
        expect(packageSpec('mail')).toBe('@sedge-hq/mail');
        expect(packageSpec('calendar')).toBe('@sedge-hq/calendar');
        expect(packageSpec('imessage')).toBe('@sedge-hq/imessage');
        expect(packageSpec('ntfy')).toBe('@sedge-hq/ntfy');
        // A community package with a plain npm name is that package, not one of ours.
        expect(packageSpec('sedge-rss')).toBe('sedge-rss');
        expect(packageSpec('@someone/sedge-x')).toBe('@someone/sedge-x');
        expect(packageSpec('github:someone/repo')).toBe('github:someone/repo');
    });
});

describe('set_icon', () => {
    const tool = () => {
        const tools: Array<{ name: string; execute: (...args: unknown[]) => Promise<unknown> }> =
            [];
        const changes: unknown[] = [];
        const daemon = {
            Kinds: () => Effect.succeed([{ name: 'x-publisher' }]),
            UpdateConfig: (input: { changes: unknown }) => {
                changes.push(input.changes);
                return Effect.succeed({ restart: [] });
            },
        };
        const withDaemon = (
            use: (d: { client: typeof daemon }) => Effect.Effect<unknown, unknown>,
        ) => Effect.runPromise(use({ client: daemon }) as Effect.Effect<never>);
        registerConnectionTools(
            {
                registerTool: (t: never) => tools.push(t),
                registerCommand: () => undefined,
                on: () => undefined,
            } as never,
            withDaemon as never,
        );
        const run = async (params: object) =>
            (
                (await tools.find((t) => t.name === 'set_icon')!.execute('call', params)) as {
                    content: Array<{ text: string }>;
                }
            ).content[0]!.text;
        return { run, changes };
    };

    it('gives a kind sedge made an emoji, and takes it away again', async () => {
        const { run, changes } = tool();
        expect(await run({ type: 'kind', name: 'x-publisher', icon: '🐦' })).toContain('🐦');
        await run({ type: 'kind', name: 'x-publisher', icon: '' });
        expect(changes).toEqual([
            { icons: { 'kind:x-publisher': '🐦' } },
            { icons: { 'kind:x-publisher': null } },
        ]);
    });

    it('says which kinds there are when the name is wrong, and changes nothing', async () => {
        const { run, changes } = tool();
        expect(await run({ type: 'kind', name: 'x-publsher', icon: '🐦' })).toMatch(
            /No kind is called "x-publsher"\. Kinds: x-publisher/,
        );
        expect(changes).toEqual([]);
    });
});
