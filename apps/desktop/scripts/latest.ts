/**
 * Marks a version's GitHub release "latest", as the last step of a release:
 *
 *   bun apps/desktop/scripts/latest.ts 0.18.0
 *
 * scripts/release.ts creates the release without that mark, because installed apps read
 * `releases/latest/download/latest.json` and the desktop builds that file describes take most of an
 * hour. Until this runs, the previous release stays latest, manifest and all.
 *
 * A release whose own manifest never came (a platform's build failed or was cancelled, or there's
 * no updater key) becomes latest all the same, so the installer and `sedge update` aren't held back
 * by the app. It gets a copy of the manifest before it: signed, with full URLs to the files of the
 * version it describes, so apps keep finding the newest version that was built for all of them.
 * Building the rest later (`gh workflow run release.yml -f version=…`) replaces the copy.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareVersions } from '../../../packages/core/src/version';

/** The manifest and its signature: one without the other is no manifest. */
const MANIFEST = ['latest.json', 'latest.json.sig'];

export type Releases = {
    /** The published releases, and which one is latest. */
    list: () => Promise<ReadonlyArray<{ version: string; latest: boolean }>>;
    /** The app version a release's manifest offers; null without a manifest or its signature. */
    offers: (version: string) => Promise<string | null>;
    copyManifest: (from: string, to: string) => Promise<void>;
    markLatest: (version: string) => Promise<void>;
};

/**
 * Makes `version` latest, unless a newer one is. `offers` is the app version that checks find
 * afterwards. Anything that fails does so before the mark: the previous release stays latest, and
 * running this again finishes it.
 */
export async function finishRelease(
    version: string,
    releases: Releases,
): Promise<{ latest: string; offers: string | null }> {
    const all = await releases.list();
    if (!all.some((r) => r.version === version))
        throw new Error(`There is no published release v${version}.`);
    const latest = all.find((r) => r.latest)?.version;
    if (latest && compareVersions(latest, version) > 0)
        return { latest, offers: await releases.offers(latest) };

    let offers = await releases.offers(version);
    if (offers === null) {
        const older = all
            .map((r) => r.version)
            .filter((v) => compareVersions(v, version) < 0)
            .sort((a, b) => compareVersions(b, a));
        for (const from of older) {
            offers = await releases.offers(from);
            if (offers === null) continue;
            await releases.copyManifest(from, version);
            break;
        }
    }
    await releases.markLatest(version);
    return { latest: version, offers };
}

const gh = async (...args: Array<string>) => {
    const proc = Bun.spawn(['gh', ...args], { stdout: 'pipe', stderr: 'inherit' });
    const out = await new Response(proc.stdout).text();
    if ((await proc.exited) !== 0) throw new Error(`gh ${args.join(' ')} failed`);
    return out;
};

/** A release's manifest and signature in a folder of their own, for as long as `use` runs. */
const withManifest = async <A>(version: string, use: (files: Array<string>) => Promise<A>) => {
    const dir = await mkdtemp(join(tmpdir(), 'sedge-latest-'));
    try {
        const patterns = MANIFEST.flatMap((name) => ['--pattern', name]);
        await gh('release', 'download', `v${version}`, '--dir', dir, ...patterns);
        return await use(MANIFEST.map((name) => join(dir, name)));
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
};

/** The repository's releases, through the gh command. */
const onGitHub: Releases = {
    list: async () => {
        const fields = ['--exclude-drafts', '--limit', '100', '--json', 'tagName,isLatest'];
        const found = JSON.parse(await gh('release', 'list', ...fields)) as Array<{
            tagName: string;
            isLatest: boolean;
        }>;
        return found.map((r) => ({ version: r.tagName.replace(/^v/, ''), latest: r.isLatest }));
    },
    offers: async (version) => {
        const { assets } = JSON.parse(
            await gh('release', 'view', `v${version}`, '--json', 'assets'),
        ) as { assets: Array<{ name: string }> };
        if (!MANIFEST.every((name) => assets.some((a) => a.name === name))) return null;
        return withManifest(
            version,
            async ([manifest]) =>
                ((await Bun.file(manifest!).json()) as { version: string }).version,
        );
    },
    copyManifest: (from, to) =>
        withManifest(from, async (files) => {
            await gh('release', 'upload', `v${to}`, ...files, '--clobber');
        }),
    markLatest: async (version) => {
        await gh('release', 'edit', `v${version}`, '--latest');
    },
};

if (import.meta.main) {
    const version = process.argv[2]?.replace(/^v/, '');
    if (!version) throw new Error('Usage: latest.ts <version>');
    const { latest, offers } = await finishRelease(version, onGitHub);
    console.log(
        latest === version
            ? `v${version} is the latest release.`
            : `v${latest} is newer and stays the latest release.`,
    );
    // On the run's page: the desktop jobs don't fail the run, so nothing else would say it.
    if (latest === version && offers !== version)
        console.log(
            `::warning::The desktop app has no update to ${version} yet: installed apps ${offers ? `are still offered ${offers}` : 'find no update information'}. To build and attach it: gh workflow run release.yml -f version=${version}`,
        );
}
