import { sedgePaths } from '@sedge-hq/core';
import { mkdir, mkdtemp, readFile, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryFiles } from './memory-files';

const setup = async () => {
    const paths = sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-memory-')));
    const memory = memoryFiles(paths, async () => ['ci']);
    const index = (agent = 'main') =>
        readFile(
            join(paths.memory, ...(agent === 'main' ? [] : ['agents', agent]), 'MEMORY.md'),
            'utf8',
        );
    return { paths, memory, index };
};

describe("an agent's memory files", () => {
    it('lists, reads, writes, renames and deletes notes, keeping MEMORY.md’s links in step', async () => {
        const { memory, index } = await setup();
        expect((await memory.list('main')).map((f) => f.path)).toEqual(['MEMORY.md']);

        expect(await memory.write('main', 'people/ada.md', '# Ada\nPrefers email.\n')).toEqual({
            created: true,
        });
        expect(await index()).toContain('- [people/ada.md](people/ada.md)');
        expect(await memory.read('main', 'people/ada.md')).toContain('Prefers email.');
        // Changing a note doesn't add a second link.
        expect(await memory.write('main', 'people/ada.md', '# Ada\nPrefers Slack now.\n')).toEqual({
            created: false,
        });
        expect((await index()).match(/people\/ada\.md\)/g)).toHaveLength(1);

        await memory.rename('main', 'people/ada.md', 'people/ada-lovelace.md');
        expect(await index()).toContain('](people/ada-lovelace.md)');
        expect(await index()).not.toContain('](people/ada.md)');
        expect((await memory.list('main')).map((f) => f.path)).toEqual([
            'MEMORY.md',
            'people/ada-lovelace.md',
        ]);

        await memory.remove('main', 'people/ada-lovelace.md');
        expect(await index()).not.toContain('ada-lovelace');
        expect((await memory.list('main')).map((f) => f.path)).toEqual(['MEMORY.md']);
        await expect(memory.remove('main', 'MEMORY.md')).rejects.toThrow(/can't be deleted/);
    });

    it("keeps to the agent's own folder: no climbing out, no links out, and main doesn't reach into the others", async () => {
        const { paths, memory, index } = await setup();
        for (const path of ['../config.json', '/etc/passwd', 'notes/../../x.md', 'C:/x.md', ''])
            await expect(memory.read('main', path)).rejects.toThrow(
                /isn't a file in the memory folder/,
            );
        await expect(memory.write('main', 'agents/ci/MEMORY.md', 'x')).rejects.toThrow(
            /under their own name/,
        );
        await expect(memory.list('nobody')).rejects.toThrow(/no agent "nobody"/);

        // A link inside the folder that leads out of it (Windows needs admin rights to make one).
        if (process.platform !== 'win32') {
            const outside = await mkdtemp(join(tmpdir(), 'sedge-outside-'));
            await writeFile(join(outside, 'secret.txt'), 'top secret');
            await mkdir(paths.memory, { recursive: true });
            await symlink(outside, join(paths.memory, 'escape'));
            await expect(memory.read('main', 'escape/secret.txt')).rejects.toThrow(
                /isn't a file in the memory folder/,
            );
            await expect(memory.write('main', 'escape/new.md', 'x')).rejects.toThrow(
                /isn't a file in the memory folder/,
            );
        }

        // Another agent's memory is its own, with its own index.
        await memory.write('ci', 'flaky.md', 'The e2e test flakes on Mondays.');
        expect(await index('ci')).toContain('- [flaky.md](flaky.md)');
        expect((await memory.list('main')).some((f) => f.path.startsWith('agents/'))).toBe(false);
    });
});
