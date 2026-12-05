import { sedgePaths } from '@sedge-hq/core';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { discoverWorkflowTemplates } from './plugins';

describe('workflows from packages', () => {
    it('finds the workflows an installed package lists, and reports one that is not', async () => {
        const paths = sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-templates-')));
        const pkg = join(paths.packages, 'node_modules', 'acme-flows');
        await mkdir(pkg, { recursive: true });
        await writeFile(
            join(paths.packages, 'package.json'),
            JSON.stringify({ dependencies: { 'acme-flows': '1.0.0' } }),
        );
        await writeFile(
            join(pkg, 'package.json'),
            JSON.stringify({
                name: 'acme-flows',
                sedge: { workflows: ['./pager.js', './broken.js'] },
            }),
        );
        // What defineWorkflow makes, written out: no kit needed to load it.
        await writeFile(
            join(pkg, 'pager.js'),
            `export default {
                sedge: 'workflow', name: 'ci-pager', summary: 'Page on outages', fields: [],
                build: (s) => ({ nodes: { start: { type: 'start', signal: s.signal } }, edges: [] }),
            };`,
        );
        await writeFile(join(pkg, 'broken.js'), 'export default { sedge: 1 };');
        const problems: Array<string> = [];
        const found = await discoverWorkflowTemplates(paths, (m) => problems.push(m));
        expect([...found.keys()]).toEqual(['ci-pager']);
        expect(found.get('ci-pager')!.origin).toBe('acme-flows');
        expect(found.get('ci-pager')!.template.build({ signal: 'ci' }).nodes).toEqual({
            start: { type: 'start', signal: 'ci' },
        });
        expect(problems).toEqual([
            'acme-flows: ./broken.js does not export a defineWorkflow as default',
        ]);
    });
});
