import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '../../..');

const workspacePackages = async () => {
    const names = new Set<string>();
    for (const group of ['apps', 'packages']) {
        for (const dir of await readdir(join(root, group))) {
            const manifest = await readFile(join(root, group, dir, 'package.json'), 'utf8').catch(
                () => undefined,
            );
            if (manifest) names.add(JSON.parse(manifest).name);
        }
    }
    return names;
};

/** A changeset naming a package that isn't in the workspace stops the release PR from being made. */
describe('.changeset', () => {
    it('names only packages in the workspace', async () => {
        const known = await workspacePackages();
        const dir = join(root, '.changeset');
        const unknown: Array<string> = [];
        for (const file of (await readdir(dir)).filter(
            (name) => name.endsWith('.md') && name !== 'README.md',
        )) {
            const front = (await readFile(join(dir, file), 'utf8')).split(/^---$/m)[1] ?? '';
            for (const [, name] of front.matchAll(/^\s*['"]?([^'":\s]+)['"]?\s*:/gm)) {
                if (name && !known.has(name)) unknown.push(`${file}: ${name}`);
            }
        }
        expect(unknown).toEqual([]);
    });
});
