// The chats in the sidebar: the saved sessions in this app's session folder (there's no RPC that
// lists sessions, so the folder is read; `--session-dir` points the session at it), newest first,
// grouped by day. A branch (a session whose header names a `parentSession`) sits under the chat it
// came from. Titles: the session's name (rename sets it), else a few words a small model wrote
// from the first message (cached), else the first line cut at a word boundary.
import fs from 'fs/promises';
import { effect, signal } from 'nsh';
import { askPlace, type AskPlace, withoutContext } from './ask-places';
import { config, sessionFolder } from './config';
import { prefs } from './prefs';
import { plainLine } from './plain';
import { anyChanged } from './sessions';
import { daemon, sessionsDir } from './store';

/**
 * The session folders to list: plain chats', then each project's, where projects.ts starts them
 * (`sessionFolder`, as pi names its own). The project folders were looked for under a folder they
 * aren't in, so a project's chats never showed in the sidebar.
 */
const folders = (): Array<{ dir: string; project: string | null }> => [
    { dir: sessionsDir, project: null },
    ...(prefs().projects ?? []).map((p) => ({ dir: sessionFolder(p), project: p })),
];

/** `project`: the folder it runs in (null: sedge's workspace, a plain chat). */
export type Chat = {
    path: string;
    title: string;
    full: string;
    at: number;
    parent: string | null;
    branches: Chat[];
    project: string | null;
    /** An Ask sedge conversation: the app, dashboard or workflow it was beside (ask-places.ts). */
    place: AskPlace | null;
};
export const chats = signal<Chat[]>([]);

/** Titles the model wrote, by session file (v2: from ChatTitle). */
const titlesFile = config.files.titles;
let titles: Record<string, string> | null = null;

/** A few words: the first line, cut at a word boundary near 40 characters. */
export function shortTitle(text: string) {
    const line =
        plain(text)
            .split('\n')
            .find((l) => l.trim())
            ?.trim()
            .replace(/\s+/g, ' ') ?? '';
    if (line.length <= 40) return line.replace(/[.:;,?!]+$/, '');
    const cut = line.slice(0, 40);
    const at = cut.lastIndexOf(' ');
    return (at > 20 ? cut.slice(0, at) : cut).replace(/[.:;,?!]+$/, '');
}

async function read(path: string) {
    const text = (await fs.readFile(path, 'utf8')) as string;
    let name: string | null = null;
    let first: string | null = null;
    let parent: string | null = null;
    for (const line of text.split('\n')) {
        if (!line) continue;
        const entry = JSON.parse(line) as {
            type?: string;
            name?: string;
            parentSession?: string;
            message?: { role?: string; content?: unknown };
        };
        if (entry.type === 'session') parent = entry.parentSession ?? null;
        if (entry.type === 'session_info' && entry.name !== undefined) name = entry.name || null;
        if (!first && entry.type === 'message' && entry.message?.role === 'user') {
            const c = entry.message.content;
            first =
                typeof c === 'string'
                    ? c
                    : Array.isArray(c)
                      ? ((
                            c.find((b: { type: string }) => b.type === 'text') as
                                | { text?: string }
                                | undefined
                        )?.text ?? null)
                      : null;
        }
    }
    return { name, first, parent };
}

/** Markdown out of a title: one plain line (plain.ts). */
const plain = (t: string) => plainLine(t);

/**
 * A few-word title for a chat from its first message: the daemon's ChatTitle (the small title
 * model). An answer that reads like a sentence rather than a title is ignored for the first words.
 */
async function generateTitle(first: string): Promise<string | null> {
    try {
        const { title } = await daemon.call<{ title: string }>('ChatTitle', {
            text: first.slice(0, 2000),
        });
        const t = plain(title).replace(/[.…:;]+$/, '');
        const words = t.split(/\s+/).length;
        return t && words <= 7 && !t.includes(':') ? t : null;
    } catch (e) {
        console.warn(`title: ${String(e)}`);
        return null;
    }
}

let naming = false;
async function nameMissing(list: Array<{ path: string; first: string }>) {
    if (naming || list.length === 0) return;
    naming = true;
    try {
        for (const { path, first } of list.slice(0, 8)) {
            const title = await generateTitle(first);
            if (!title) continue;
            titles![path] = title;
            await fs.writeFile(titlesFile, JSON.stringify(titles, null, 1));
            chats.set(chats().map((c) => (c.path === path ? { ...c, title } : c)));
        }
    } finally {
        naming = false;
    }
}

export async function loadChats() {
    titles ??= JSON.parse(
        ((await fs.readFile(titlesFile, 'utf8').catch(() => '{}')) as string) || '{}',
    ) as Record<string, string>;
    const files: Array<{ path: string; project: string | null }> = [];
    for (const { dir, project } of folders())
        for (const f of ((await fs.readdir(dir).catch(() => [])) as string[]).filter((f) =>
            f.endsWith('.jsonl'),
        ))
            files.push({ path: config.join(dir, f), project });
    const all: Chat[] = [];
    const unnamed: Array<{ path: string; first: string }> = [];
    for (const { path, project } of files) {
        const { name, first, parent } = await read(path).catch(() => ({
            name: null,
            first: null,
            parent: null,
        }));
        // Empty chats, and ones that only ran a slash command, aren't worth a row.
        if (!name && (!first || first.trim().startsWith('/'))) continue;
        const stat = await fs.stat(path);
        // An Ask sedge message starts with its context: the title is what was asked.
        const asked = first ? withoutContext(first) : first;
        const full = name ?? asked!.trim();
        const title = name ?? titles[path] ?? shortTitle(asked!);
        if (!name && !titles[path] && !parent) unnamed.push({ path, first: asked! });
        all.push({
            path,
            title,
            full,
            at: stat.mtimeMs,
            parent,
            branches: [],
            project,
            place: askPlace(first),
        });
    }
    // A branch goes under its root chat (one level); the root's time is its newest branch's.
    const byPath = new Map(all.map((c) => [c.path, c]));
    const rootOf = (c: Chat): Chat => {
        let at = c;
        for (let i = 0; i < 20 && at.parent && byPath.has(at.parent); i++)
            at = byPath.get(at.parent)!;
        return at;
    };
    const roots: Chat[] = [];
    for (const c of all) {
        const root = rootOf(c);
        if (root === c) roots.push(c);
        else root.branches.push(c);
    }
    for (const r of roots) {
        r.branches.sort((a, b) => b.at - a.at);
        r.at = Math.max(r.at, ...r.branches.map((b) => b.at));
    }
    chats.set(roots.sort((a, b) => b.at - a.at));
    void nameMissing(unnamed);
}

/** Today, Yesterday, Previous 7 days, Older: newest first. */
export function grouped(list: Chat[]): Array<{ label: string; chats: Chat[] }> {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    const today = day.getTime();
    const groups: Array<{ label: string; test: (at: number) => boolean }> = [
        { label: 'Today', test: (at) => at >= today },
        { label: 'Yesterday', test: (at) => at >= today - 86_400_000 && at < today },
        {
            label: 'Previous 7 days',
            test: (at) => at >= today - 7 * 86_400_000 && at < today - 86_400_000,
        },
        { label: 'Older', test: (at) => at < today - 7 * 86_400_000 },
    ];
    return groups
        .map((g) => ({ label: g.label, chats: list.filter((c) => g.test(c.at)) }))
        .filter((g) => g.chats.length > 0);
}

/** "just now", "4 minutes ago", "3 hours ago", then the date. */
export function relative(at: number, now = Date.now()) {
    const s = Math.max(0, Math.round((now - at) / 1000));
    if (s < 45) return 'just now';
    const m = Math.round(s / 60);
    if (m < 60) return m === 1 ? 'a minute ago' : `${m} minutes ago`;
    const h = Math.round(m / 60);
    if (h < 24) return h === 1 ? 'an hour ago' : `${h} hours ago`;
    return new Date(at).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

/** Ticks every 30 s, so relative times stay true. */
export const clock = signal(Date.now());
setInterval(() => clock.set(Date.now()), 30_000);

effect(() => {
    anyChanged();
    prefs().projects;
    void loadChats();
});
