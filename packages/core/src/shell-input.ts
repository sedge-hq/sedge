// How the desktop app types into a `!` command that the sedge it runs started (apps/cli
// user-shell.ts): an input dialog whose title is this marker rather than words, which the app answers
// with what to type, and a status that says whether to hide it. No imports, so the app can load it.

const MARK = 'sedge-shell-input:';

export type ShellInput = { run: string; command: string };
export type ShellWaiting = { hidden: boolean; asking: boolean; prompt: string };

export const shellInputTitle = (run: string, command: string) =>
    `${MARK}${JSON.stringify({ run, command } satisfies ShellInput)}`;

export const readShellInputTitle = (title: string): ShellInput | undefined =>
    title.startsWith(MARK) ? (JSON.parse(title.slice(MARK.length)) as ShellInput) : undefined;

/** The status' key, for the run it's about. */
export const shellInputStatus = (run: string) => `${MARK}${run}`;

export const readShellInputStatus = (key: string): string | undefined =>
    key.startsWith(MARK) ? key.slice(MARK.length) : undefined;
