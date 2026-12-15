import { sedgePaths } from '@sedge-hq/core';
import { mkdir, mkdtemp, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { discoverKinds, loadPlugin } from './plugins';

describe('loading a kind', () => {
    it('keeps a dependency that reads its own files beside its code working once bundled', async () => {
        const root = await mkdtemp(join(tmpdir(), 'sedge-plugins-'));
        // A dependency that, like Baileys' WASM, reads a file next to itself as it loads.
        const dep = join(root, 'node_modules', 'beside');
        await mkdir(dep, { recursive: true });
        await writeFile(
            join(dep, 'package.json'),
            JSON.stringify({ name: 'beside', type: 'module', main: 'index.js' }),
        );
        await writeFile(join(dep, 'data.txt'), 'found it');
        await writeFile(
            join(dep, 'index.js'),
            "import { readFileSync } from 'node:fs';\nexport const data = readFileSync(new URL('./data.txt', import.meta.url), 'utf8');\n",
        );
        const kind = join(root, 'kind.ts');
        await writeFile(
            kind,
            `import { data } from 'beside';
export default {
    sedge: 1, kind: 'signal', name: 'beside', summary: data, fields: [],
    check: () => undefined, start: () => ({ stop: async () => undefined }),
};
`,
        );
        const plugin = await loadPlugin(kind, join(root, 'cache'));
        expect(plugin.summary).toBe('found it');
    });
});

it('shares a connector package’s code, reloads updated modules, and keeps good kinds when a sibling breaks', async () => {
    const paths = sedgePaths(await mkdtemp(join(tmpdir(), 'sedge test-')));
    const pkg = join(paths.packages, 'node_modules', '@sedge-hq', 'example');
    await mkdir(pkg, { recursive: true });
    await writeFile(
        join(paths.packages, 'package.json'),
        JSON.stringify({ dependencies: { '@sedge-hq/example': '1.0.0' } }),
    );
    const manifest = (version: string) =>
        writeFile(
            join(pkg, 'package.json'),
            JSON.stringify({ version, sedge: { plugins: ['./a.ts', './b.ts'] } }),
        );
    const plugin = (name: string) =>
        "import {title} from './shared'; export default {sedge:1,kind:'signal',name:" +
        JSON.stringify(name) +
        ',summary:title,fields:[],check:()=>undefined,start:()=>({stop:async()=>undefined})}';
    await manifest('1.0.0');
    await writeFile(join(pkg, 'shared.ts'), "export const title='first'");
    await writeFile(join(pkg, 'a.ts'), plugin('alpha'));
    await writeFile(join(pkg, 'b.ts'), plugin('beta'));
    const errors: string[] = [];
    const load = () => discoverKinds(paths, (message) => errors.push(message));
    const found = await load();
    expect([...found.keys()]).toEqual(['alpha', 'beta']);
    expect(found.get('beta')).toMatchObject({
        path: join(pkg, 'b.ts'),
        origin: '@sedge-hq/example',
        plugin: { summary: 'first' },
    });
    expect(await readdir(join(paths.packages, '.bundles'))).toHaveLength(1);
    await writeFile(join(pkg, 'b.ts'), plugin('replacement'));
    expect([...(await load()).keys()]).toEqual(['alpha', 'replacement']);
    await writeFile(join(pkg, 'shared.ts'), "export const title='updated'");
    await manifest('2.0.0');
    expect((await load()).get('alpha')?.plugin.summary).toBe('updated');
    expect(errors).toEqual([]);
    await writeFile(join(pkg, 'b.ts'), "export default 'wrong'");
    expect([...(await load()).keys()]).toEqual(['alpha']);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain('b.ts');
}, 20_000);
