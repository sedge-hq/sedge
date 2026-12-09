import { sedgePaths } from '@sedge-hq/core';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    forgetVersions,
    keepVersion,
    listVersions,
    readVersion,
    VERSIONS_KEPT,
} from './app-versions';

const home = async () => sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-app-versions-')));
const entry = (title: string) => ({ title });

describe("an app's history", () => {
    it('lists what was saved, newest first, and keeps each one whole to go back to', async () => {
        const paths = await home();
        await keepVersion(paths, 'spend', {
            at: 1000,
            by: 'sedge',
            note: 'Made',
            entry: entry('Spending'),
            files: { 'app.tsx': 'v1' },
        });
        await keepVersion(paths, 'spend', {
            at: 2000,
            by: 'sedge',
            note: 'Changed',
            entry: entry('Spending'),
            files: { 'app.tsx': 'v2' },
        });
        await keepVersion(paths, 'spend', {
            at: 3000,
            by: 'you',
            note: 'Went back',
            entry: entry('Spending'),
            files: { 'app.tsx': 'v1' },
        });
        expect(
            (await listVersions(paths, 'spend')).map((v) => [v.at, v.by, v.note, v.kind]),
        ).toEqual([
            [3000, 'you', 'Went back', 'files'],
            [2000, 'sedge', 'Changed', 'files'],
            [1000, 'sedge', 'Made', 'files'],
        ]);
        expect((await readVersion(paths, 'spend', 2000))?.files).toEqual({ 'app.tsx': 'v2' });
        expect(await readVersion(paths, 'spend', 1234)).toBeUndefined();
        expect(await listVersions(paths, 'other')).toEqual([]);
    });

    it('keeps a page of HTML as it was, and two saves in one moment as two', async () => {
        const paths = await home();
        await keepVersion(paths, 'tile', {
            at: 5,
            by: 'sedge',
            note: 'Made',
            entry: entry('Tile'),
            html: '<p>a</p>',
        });
        await keepVersion(paths, 'tile', {
            at: 5,
            by: 'sedge',
            note: 'Changed',
            entry: entry('Tile'),
            html: '<p>b</p>',
        });
        const list = await listVersions(paths, 'tile');
        expect(list.map((v) => v.kind)).toEqual(['page', 'page']);
        expect((await readVersion(paths, 'tile', list[0]!.at))?.html).toBe('<p>b</p>');
    });

    it('keeps the newest versions only, and forgets them all when the app goes', async () => {
        const paths = await home();
        for (let at = 1; at <= VERSIONS_KEPT + 3; at++)
            await keepVersion(paths, 'busy', {
                at,
                by: 'sedge',
                note: 'Changed',
                entry: entry('Busy'),
                html: `${at}`,
            });
        const list = await listVersions(paths, 'busy');
        expect(list).toHaveLength(VERSIONS_KEPT);
        expect(list.at(-1)?.at).toBe(4);
        await forgetVersions(paths, 'busy');
        expect(await listVersions(paths, 'busy')).toEqual([]);
    });
});
