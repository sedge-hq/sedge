import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadPlugin } from './plugins';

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
