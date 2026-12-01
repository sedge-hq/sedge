// A project's files for `@` mentions and the side panel: git's list when the folder is a git
// repository (tracked and untracked, .gitignore respected), else a shallow `find` that skips
// hidden folders and node_modules. Cached for a few seconds. Fuzzy matching as pi's editor does
// it in spirit: every typed character in order, earning more for the file name, runs and starts.
import { sh } from './projects';

export type Entry = { path: string; dir: boolean };
const cache = new Map<string, { at: number; entries: Entry[] }>();
const MAX = 20_000;

export async function listFiles(root: string): Promise<Entry[]> {
    const hit = cache.get(root);
    if (hit && Date.now() - hit.at < 5000) return hit.entries;
    let files: string[] = [];
    const g = await sh(['git', '-C', root, 'ls-files', '-co', '--exclude-standard'], root).catch(
        () => null,
    );
    if (g && g.code === 0) files = g.stdout.split('\n').filter(Boolean);
    else {
        const f = await sh(
            [
                'find',
                '.',
                '-maxdepth',
                '6',
                '-type',
                'f',
                '-not',
                '-path',
                '*/.*',
                '-not',
                '-path',
                '*/node_modules/*',
            ],
            root,
        ).catch(() => null);
        files = (f?.stdout ?? '')
            .split('\n')
            .filter(Boolean)
            .map((p) => p.replace(/^\.\//, ''));
    }
    files = files.slice(0, MAX);
    const dirs = new Set<string>();
    for (const f of files) {
        const parts = f.split('/');
        for (let i = 1; i < parts.length; i++) dirs.add(`${parts.slice(0, i).join('/')}/`);
    }
    const entries = [
        ...[...dirs].map((path) => ({ path, dir: true })),
        ...files.map((path) => ({ path, dir: false })),
    ].sort((a, b) => a.path.localeCompare(b.path));
    cache.set(root, { at: Date.now(), entries });
    return entries;
}

/** A score for `query` in `path` (higher is better), or -1 when not every character is there. */
function score(query: string, path: string) {
    const p = path.toLowerCase();
    const q = query.toLowerCase();
    const base = p.replace(/\/$/, '').split('/').pop()!;
    if (!q) return 1000 - path.length;
    let s = 0;
    let at = -1;
    let run = 0;
    for (const ch of q) {
        const next = p.indexOf(ch, at + 1);
        if (next < 0) return -1;
        run = next === at + 1 ? run + 1 : 0;
        s += 10 + run * 5 - Math.min(next - at, 10);
        if (
            next === 0 ||
            p[next - 1] === '/' ||
            p[next - 1] === '-' ||
            p[next - 1] === '_' ||
            p[next - 1] === '.'
        )
            s += 8;
        at = next;
    }
    if (base.startsWith(q)) s += 60;
    else if (base.includes(q)) s += 30;
    return s - path.length * 0.2;
}

export function fuzzy(query: string, entries: Entry[], limit = 30): Entry[] {
    return entries
        .map((e) => ({ e, s: score(query, e.path) }))
        .filter((x) => x.s >= 0)
        .sort((a, b) => b.s - a.s)
        .slice(0, limit)
        .map((x) => x.e);
}

/** The mention pi's editor inserts for a path: `@path`, quoted when it has spaces. */
export const mention = (path: string) => (/[\s"]/.test(path) ? `@"${path}"` : `@${path}`);

/** The `@…` being typed just before the caret: where it starts and what is typed after `@`. */
export function mentionAt(text: string, caret: number): { start: number; query: string } | null {
    const before = text.slice(0, caret);
    const m = /(^|\s)@("?)([^\s"]*)$/.exec(before);
    if (!m) return null;
    return { start: before.length - m[3]!.length - m[2]!.length - 1, query: m[3]! };
}
