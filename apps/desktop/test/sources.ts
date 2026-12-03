// The app's own source files, for the tests that look through all of them.
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

const here = join(import.meta.dirname, '..');

/** Reading them takes seconds on a busy Windows machine, so a test that does has this long. */
export const READING = 60_000;

const read = async () => {
    const files = [
        'App.tsx',
        ...(await readdir(join(here, 'src'), { recursive: true }))
            .filter((f) => /\.tsx?$/.test(f))
            .map((f) => join('src', f)),
    ];
    return Promise.all(
        files.map(async (file) => ({ file, text: await Bun.file(join(here, file)).text() })),
    );
};
let all: ReturnType<typeof read> | undefined;

/** Each file's path in apps/desktop and its text, read once for a test file. */
export const sources = () => (all ??= read());
