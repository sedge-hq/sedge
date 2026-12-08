/** Runs a command and says how it ended; tests put their own in to see what would run. */
export type Spawn = (argv: ReadonlyArray<string>) => Promise<{ code: number; stderr: string }>;

export const spawn: Spawn = async (argv) => {
    const proc = Bun.spawn([...argv], { stdin: 'ignore', stdout: 'ignore', stderr: 'pipe' });
    const [code, stderr] = await Promise.all([proc.exited, new Response(proc.stderr).text()]);
    return { code, stderr };
};

/*
 * The scripts are fixed: what to send and to whom come in as `on run argv` arguments, after `--`
 * so that one starting with `-` isn't read as an option. Nothing anyone writes is ever part of a
 * script.
 */
const TEXT = [
    'on run argv',
    'set theText to item 1 of argv',
    'set theHandle to item 2 of argv',
    'tell application "Messages"',
    'set theAccount to 1st account whose service type = iMessage',
    'send theText to participant theHandle of theAccount',
    'end tell',
    'end run',
];

const FILE = [
    'on run argv',
    'set theFile to POSIX file (item 1 of argv)',
    'set theHandle to item 2 of argv',
    'tell application "Messages"',
    'set theAccount to 1st account whose service type = iMessage',
    'send theFile to participant theHandle of theAccount',
    'end tell',
    'end run',
];

/** The command that has Messages send `what` (text, or a file's path) to `handle` over iMessage. */
export const osascript = (kind: 'text' | 'file', what: string, handle: string) => [
    'osascript',
    ...(kind === 'text' ? TEXT : FILE).flatMap((line) => ['-e', line]),
    '--',
    what,
    handle,
];

/** Sends through Messages, and says plainly what to do when macOS won't let it. */
export const send = async (run: Spawn, kind: 'text' | 'file', what: string, handle: string) => {
    const { code, stderr } = await run(osascript(kind, what, handle));
    if (code === 0) return;
    if (/-1743|not authori[sz]ed/i.test(stderr))
        throw new Error(
            "sedge isn't allowed to control Messages: in System Settings → Privacy & Security → Automation, turn on Messages under sedge",
        );
    throw new Error(`Messages couldn't send it: ${stderr.trim() || `osascript exited ${code}`}`);
};
