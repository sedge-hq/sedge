import { loadConfig, sedgePaths, updateConfig } from '@sedge-hq/core';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeApp, writeDashboard } from './app-files';

const PAGE = `<ui-button><button>Add</button></ui-button>
<script type="module">sedge.on('change', () => undefined); await sedge.ready;</script>`;

describe('changes to the config at the same time', () => {
    it('keeps every app when several are saved at once (approved together)', async () => {
        const paths = sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-writes-')));
        const names = Array.from({ length: 12 }, (_, i) => `app-${i}`);
        await Promise.all([
            ...names.map((name) => writeApp(paths, name, { title: name }, PAGE)),
            writeDashboard(paths, 'home', { title: 'Home', tiles: [] }),
        ]);
        const config = await loadConfig(paths);
        expect(Object.keys(config.apps ?? {}).toSorted()).toEqual(names.toSorted());
        expect(config.dashboards?.home).toBeDefined();
    });

    it('goes on after a change that fails, and the failure reaches its caller', async () => {
        const paths = sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-writes-')));
        const failed = updateConfig(paths, () => {
            throw new Error('no such agent');
        });
        const next = updateConfig(paths, (config) => ({ ...config, model: 'a/b' }));
        await expect(failed).rejects.toThrow('no such agent');
        expect((await next).model).toBe('a/b');
        expect((await loadConfig(paths)).model).toBe('a/b');
    });
});
