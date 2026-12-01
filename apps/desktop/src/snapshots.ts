// File snapshots for rewinding a project: before each turn that starts from idle, the project's
// working tree is committed into a hidden shadow repository in the app's folder (git with its own
// --git-dir; the project's own .git is never touched, and its .gitignore is respected). Rewinding
// can then put the files back as they were before that message. Folders with too many files are
// skipped, and the chat says so once.
import fs from 'fs/promises';
import { signal } from 'nsh';
import { Paths } from 'sedge-native';
import { listFiles } from './files';
import { config } from './config';
import { sh } from './projects';

const root = config.files.snapshots;
const indexFile = config.join(root, 'index.json');
/** Above this many files (after .gitignore), a project isn't snapshotted. */
export const MAX_FILES = 5000;

const slug = (project: string) => project.replace(/^\/+/, '').replace(/[/\\:]/g, '-');
const gitDir = (project: string) => config.join(root, `${slug(project)}.git`);
const git = (project: string, args: string[]) =>
    sh(
        [
            'git',
            '-c',
            'user.name=sedge',
            '-c',
            'user.email=snapshots@sedge.invalid',
            '-c',
            'core.autocrlf=false',
            `--git-dir=${gitDir(project)}`,
            `--work-tree=${project}`,
            ...args,
        ],
        project,
        60_000,
    );

/** Snapshots by `<session file>#<n>`: the tree before the n-th message of yours in that chat. */
let index: Record<string, string> | null = null;
async function loadIndex() {
    index ??= JSON.parse(
        ((await fs.readFile(indexFile, 'utf8').catch(() => '{}')) as string) || '{}',
    ) as Record<string, string>;
    return index;
}
async function saveIndex() {
    await fs.mkdir(root, { recursive: true }).catch(() => undefined);
    await fs.writeFile(indexFile, JSON.stringify(index, null, 1));
}

/** Projects skipped for size, with why (shown in the chat once). */
export const skipped = signal<Record<string, string>>({});

async function ensure(project: string) {
    const dir = gitDir(project);
    if (Paths.isDir(dir)) return;
    await fs.mkdir(root, { recursive: true }).catch(() => undefined);
    await sh(['git', 'init', '-q', '--bare', dir]);
    // Never descend into the project's own repository.
    await sh(['sh', '-c', `mkdir -p "${dir}/info" && printf '.git\\n' >> "${dir}/info/exclude"`]);
}

/** Commits the project's files as they are now; the commit's id, or null when skipped. */
export async function snapshot(project: string): Promise<string | null> {
    const files = (await listFiles(project)).filter((e) => !e.dir).length;
    if (files > MAX_FILES) {
        skipped.set({
            ...skipped(),
            [project]: `${files.toLocaleString()} files is more than the ${MAX_FILES.toLocaleString()} sedge snapshots, so rewinding here restores the conversation only.`,
        });
        return null;
    }
    await ensure(project);
    if ((await git(project, ['add', '-A', '.'])).code !== 0) return null;
    const tree = (await git(project, ['write-tree'])).stdout.trim();
    const parent = (await git(project, ['rev-parse', '-q', '--verify', 'HEAD'])).stdout.trim();
    const commit = (
        await git(project, [
            'commit-tree',
            tree,
            ...(parent ? ['-p', parent] : []),
            '-m',
            'before a turn',
        ])
    ).stdout.trim();
    if (!commit) return null;
    await git(project, ['update-ref', 'HEAD', commit]);
    return commit;
}

export async function remember(session: string, n: number, commit: string) {
    (await loadIndex())[`${session}#${n}`] = commit;
    await saveIndex();
}

export async function snapshotFor(session: string | null, n: number) {
    return session ? ((await loadIndex())[`${session}#${n}`] ?? null) : null;
}

/** After a rewind (a fork), the new chat keeps the snapshots of the messages it kept. */
export async function carryOver(from: string, to: string, upTo: number) {
    const idx = await loadIndex();
    for (let n = 0; n <= upTo; n++)
        if (idx[`${from}#${n}`]) idx[`${to}#${n}`] = idx[`${from}#${n}`]!;
    await saveIndex();
}

export type Change = { status: 'added' | 'changed' | 'deleted'; path: string };

/** What putting `commit` back would change, against the files now. */
export async function changesSince(project: string, commit: string): Promise<Change[]> {
    const now = await snapshot(project);
    if (!now) return [];
    const r = await git(project, ['diff', '--name-status', '--no-renames', now, commit]);
    return r.stdout
        .split('\n')
        .filter(Boolean)
        .map((l) => {
            const [s, ...p] = l.split('\t');
            // From now to then: a file added since is deleted by the rewind, and so on.
            return {
                status: s === 'A' ? 'added' : s === 'D' ? 'deleted' : 'changed',
                path: p.join('\t'),
            } as Change;
        });
}

/** Puts the project's files back as they were at `commit` (the state now is snapshotted first). */
export async function restoreFiles(project: string, commit: string) {
    await snapshot(project);
    const r = await git(project, ['read-tree', '-u', '--reset', commit]);
    if (r.code !== 0) throw new Error(r.stderr || "couldn't restore the files");
    await git(project, ['update-ref', 'HEAD', commit]);
}
