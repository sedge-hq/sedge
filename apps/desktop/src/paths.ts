// Where the app reads and writes, for one platform, as plain strings. No NSH imports: config.ts
// builds the app's own from what the host says, and the tests build Windows', Linux's and macOS's
// to check each one against the capabilities nsh.json grants (test/paths.test.ts).

export type Os = 'macos' | 'windows' | 'linux' | (string & {});

export const sepFor = (os: Os) => (os === 'windows' ? '\\' : '/');

/** Joins with `os`'s separator; a `/` inside a part (a relative path from pi or the daemon) becomes it too. */
export const joinFor =
    (os: Os) =>
    (...parts: string[]) => {
        const sep = sepFor(os);
        return parts
            .map((part, i) => {
                const own = os === 'windows' ? part.replace(/\//g, '\\') : part;
                return i === 0
                    ? own.replace(/[/\\]+$/, '') || own
                    : own.replace(/^[/\\]+|[/\\]+$/g, '');
            })
            .filter(Boolean)
            .join(sep);
    };

/** The last part of a path, whichever separator it uses. */
export const baseName = (path: string) => path.split(/[/\\]/).filter(Boolean).pop() ?? path;

/** The folder a path is in, whichever separator it uses. */
export const parentOf = (path: string) =>
    path.slice(0, Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')));

export type PathsInput = {
    os: Os;
    home: string;
    /** The app's own folder: NSH's `process.dataDir` in a release, the throwaway one in a dev build. */
    appData: string;
    /** ~/.sedge, or a dev build's throwaway home. */
    sedgeHome: string;
    /** pi's agent folder (logins and sessions). */
    agentDir: string;
};

export function appPaths({ os, home, appData, sedgeHome, agentDir }: PathsInput) {
    const join = joinFor(os);
    const workspace = join(sedgeHome, 'workspace');
    /** A folder for chats started in `cwd`, as pi names its own (so the app and the terminal share them). */
    const sessionFolder = (cwd: string) =>
        join(agentDir, 'sessions', `--${cwd.replace(/^[/\\]/, '').replace(/[/\\:]/g, '-')}--`);
    return {
        os,
        sep: sepFor(os),
        join,
        home,
        sedgeHome,
        agentDir,
        workspace,
        memory: join(sedgeHome, 'memory'),
        configFile: join(sedgeHome, 'config.json'),
        appData,
        /** The app's own files, all inside `appData`. */
        files: {
            prefs: join(appData, '.prefs.json'),
            drafts: join(appData, '.drafts.json'),
            titles: join(appData, '.titles-v2.json'),
            chats: join(appData, '.chats.json'),
            tabs: join(appData, '.tabs.json'),
            snapshots: join(appData, '.snapshots'),
            /** A PDF being read, for the moment `sedge read-pdf` takes. */
            pdf: (stamp: number) => join(appData, `.pdf-${stamp}.pdf`),
            /** DEV only: the test command file, its sessions and the updater test's log. */
            devCommand: join(appData, 'demo-cmd.json'),
            devSessions: join(appData, '.sessions'),
            devUpdateLog: join(appData, 'update-test.json'),
        },
        sessionFolder,
    };
}

export type AppPaths = ReturnType<typeof appPaths>;

/**
 * Every path the app writes (or makes, moves or deletes), one example of each kind: what the
 * capabilities in nsh.json have to grant. Add to it with each new writer.
 */
export function writtenPaths(paths: AppPaths, project: string): string[] {
    const { files, join } = paths;
    const chat = join(paths.sessionFolder(project), '2026-01-01T00-00-00_abc.jsonl');
    return [
        files.prefs,
        files.drafts,
        files.titles,
        files.chats,
        files.tabs,
        // json-file.ts writes beside the file, then moves it over.
        `${files.tabs}.1.tmp`,
        join(files.snapshots, 'index.json'),
        join(files.snapshots, 'project.git'),
        files.pdf(1),
        // Moving, renaming and deleting chats; a new project's session folder.
        paths.sessionFolder(project),
        paths.sessionFolder(paths.workspace),
        chat,
        // The memory stand-in, for a daemon without the memory RPCs.
        join(paths.memory, 'MEMORY.md'),
        join(paths.memory, 'agents', 'helper', 'notes/today.md'),
        // Where the app runs its commands (a child's working folder must be writable).
        paths.appData,
    ];
}

/**
 * Whether `path` is inside one of `grants` (nsh.json's `capabilities.fs.read` or `.write`), with
 * `${dataDir}` and `${homeDir}` as the host fills them in. On Windows a grant's `/` is the
 * platform's `\`, and a path with a `/` in it never matches: a mixed path is a bug, whatever the
 * host would make of it.
 */
export function granted(
    path: string,
    grants: string[],
    vars: { os: Os; dataDir: string; homeDir: string },
): boolean {
    const sep = sepFor(vars.os);
    if (vars.os === 'windows' && path.includes('/')) return false;
    const norm = (p: string) => {
        const own = vars.os === 'windows' ? p.replace(/\//g, '\\') : p;
        const trimmed = own.replace(/[/\\]+$/, '');
        return vars.os === 'windows' ? trimmed.toLowerCase() : trimmed;
    };
    const target = norm(path);
    return grants.some((grant) => {
        const root = norm(
            grant.replaceAll('${dataDir}', vars.dataDir).replaceAll('${homeDir}', vars.homeDir),
        );
        return target === root || target.startsWith(root + sep);
    });
}
