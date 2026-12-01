import { defineSignal, field, type Happening, type Kit } from '@sedge-hq/kit';
import { createHash } from 'node:crypto';
import { readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, relative, resolve } from 'node:path';

/**
 * What's skipped unless the user says otherwise: editors' swap and backup files, downloads still
 * in progress, temporary files, and folders that churn.
 */
export const SKIP = [
    'node_modules',
    '.git',
    '.DS_Store',
    '*.swp',
    '*.swx',
    '*~',
    '.#*',
    '*.tmp',
    '*.part',
    '*.crdownload',
    '*.download',
    '.~lock.*',
];
/** Files a snapshot keeps track of, at most. */
const LIMIT = 5_000;
const SHOWN = 20;
/** A file that never holds still is reported anyway after this long. */
const RESTLESS = 60_000;

type Snapshot = Record<string, string>;

const expand = (path: string) => resolve(path.replace(/^~(?=$|\/)/, homedir()));

/**
 * What to skip: a pattern without a `/` is matched against each file's and folder's name, one with
 * a `/` against its path in the folder.
 */
export const skipper = (patterns: ReadonlyArray<string>) => {
    const names = patterns.filter((p) => !p.includes('/')).map((p) => new Bun.Glob(p));
    const paths = patterns
        .filter((p) => p.includes('/'))
        .map((p) => new Bun.Glob(p.replace(/^\/|\/$/g, '')));
    return (name: string, path: string) =>
        names.some((glob) => glob.match(name)) || paths.some((glob) => glob.match(path));
};

/** Each file under `root` that `glob` matches, as its size and time of last change. */
export const snapshot = async (
    root: string,
    glob: Bun.Glob,
    skip: (name: string, path: string) => boolean = skipper(SKIP),
): Promise<Snapshot> => {
    const found: Snapshot = {};
    let count = 0;
    const walk = async (dir: string): Promise<void> => {
        const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
        for (const entry of entries) {
            if (count >= LIMIT) return;
            const path = join(dir, entry.name);
            const rel = relative(root, path);
            if (skip(entry.name, rel.replaceAll('\\', '/'))) continue;
            if (entry.isDirectory()) await walk(path);
            else if (entry.isFile() && glob.match(rel)) {
                const info = await stat(path).catch(() => undefined);
                if (!info) continue;
                found[rel] = `${info.size}:${Math.round(info.mtimeMs)}`;
                count++;
            }
        }
    };
    const info = await stat(root);
    if (info.isFile()) return { [root]: `${info.size}:${Math.round(info.mtimeMs)}` };
    await walk(root);
    return found;
};

export const compare = (before: Snapshot, now: Snapshot) => ({
    created: Object.keys(now).filter((path) => !(path in before)),
    changed: Object.keys(now).filter((path) => path in before && before[path] !== now[path]),
    removed: Object.keys(before).filter((path) => !(path in now)),
});

const list = (mark: string, paths: Array<string>) => [
    ...paths.slice(0, SHOWN).map((path) => `${mark} ${path}`),
    ...(paths.length > SHOWN ? [`  … and ${paths.length - SHOWN} more`] : []),
];

/** A file still being written: since when it has looked like this, and since when it has changed. */
interface Pending {
    readonly sig: string;
    readonly since: number;
    readonly first: number;
}

/**
 * What to report now: the folder as it is once every file that differs from what was reported has
 * held still for `settle` ms (the same size and time of change for that long, or a time of change
 * that long ago), and until then what was reported, so a save or a download, and what else
 * changed with it, is one event. A file that keeps changing for a minute counts as still, so a
 * log that's always written is reported anyway.
 */
export const settled = (
    reported: Snapshot,
    now: Snapshot,
    pending: Map<string, Pending>,
    settle: number,
    at: number,
): { ready: Snapshot; waiting: number } => {
    let waiting = 0;
    for (const [path, sig] of Object.entries(now)) {
        if (reported[path] === sig) {
            pending.delete(path);
            continue;
        }
        const seen = pending.get(path);
        const held = seen?.sig === sig ? seen : { sig, since: at, first: seen?.first ?? at };
        pending.set(path, held);
        const mtime = Number(sig.split(':')[1]);
        const still = at - held.since >= settle || (mtime <= at && at - mtime >= settle);
        if (!still && at - held.first < Math.max(RESTLESS, settle)) waiting++;
    }
    for (const path of pending.keys()) if (!(path in now)) pending.delete(path);
    if (waiting > 0) return { ready: reported, waiting };
    pending.clear();
    return { ready: now, waiting: 0 };
};

interface Settings {
    readonly path: string;
    readonly pattern?: string | undefined;
    readonly seconds?: number | undefined;
    readonly settle?: number | undefined;
    readonly skip?: ReadonlyArray<string> | undefined;
}

async function* watch(s: Settings, kit: Kit): AsyncGenerator<Happening> {
    const root = expand(s.path);
    const glob = new Bun.Glob(s.pattern ?? '**/*');
    const skip = skipper(s.skip ?? SKIP);
    const every = Math.max(s.seconds ?? 10, 0.01) * 1000;
    const settle = Math.max(s.settle ?? 2, 0) * 1000;
    const pending = new Map<string, Pending>();
    while (!kit.signal.aborted) {
        const now = await snapshot(root, glob, skip);
        const saved = await kit.memo.get('snapshot');
        // The first look only learns what's there.
        if (saved === undefined) {
            await kit.memo.set('snapshot', JSON.stringify(now));
            kit.status(`watching ${Object.keys(now).length} files in ${root}`);
            await kit.sleep(every);
            continue;
        }
        const before = JSON.parse(saved) as Snapshot;
        const { ready, waiting } = settled(before, now, pending, settle, Date.now());
        await kit.memo.set('snapshot', JSON.stringify(ready));
        kit.status(
            `watching ${Object.keys(now).length} files in ${root}${waiting ? `, ${waiting} still being written` : ''}`,
        );
        const { created, changed, removed } = compare(before, ready);
        if (created.length + changed.length + removed.length > 0) {
            const counts = [
                created.length ? `${created.length} created` : '',
                changed.length ? `${changed.length} changed` : '',
                removed.length ? `${removed.length} removed` : '',
            ].filter(Boolean);
            yield {
                text: [
                    `In ${root}: ${counts.join(', ')}.`,
                    ...list('+', created),
                    ...list('~', changed),
                    ...list('-', removed),
                ].join('\n'),
                key: createHash('sha256')
                    .update(JSON.stringify([saved, ready]))
                    .digest('hex')
                    .slice(0, 16),
            };
        }
        // A file waiting to settle is looked at again once it could have.
        await kit.sleep(waiting ? Math.min(every, Math.max(settle, 50)) : every);
    }
}

/** A folder (or one file) whose files are created, changed or removed: a drop folder, a log, a build. */
export default defineSignal({
    name: 'files',
    summary: 'files created, changed or removed in a folder on this machine',
    settings: {
        path: field.text('The folder, or one file, to watch. ~ is your home folder.'),
        pattern: field.optional(
            field.text('Only files matching this glob, like "**/*.csv" or "*.log". Default: all.'),
        ),
        seconds: field.optional(field.number('How often to look, in seconds. Default: 10.')),
        settle: field.optional(
            field.number(
                'Report a new or changed file once it has held still this many seconds, so a save or a download is one event. Default: 2; 0 reports it as soon as it is seen.',
            ),
        ),
        skip: field.optional(
            field.list(
                `Files and folders to leave out: a name or glob (*.tmp), or a path in the folder with a / (build/**). Default: ${SKIP.join(', ')}. An empty list leaves nothing out.`,
            ),
        ),
    },
    watch,
});
