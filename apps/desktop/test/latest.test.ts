import { describe, expect, it } from 'vitest';
import { finishRelease, type Releases } from '../scripts/latest';

/**
 * A repository's releases: each version with the app version its manifest offers (null: none), and
 * the one that's latest. `check` is what an installed app's update check finds.
 */
const repository = (start: Record<string, string | null>, latest: string | undefined) => {
    const manifests = new Map(Object.entries(start));
    const state = { latest };
    const releases: Releases = {
        list: () =>
            Promise.resolve(
                [...manifests.keys()].map((version) => ({
                    version,
                    latest: version === state.latest,
                })),
            ),
        offers: (version) => Promise.resolve(manifests.get(version) ?? null),
        copyManifest: (from, to) => {
            manifests.set(to, manifests.get(from)!);
            return Promise.resolve();
        },
        markLatest: (version) => {
            state.latest = version;
            return Promise.resolve();
        },
    };
    return {
        releases,
        manifests,
        state,
        check: () => (state.latest && manifests.get(state.latest)) ?? 'HTTP 404',
    };
};

describe('marking a release latest', () => {
    it('offers the new version once its desktop files are there', async () => {
        const repo = repository({ '0.17.9': '0.17.9', '0.17.10': '0.17.10' }, '0.17.9');
        await finishRelease('0.17.10', repo.releases);
        expect(repo.state.latest).toBe('0.17.10');
        expect(repo.check()).toBe('0.17.10');
    });

    it('a platform that failed: the release is latest, and apps still find the version before', async () => {
        const repo = repository({ '0.17.9': '0.17.9', '0.17.10': null }, '0.17.9');
        await finishRelease('0.17.10', repo.releases);
        expect(repo.state.latest).toBe('0.17.10');
        expect(repo.check()).toBe('0.17.9');
        // Built by hand later, its own manifest replaces the copy.
        repo.manifests.set('0.17.10', '0.17.10');
        await finishRelease('0.17.10', repo.releases);
        expect(repo.check()).toBe('0.17.10');
    });

    it('mends a release that became latest without a manifest', async () => {
        // 0.17.9, published before this, if its desktop builds fail: it's latest already.
        const repo = repository({ '0.17.7': '0.17.7', '0.17.8': null, '0.17.9': null }, '0.17.9');
        await finishRelease('0.17.9', repo.releases);
        expect(repo.check()).toBe('0.17.7');
    });

    it('without an updater key there is no manifest anywhere, and it still becomes latest', async () => {
        const repo = repository({ '0.1.0': null, '0.2.0': null }, '0.1.0');
        expect(await finishRelease('0.2.0', repo.releases)).toEqual({
            latest: '0.2.0',
            offers: null,
        });
        expect(repo.state.latest).toBe('0.2.0');
    });

    it('never puts an older version over a newer one, by number and not by text', async () => {
        const repo = repository({ '0.17.9': '0.17.9', '0.17.10': '0.17.10' }, '0.17.10');
        await finishRelease('0.17.9', repo.releases);
        expect(repo.state.latest).toBe('0.17.10');
        expect(repo.check()).toBe('0.17.10');
    });

    it('keeps the previous release latest when the manifest could not be copied', async () => {
        const repo = repository({ '0.17.9': '0.17.9', '0.17.10': null }, '0.17.9');
        const failing = { ...repo.releases, copyManifest: () => Promise.reject(new Error('502')) };
        await expect(finishRelease('0.17.10', failing)).rejects.toThrow('502');
        expect(repo.check()).toBe('0.17.9');
    });

    it('refuses a version that was never released', async () => {
        const repo = repository({ '0.17.9': '0.17.9' }, '0.17.9');
        await expect(finishRelease('0.18.0', repo.releases)).rejects.toThrow('v0.18.0');
        expect(repo.state.latest).toBe('0.17.9');
    });
});
