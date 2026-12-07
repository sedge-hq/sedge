// The app's own JSON files (tabs, prefs, drafts): written whole or not at all, and read as nothing
// when they can't be. A write that stopped halfway, or two that overlapped (a reload while one was
// going), once left a file with the end of an older one after it, and the app started with no tabs.
import fs from 'fs/promises';

let writes = 0;

/** Writes `value` beside `file`, then moves it over: a reader sees the old file or the new one. */
export async function writeJson(file: string, value: unknown, space = 1) {
    const temp = `${file}.${++writes}.tmp`;
    await fs.writeFile(temp, JSON.stringify(value, null, space));
    await fs.rename(temp, file);
}

/** What `file` holds, or null when it's missing or isn't JSON. */
export const readJson = (file: string): Promise<unknown> =>
    fs.readFile(file, 'utf8').then(
        (text) => {
            try {
                return JSON.parse(text as string) as unknown;
            } catch {
                return null;
            }
        },
        () => null,
    );
