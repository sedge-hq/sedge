/** How a background command ended. */
export interface Ended {
    readonly code: number;
    /** The end of what it printed, stdout and stderr together. */
    readonly tail: string;
    readonly timedOut: boolean;
    readonly ms: number;
}

/**
 * Runs `argv` in the background, keeping only the end of its output (that's where a build or a
 * test run says how it went), and stops it after `timeout` ms. Throws only when it can't start.
 */
export const runInBackground = (
    argv: ReadonlyArray<string>,
    cwd: string,
    timeout: number,
    keep = 8000,
): Promise<Ended> => {
    const startedAt = Date.now();
    const proc = Bun.spawn([...argv], { cwd, stdout: 'pipe', stderr: 'pipe', stdin: 'ignore' });
    let tail = '';
    const read = async (stream: ReadableStream<Uint8Array>) => {
        const decoder = new TextDecoder();
        for await (const chunk of stream)
            tail = (tail + decoder.decode(chunk, { stream: true })).slice(-keep);
    };
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        proc.kill();
    }, timeout);
    return Promise.all([proc.exited, read(proc.stdout), read(proc.stderr)]).then(([code]) => {
        clearTimeout(timer);
        return { code, tail: tail.trim(), timedOut, ms: Date.now() - startedAt };
    });
};
