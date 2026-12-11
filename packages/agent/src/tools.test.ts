import { mkdir, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { searchTools } from './tools';

/** Runs one of the search tools as the agent would, in `cwd`. */
const call = async (
    hidden: (path: string) => boolean,
    name: string,
    args: Record<string, unknown>,
    cwd: string,
) => {
    const tool = searchTools(hidden).tools!.find((t) => t.name === name)!;
    const result = (await tool.execute(args as never, { env: { cwd } } as never, {} as never)) as {
        output: ReadonlyArray<{ text?: string }>;
    };
    return result.output.map((part) => part.text ?? '').join('');
};

describe('the search tools', () => {
    it('skip what’s off limits in every file they walk, not just where they start', async () => {
        const root = await realpath(await mkdtemp(join(tmpdir(), 'sedge-search-')));
        await mkdir(join(root, 'workspace'));
        await writeFile(join(root, 'secrets.json'), '{"token":"DECOY-SECRET"}');
        await writeFile(join(root, 'workspace', 'notes.md'), 'token: fine to see');
        const hidden = (path: string) => path === join(root, 'secrets.json');
        const ws = join(root, 'workspace');

        const grep = await call(hidden, 'grep', { pattern: 'token', path: '..' }, ws);
        expect(grep).toContain('fine to see');
        expect(grep).not.toContain('DECOY-SECRET');
        const found = await call(hidden, 'find', { pattern: '**/*.json', path: '..' }, ws);
        expect(found).not.toContain('secrets.json');
        const direct = await call(
            hidden,
            'grep',
            { pattern: 'token', path: '../secrets.json' },
            ws,
        );
        expect(direct).not.toContain('DECOY-SECRET');
    });

    it('say when they leave something out, so the model never takes a cut list for all of it', async () => {
        const root = await realpath(await mkdtemp(join(tmpdir(), 'sedge-search-')));
        // 505 files: ls shows 500, and the first 500 by name, not by directory order.
        await Promise.all(
            Array.from({ length: 505 }, (_, i) =>
                writeFile(join(root, `f${String(i).padStart(3, '0')}.txt`), 'needle\n'),
            ),
        );
        await writeFile(join(root, 'big.log'), `${'x'.repeat(1_000_001)}\nneedle`);
        await writeFile(join(root, 'long.txt'), `needle ${'y'.repeat(400)}`);

        const listed = await call(() => false, 'ls', {}, root);
        expect(listed).toContain('f000.txt');
        expect(listed).not.toContain('f504.txt');
        expect(listed).toContain('more not listed');

        const found = await call(() => false, 'find', { pattern: '**/*.txt' }, root);
        expect(found).not.toContain('Stopped at');

        const grep = await call(() => false, 'grep', { pattern: 'needle', limit: 3 }, root);
        expect(grep.split('\n').filter((line) => line.includes(': needle'))).toHaveLength(3);
        expect(grep).toContain('Stopped at 3 matches');
        const all = await call(() => false, 'grep', { pattern: 'needle', limit: 1000 }, root);
        expect(all).toContain('Not searched, over 1 MB: big.log');
        expect(all).toContain('(line cut)');
        expect(all).not.toContain('Stopped at');
        // Writing over a thousand files is slow on Windows runners.
    }, 30_000);
});
