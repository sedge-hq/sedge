import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { bundleRuntime } from '../scripts/windows-runtime';

it('packages both loader dependencies from the latest complete redistributable for this CPU', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sedge-win-'));
    try {
        const add = async (version: string, arch: string, complete = true) => {
            const source = join(root, version, arch, 'Microsoft.VC143.CRT');
            await mkdir(source, { recursive: true });
            for (const dll of complete ? ['vcruntime140', 'vcruntime140_1'] : ['vcruntime140'])
                await writeFile(join(source, dll + '.dll'), version + ' ' + arch);
        };
        await add('14.9', 'x64');
        await add('14.40', 'x64');
        await add('14.41', 'x64', false);
        await add('14.43', 'arm64');
        await bundleRuntime(root, 'x64', root);
        for (const dll of ['vcruntime140.dll', 'vcruntime140_1.dll'])
            expect(await readFile(join(root, dll), 'utf8')).toBe('14.40 x64');
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});
