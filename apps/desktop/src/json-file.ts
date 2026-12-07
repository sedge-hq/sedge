// The app's own JSON files (tabs, prefs, drafts): written whole or not at all, and read as nothing
// when they can't be. A write that stopped halfway, or two that overlapped (a reload while one was
// going), once left a file with the end of an older one after it, and the app started with no tabs.
import fs from 'fs/promises';

let writes = 0;
/** Per file: the write going on now, and the newest one waiting behind it. */
const queues = new Map<string, { running: Promise<void>; next?: string }>();

/** Moves `temp` over `file`, waiting a moment while Windows still has `file` busy (EPERM, EBUSY). */
async function moveOver(temp: string, file: string) {
    for (let tries = 0; ; tries++) {
        try {
            return await fs.rename(temp, file);
        } catch (e) {
            const code = (e as { code?: string }).code;
            if (tries >= 8 || !['EPERM', 'EBUSY', 'EACCES'].includes(code ?? '')) {
                await fs.unlink(temp).catch(() => undefined);
                throw e;
            }
            await new Promise((done) => setTimeout(done, 15 * (tries + 1)));
        }
    }
}

/**
 * Writes `value` beside `file`, then moves it over: a reader sees the old file or the new one.
 * Writes to one file go one at a time, the newest winning: one overtaken while it waited is skipped,
 * and two never move over the file at once (which Windows refuses).
 */
export function writeJson(file: string, value: unknown, space = 1): Promise<void> {
    const text = JSON.stringify(value, null, space);
    const queue = queues.get(file);
    if (queue) {
        queue.next = text;
        return queue.running.then(() => flush(file));
    }
    const running = write(file, text).finally(() => {
        if (queues.get(file)?.running === running && !queues.get(file)?.next) queues.delete(file);
    });
    queues.set(file, { running });
    return running;
}

/** Writes what's waiting for `file`, if anything still is. */
function flush(file: string): Promise<void> {
    const queue = queues.get(file);
    if (!queue?.next) return queue?.running ?? Promise.resolve();
    const text = queue.next;
    queue.next = undefined;
    const running = write(file, text).finally(() => {
        if (queues.get(file)?.running === running && !queues.get(file)?.next) queues.delete(file);
    });
    queue.running = running;
    return running;
}

async function write(file: string, text: string) {
    const temp = `${file}.${++writes}.tmp`;
    await fs.writeFile(temp, text);
    await moveOver(temp, file);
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
