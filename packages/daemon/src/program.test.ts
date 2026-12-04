import { Effect } from 'effect';
import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { ownProgram, untilReplaced } from './program';

const run = Effect.runPromise;

/** What an update leaves a running sedge with: the old version, and on macOS no keychain. */
describe('a program that was replaced', () => {
    let path: string;
    const install = async () => {
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, 'the program');
    };
    /** As the desktop app's updater does it: the app moved aside, the new one put there. */
    const update = async () => {
        const app = dirname(path);
        await rename(app, `${app}-old`);
        await install();
        await rm(`${app}-old`, { recursive: true });
    };
    beforeEach(async () => {
        path = join(await mkdtemp(join(tmpdir(), 'sedge-program-')), 'App', 'sedge');
        await install();
    });

    it('is noticed, even when the new one is the same size', async () => {
        const program = await run(ownProgram(path, true));
        expect(await run(program.replaced)).toBe(false);
        await update();
        expect(await run(program.replaced)).toBe(true);
        // The one that starts from there isn't.
        expect(await run((await run(ownProgram(path, true))).replaced)).toBe(false);
    });

    it('is not one that is only gone: nothing could be started', async () => {
        const program = await run(ownProgram(path, true));
        await rm(path);
        expect(await run(program.replaced)).toBe(false);
    });

    it('is never Bun, which runs sedge from source', async () => {
        const program = await run(ownProgram(path, false));
        await update();
        expect(await run(program.replaced)).toBe(false);
    });

    it('restarts sedge only once what it is doing is done', async () => {
        let finish: () => void = () => undefined;
        const work = new Promise<void>((resolve) => (finish = resolve));
        let restarted = false;
        const program = await run(ownProgram(path, true));
        const restart = run(
            untilReplaced(
                program,
                Effect.promise(() => work),
                5,
            ),
        ).then(() => (restarted = true));
        await Bun.sleep(60);
        await update();
        await Bun.sleep(100);
        expect(restarted).toBe(false);
        finish();
        await restart;
        expect(restarted).toBe(true);
    });
});
