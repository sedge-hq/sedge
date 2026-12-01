// An agent's memory, as the daemon's memory RPCs shape it: MemoryFiles, ReadMemory, WriteMemory,
// RenameMemory, DeleteMemory. When the daemon has them (its `Hello` lists them in `protocol`)
// every call goes through it; an older daemon gets the STAND-IN below, which writes
// ~/.sedge/memory directly (granted in nsh.json) and keeps MEMORY.md's links in step the same way.
import fs from 'fs/promises';
import { config } from './config';
import { parentOf } from './paths';
import { daemon } from './store';

export type MemoryFile = { path: string; size: number; modified: number };

export interface MemoryStore {
    files(agent: string): Promise<MemoryFile[]>;
    read(agent: string, path: string): Promise<string>;
    write(agent: string, path: string, content: string): Promise<{ created: boolean }>;
    rename(agent: string, from: string, to: string): Promise<void>;
    remove(agent: string, path: string): Promise<void>;
}

export const INDEX = 'MEMORY.md';

const viaRpc: MemoryStore = {
    files: (agent) => daemon.call('MemoryFiles', { agent }),
    read: (agent, path) => daemon.call('ReadMemory', { agent, path }),
    write: (agent, path, content) => daemon.call('WriteMemory', { agent, path, content }),
    rename: (agent, from, to) => daemon.call('RenameMemory', { agent, from, to }),
    remove: (agent, path) => daemon.call('DeleteMemory', { agent, path }),
};

// ---- STAND-IN: direct file access, for a daemon without the memory RPCs ----
const root = config.memory;
/** memoryOf in packages/daemon/src/threads.ts. */
const folderOf = (agent: string) => (agent === 'main' ? root : config.join(root, 'agents', agent));
const inside = (path: string) => {
    if (/^[/\\]|^[a-z]:/i.test(path) || path.split(/[/\\]/).includes('..'))
        throw new Error(`${path} is outside the memory folder`);
    return path;
};
/** A note's file: `path` is relative, with `/` (as the daemon names them). */
const fileOf = (agent: string, path: string) => config.join(folderOf(agent), inside(path));

async function walk(dir: string, prefix = ''): Promise<MemoryFile[]> {
    const entries = (await fs.readdir(dir, { withFileTypes: true })) as unknown as Array<{
        name: string;
        isDirectory(): boolean;
    }>;
    const out: MemoryFile[] = [];
    for (const e of entries) {
        // main's folder holds the other agents' folders: those are theirs.
        if (!prefix && dir === root && e.name === 'agents') continue;
        if (e.isDirectory())
            out.push(...(await walk(config.join(dir, e.name), `${prefix}${e.name}/`)));
        else {
            const stat = await fs.stat(config.join(dir, e.name));
            out.push({ path: `${prefix}${e.name}`, size: stat.size, modified: stat.mtimeMs });
        }
    }
    return out;
}

/** MEMORY.md links its notes as `- [name](name)`: add, drop or repoint them. */
async function reindex(
    dir: string,
    change: { add?: string; remove?: string; rename?: [string, string] },
) {
    const index = config.join(dir, INDEX);
    let text = (await fs.readFile(index, 'utf8').catch(() => '# Memory\n')) as string;
    const link = (f: string) => `](${f})`;
    if (change.remove)
        text = text
            .split('\n')
            .filter((l) => !l.includes(link(change.remove!)))
            .join('\n');
    if (change.rename) {
        const [from, to] = change.rename;
        text = text.split(link(from)).join(link(to)).split(`[${from}]`).join(`[${to}]`);
    }
    if (change.add && !text.includes(link(change.add)))
        text = `${text.replace(/\n*$/, '\n')}- [${change.add}](${change.add})\n`;
    await fs.writeFile(index, text);
}

const direct: MemoryStore = {
    async files(agent) {
        await fs.mkdir(folderOf(agent), { recursive: true });
        const list = await walk(folderOf(agent));
        return list.sort((a, b) =>
            a.path === INDEX ? -1 : b.path === INDEX ? 1 : a.path.localeCompare(b.path),
        );
    },
    read: async (agent, path) => (await fs.readFile(fileOf(agent, path), 'utf8')) as string,
    async write(agent, path, content) {
        const file = fileOf(agent, path);
        const created = !(await fs.exists(file));
        if (path.includes('/')) await fs.mkdir(parentOf(file), { recursive: true });
        await fs.writeFile(file, content);
        if (created && path !== INDEX) await reindex(folderOf(agent), { add: path });
        return { created };
    },
    async rename(agent, from, to) {
        if (from === INDEX) throw new Error(`${INDEX} can't be renamed`);
        await fs.rename(fileOf(agent, from), fileOf(agent, to));
        await reindex(folderOf(agent), { rename: [from, to] });
    },
    async remove(agent, path) {
        if (path === INDEX) throw new Error(`${INDEX} can't be deleted`);
        await fs.unlink(fileOf(agent, path));
        await reindex(folderOf(agent), { remove: path });
    },
};
// ---- end of the stand-in ----

let chosen: MemoryStore | null = null;

/** The RPCs when the daemon speaks them, else the stand-in. */
export async function memoryStore(): Promise<{ store: MemoryStore; viaDaemon: boolean }> {
    if (!chosen) {
        const hello = await daemon.call<{ protocol?: string }>('Hello');
        chosen = (hello.protocol ?? '').split(',').includes('MemoryFiles') ? viaRpc : direct;
    }
    return { store: chosen, viaDaemon: chosen === viaRpc };
}
