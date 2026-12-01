// Start-up steps in the app's log. A packaged NSH app already writes its warnings, errors and `js`
// lines (console.log too) to a file in its data directory, rotated at 5 MB: on Windows
// %APPDATA%\sh.sedge.desktop\logs\app.log, on macOS ~/Library/Application
// Support/sh.sedge.desktop/logs/app.log, on Linux ~/.local/share/sh.sedge.desktop/logs/app.log
// (`process.logFile`). So these go to the console, and from there to that file.
import process from 'process';

/** The packaged app's log file (null in a development run, whose log is the terminal). */
export const logFile = (): string | null => {
    try {
        return (process as unknown as { logFile?: string | null }).logFile ?? null;
    } catch {
        return null;
    }
};

/**
 * Runs one start-up step, logging it, and keeps going when it throws: a platform that lacks
 * something (a menu role, an app event) costs that step, never the window.
 */
const done = new Set<string>();

export function step<A>(name: string, fn: () => A): A | undefined {
    try {
        const result = fn();
        // Once per step: the tray and the menus run again whenever what they show changes.
        if (!done.has(name)) (done.add(name), console.log(`start: ${name}`));
        return result;
    } catch (error) {
        console.error(
            `start: ${name} failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
        );
        return undefined;
    }
}
