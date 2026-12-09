import { loadConfig, saveConfig, sedgePaths } from '@sedge-hq/core';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { convertGrid, writeDashboard } from './app-files';

const home = async () => sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-dashboard-grid-')));

describe('dashboards from before 48 columns', () => {
    it('look as they did: every tile and app size doubles, once', async () => {
        const paths = await home();
        await saveConfig(paths, {
            apps: { todo: { title: 'To do', size: { w: 8, h: 6 } }, notes: { title: 'Notes' } },
            dashboards: {
                home: {
                    title: 'Home',
                    tiles: [
                        { app: 'todo', x: 0, y: 0, w: 12, h: 6 },
                        { app: 'notes', x: 12, y: 0, w: 12, h: 6 },
                    ],
                },
            },
        });
        await convertGrid(paths);
        // A daemon started again doesn't double them again.
        await convertGrid(paths);
        const config = await loadConfig(paths);
        expect(config.dashboardColumns).toBe(48);
        expect(config.apps?.todo?.size).toEqual({ w: 16, h: 12 });
        expect(config.apps?.notes?.size).toBeUndefined();
        expect(config.dashboards?.home?.tiles).toEqual([
            { app: 'todo', x: 0, y: 0, w: 24, h: 12 },
            { app: 'notes', x: 24, y: 0, w: 24, h: 12 },
        ]);
    });

    it("aren't there on a new home, and what's saved there is already on today's grid", async () => {
        const paths = await home();
        await convertGrid(paths);
        await writeDashboard(paths, 'home', {
            title: 'Home',
            tiles: [{ app: 'todo', x: 0, y: 0, w: 24, h: 12 }],
        });
        await convertGrid(paths);
        expect((await loadConfig(paths)).dashboards?.home?.tiles[0]).toMatchObject({
            w: 24,
            h: 12,
        });
    });
});
