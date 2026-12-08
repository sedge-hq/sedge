import type { AppEntry, SedgePaths } from '@sedge-hq/core';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AppFiles } from './app-build';

/**
 * Every version of an app sedge saved, so its History can show them and go back to one. A version
 * is what was saved: the entry and the files (an app sedge builds) or the page (one of HTML). The
 * built page isn't kept: going back builds it again.
 */
export interface AppVersion {
    /** When it was saved, in ms; also its id. */
    readonly at: number;
    /** Who saved it: an agent (`sedge`, or another's name), or `you` (going back to one). */
    readonly by: string;
    /** What it was, in a line: "Made", "Changed", "Went back to the version of …". */
    readonly note: string;
    readonly entry: AppEntry;
    readonly files?: AppFiles;
    readonly html?: string;
}

/** The most versions kept per app; the oldest go first. */
export const VERSIONS_KEPT = 50;

const folder = (paths: SedgePaths, name: string) => join(paths.apps, '.history', name);

/** Keeps a version of an app as it was just saved. */
export const keepVersion = async (
    paths: SedgePaths,
    name: string,
    version: Omit<AppVersion, 'at'> & { readonly at?: number },
) => {
    const dir = folder(paths, name);
    await mkdir(dir, { recursive: true });
    const existing = await versionIds(paths, name);
    // Two saves in the same millisecond keep both.
    let at = version.at ?? Date.now();
    while (existing.includes(at)) at++;
    const kept: AppVersion = {
        at,
        by: version.by,
        note: version.note,
        entry: version.entry,
        ...(version.files ? { files: version.files } : {}),
        ...(version.files ? {} : version.html !== undefined ? { html: version.html } : {}),
    };
    await writeFile(join(dir, `${at}.json`), JSON.stringify(kept));
    const all = [...existing, at].sort((a, b) => a - b);
    for (const old of all.slice(0, Math.max(0, all.length - VERSIONS_KEPT)))
        await rm(join(dir, `${old}.json`), { force: true });
    return kept;
};

const versionIds = async (paths: SedgePaths, name: string) =>
    (await readdir(folder(paths, name)).catch(() => [] as Array<string>))
        .map((file) => /^(\d+)\.json$/.exec(file)?.[1])
        .filter((id): id is string => id !== undefined)
        .map(Number);

/** An app's versions, newest first, without what they hold (for a list). */
export const listVersions = async (paths: SedgePaths, name: string) => {
    const ids = (await versionIds(paths, name)).sort((a, b) => b - a);
    const versions: Array<
        Omit<AppVersion, 'files' | 'html' | 'entry'> & { title: string; kind: 'files' | 'page' }
    > = [];
    for (const id of ids) {
        const version = await readVersion(paths, name, id);
        if (!version) continue;
        versions.push({
            at: version.at,
            by: version.by,
            note: version.note,
            title: version.entry.title,
            kind: version.files ? 'files' : 'page',
        });
    }
    return versions;
};

/** One version, whole; `undefined` when there's none by that id. */
export const readVersion = async (paths: SedgePaths, name: string, at: number) => {
    const text = await readFile(join(folder(paths, name), `${at}.json`), 'utf8').catch(
        () => undefined,
    );
    return text ? (JSON.parse(text) as AppVersion) : undefined;
};

/** Forgets an app's versions (it was removed). */
export const forgetVersions = (paths: SedgePaths, name: string) =>
    rm(folder(paths, name), { recursive: true, force: true });
