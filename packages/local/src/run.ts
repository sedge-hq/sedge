import { readdir, readFile, statfs } from 'node:fs/promises';

/** What a command printed and how it exited; 127 when it couldn't be started at all. */
export interface Ran {
    readonly code: number;
    readonly out: string;
}

/** Runs a program (no shell) and gives its output; the signals that poll the OS take a fake. */
export type Run = (argv: ReadonlyArray<string>) => Promise<Ran>;

/** A command this machine runs may take this long. */
const TIMEOUT = 15_000;

export const run: Run = async (argv) => {
    try {
        const child = Bun.spawn([...argv], {
            stdin: 'ignore',
            stdout: 'pipe',
            stderr: 'ignore',
            signal: AbortSignal.timeout(TIMEOUT),
        });
        const [out, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
        return { code, out };
    } catch {
        return { code: 127, out: '' };
    }
};

/** A file's text, or undefined when it can't be read. */
export const read = (path: string) => readFile(path, 'utf8').catch(() => undefined);

/** A folder's entries, or none when it can't be read. */
export const list = (path: string) => readdir(path).catch(() => [] as Array<string>);

/** How big a disk is and how much of it is free, in bytes. */
export const space = async (path: string) => {
    const info = await statfs(path);
    return { total: info.blocks * info.bsize, free: info.bavail * info.bsize };
};
