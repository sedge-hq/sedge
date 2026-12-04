import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, rename, rm, stat } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface Wanted {
    readonly url: string;
    readonly to: string;
    readonly size: number;
    readonly sha256: string;
}

/** A file still being fetched is under this name, so a half-fetched one is never used. */
export const partOf = (file: string) => `${file}.part`;

export const sizeOf = (file: string) =>
    stat(file).then(
        (found) => found.size,
        () => 0,
    );

/**
 * Fetches a file, going on where an earlier try stopped, and checks that it's the one asked for.
 * `onBytes` is told how much of it there is.
 */
export const fetchFile = async (
    wanted: Wanted,
    signal: AbortSignal,
    onBytes: (have: number) => void,
): Promise<void> => {
    if ((await sizeOf(wanted.to)) === wanted.size) return onBytes(wanted.size);
    const part = partOf(wanted.to);
    await mkdir(dirname(wanted.to), { recursive: true });
    let have = await sizeOf(part);
    const hash = createHash('sha256');
    if (have > wanted.size) {
        await rm(part);
        have = 0;
    }
    for await (const chunk of have > 0 ? createReadStream(part) : []) {
        signal.throwIfAborted();
        hash.update(chunk as Buffer);
    }
    onBytes(have);
    if (have < wanted.size) {
        const response = await fetch(wanted.url, {
            signal,
            headers: have > 0 ? { range: `bytes=${have}-` } : {},
        });
        if (!response.ok || !response.body)
            throw new Error(`The download answered ${response.status}.`);
        // Asked for the rest and given the whole: start over rather than add it to what's there.
        if (have > 0 && response.status !== 206) {
            await rm(part);
            return fetchFile(wanted, signal, onBytes);
        }
        const file = await open(part, 'a');
        try {
            for await (const chunk of response.body) {
                await file.write(chunk);
                hash.update(chunk);
                have += chunk.length;
                onBytes(have);
            }
        } finally {
            await file.close();
        }
    }
    if (have !== wanted.size || hash.digest('hex') !== wanted.sha256) {
        // What's there is wrong, and going on from it would be too.
        if (have >= wanted.size) await rm(part, { force: true });
        throw new Error(
            have < wanted.size
                ? 'The connection ended early.'
                : "What arrived isn't the file that was asked for. Try again.",
        );
    }
    await rename(part, wanted.to);
};
