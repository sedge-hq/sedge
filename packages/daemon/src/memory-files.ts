import { type SedgePaths } from '@sedge-hq/core';
import {
    lstat,
    mkdir,
    readdir,
    readFile,
    realpath,
    rename,
    rm,
    stat,
    writeFile,
} from 'node:fs/promises';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { ensureMemory, MEMORY_INDEX } from './memory';
import { MAIN, memoryOf } from './threads';

/** The most a memory file may hold when written through the daemon. */
const MOST = 1_000_000;

export interface MemoryFile {
    /** Relative to the agent's memory folder, with `/`: `MEMORY.md`, `people/ada.md`. */
    readonly path: string;
    readonly size: number;
    readonly modified: number;
}

/**
 * One agent's memory files, for clients (the desktop app) to list, read and edit. Every path is
 * relative to that agent's folder and can't leave it: no `..`, no absolute paths, no links out,
 * and `main`'s folder doesn't reach into the other agents' (`agents/`). Adding, renaming or deleting
 * a note keeps `MEMORY.md`'s links in step, since that index is what the agent reads every run.
 */
export const memoryFiles = (paths: SedgePaths, agents: () => Promise<ReadonlyArray<string>>) => {
    const folder = async (agent: string) => {
        if (agent !== MAIN && !(await agents()).includes(agent))
            throw new Error(`There's no agent "${agent}".`);
        const dir = memoryOf(paths, agent);
        await ensureMemory(dir);
        return dir;
    };

    /** The file's full path, after making sure it stays inside the folder. */
    const inside = async (agent: string, path: string) => {
        const dir = await folder(agent);
        const clean = path.replaceAll('\\', '/').replace(/^\.\//, '');
        if (
            clean === '' ||
            clean.startsWith('/') ||
            /^[a-z]:/i.test(clean) ||
            clean.split('/').some((part) => part === '..' || part === '')
        )
            throw new Error(`"${path}" isn't a file in the memory folder.`);
        if (agent === MAIN && (clean === 'agents' || clean.startsWith('agents/')))
            throw new Error("Other agents' memory is under their own name, not main's.");
        const full = resolve(dir, clean);
        const root = await realpath(dir);
        // The nearest existing folder on the way must really be inside: a link can't lead out.
        let existing = dirname(full);
        while (!(await stat(existing).catch(() => undefined))) existing = dirname(existing);
        const real = await realpath(existing);
        if (real !== root && !real.startsWith(root + sep))
            throw new Error(`"${path}" isn't a file in the memory folder.`);
        const link = await lstat(full).catch(() => undefined);
        if (link?.isSymbolicLink()) throw new Error(`"${path}" is a link; edit what it points to.`);
        return { dir, full, path: clean };
    };

    const editIndex = async (dir: string, change: (text: string) => string) => {
        const index = join(dir, MEMORY_INDEX);
        const text = await readFile(index, 'utf8').catch(() => '');
        const next = change(text);
        if (next !== text) await writeFile(index, next);
    };
    const linksTo = (path: string) =>
        new RegExp(`\\]\\(\\.?/?${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`);

    return {
        list: async (agent: string): Promise<ReadonlyArray<MemoryFile>> => {
            const dir = await folder(agent);
            const walk = async (at: string): Promise<Array<MemoryFile>> => {
                const entries = await readdir(at, { withFileTypes: true }).catch(() => []);
                const found = await Promise.all(
                    entries.map(async (entry) => {
                        const full = join(at, entry.name);
                        const path = relative(dir, full).split(sep).join('/');
                        if (agent === MAIN && path === 'agents') return [];
                        if (entry.isDirectory()) return walk(full);
                        if (!entry.isFile()) return [];
                        const info = await stat(full);
                        return [{ path, size: info.size, modified: info.mtimeMs }];
                    }),
                );
                return found.flat();
            };
            const files = await walk(dir);
            // The index first, then the rest by path.
            return files.sort((a, b) =>
                a.path === MEMORY_INDEX
                    ? -1
                    : b.path === MEMORY_INDEX
                      ? 1
                      : a.path.localeCompare(b.path),
            );
        },

        read: async (agent: string, path: string) => {
            const { full } = await inside(agent, path);
            const info = await stat(full).catch(() => undefined);
            if (!info?.isFile()) throw new Error(`There's no "${path}" in ${agent}'s memory.`);
            return readFile(full, 'utf8');
        },

        /** Writes a file, creating it (and its folders) when it's new; a new note is linked from the index. */
        write: async (agent: string, path: string, content: string) => {
            if (Buffer.byteLength(content) > MOST)
                throw new Error('That is over 1 MB; memory files are notes.');
            const { dir, full, path: clean } = await inside(agent, path);
            const isNew = !(await stat(full).catch(() => undefined));
            await mkdir(dirname(full), { recursive: true });
            await writeFile(full, content);
            if (isNew && clean !== MEMORY_INDEX)
                await editIndex(dir, (text) =>
                    linksTo(clean).test(text)
                        ? text
                        : `${text.trimEnd()}\n- [${clean}](${clean})\n`,
                );
            return { created: isNew };
        },

        rename: async (agent: string, from: string, to: string) => {
            const source = await inside(agent, from);
            const target = await inside(agent, to);
            if (source.path === MEMORY_INDEX || target.path === MEMORY_INDEX)
                throw new Error('MEMORY.md stays MEMORY.md: it is what the agent reads first.');
            if (!(await stat(source.full).catch(() => undefined))?.isFile())
                throw new Error(`There's no "${from}" in ${agent}'s memory.`);
            if (await stat(target.full).catch(() => undefined))
                throw new Error(`"${to}" is already there.`);
            await mkdir(dirname(target.full), { recursive: true });
            await rename(source.full, target.full);
            await editIndex(source.dir, (text) =>
                text.replace(new RegExp(linksTo(source.path).source, 'g'), `](${target.path})`),
            );
        },

        /** Deletes a note, and the index's lines that link to it. MEMORY.md itself can be emptied, not deleted. */
        remove: async (agent: string, path: string) => {
            const { dir, full, path: clean } = await inside(agent, path);
            if (clean === MEMORY_INDEX)
                throw new Error(
                    "MEMORY.md can't be deleted: empty it instead, if that's what you want.",
                );
            if (!(await stat(full).catch(() => undefined))?.isFile())
                throw new Error(`There's no "${path}" in ${agent}'s memory.`);
            await rm(full);
            const link = linksTo(clean);
            await editIndex(dir, (text) =>
                text
                    .split('\n')
                    .filter((line) => !link.test(line))
                    .join('\n'),
            );
        },
    };
};

export type MemoryFiles = ReturnType<typeof memoryFiles>;
