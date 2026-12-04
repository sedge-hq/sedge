import { isCompiled } from '@sedge-hq/core';
import { Effect } from 'effect';
import { stat } from 'node:fs/promises';

/** Which file is at a path: another one after an update, whatever is in it. */
const fileAt = (path: string) =>
    stat(path).then(
        (s) => `${s.dev}:${s.ino}:${s.size}:${s.mtimeMs}`,
        () => undefined,
    );

export interface Program {
    /** Whether another program is where this process' was when it started. */
    readonly replaced: Effect.Effect<boolean>;
}

/**
 * This process' program, as it is now. An update puts another in its place: the desktop app's, with
 * the whole app, or a package manager's. The old one goes on running, but macOS no longer lets it
 * store anything in the keychain once its file is deleted, and it's the old version. From source
 * (`compiled` false) there's none to replace: that's Bun's.
 */
export const ownProgram = (path = process.execPath, compiled = isCompiled()) =>
    Effect.map(
        Effect.promise(async () => (compiled ? fileAt(path) : undefined)),
        (mine): Program => ({
            // Gone isn't replaced: there'd be nothing to start.
            replaced: Effect.promise(async () => {
                if (mine === undefined) return false;
                const now = await fileAt(path);
                return now !== undefined && now !== mine;
            }),
        }),
    );

/**
 * Waits until the program has been replaced for two looks in a row, so that an update still being
 * written is done, and then until sedge is idle.
 */
export const untilReplaced = (
    program: Program,
    idle: Effect.Effect<void>,
    every: number = 30_000,
) =>
    Effect.gen(function* () {
        for (let seen = 0; seen < 2; seen = (yield* program.replaced) ? seen + 1 : 0)
            yield* Effect.sleep(every);
        yield* Effect.logInfo('sedge was updated: restarting into the new version once idle');
        yield* idle;
    });
