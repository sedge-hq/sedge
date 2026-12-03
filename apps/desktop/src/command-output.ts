// How a shell command's result reads in the chat (command-block.tsx). No NSH imports, so the tests
// can run it.

/** Lines shown before "Show all", the latest ones, as in the terminal. */
export const LINES = 20;

/** The end of an output, and how many lines before it aren't shown. */
export function shownOutput(output: string, all: boolean) {
    // Only the end is trimmed: a first line's indent is part of a table or a tree.
    const lines = output.replace(/\s+$/, '').split('\n');
    const hidden = all ? 0 : Math.max(0, lines.length - LINES);
    return { text: lines.slice(hidden).join('\n'), hidden };
}

/** How it ended, when that isn't simply well. */
export const endedAs = (run: { state: string; exitCode?: number; stopped?: boolean }) =>
    run.state === 'running'
        ? null
        : run.stopped
          ? 'stopped'
          : run.exitCode
            ? `exit ${run.exitCode}`
            : run.state === 'error'
              ? 'failed'
              : null;

/** `!cmd` runs a command and the model sees it with your next message; `!!cmd` keeps it from it. */
export function shellCommand(text: string): { command: string; unseen: boolean } | null {
    if (!text.startsWith('!')) return null;
    const unseen = text.startsWith('!!');
    return { command: text.slice(unseen ? 2 : 1).trim(), unseen };
}
