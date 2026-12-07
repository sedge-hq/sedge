import { Effect, Fiber, Stream } from 'effect';
import { describe, expect, it } from 'vitest';
import { PageBridge } from './app-changes';

/**
 * Two viewers of sedge's page requests (two windows, or the app and its copy from before a reload):
 * only `has` has the app open. Each answers every request the way the desktop app does.
 */
const viewers = (has: string | null) =>
    Effect.gen(function* () {
        const pages = yield* PageBridge;
        const view = (open: string | null, delay: number) =>
            pages.requests.pipe(
                Stream.runForEach((request) =>
                    Effect.gen(function* () {
                        yield* Effect.sleep(delay);
                        yield* pages.answer(
                            request.id,
                            request.app === open
                                ? { value: { title: open, controls: 3 } }
                                : { error: `${request.app} isn't open`, missing: true },
                        );
                    }),
                ),
                Effect.forkChild,
            );
        // The one without the page answers first.
        const fibers = [yield* view(null, 0), yield* view(has, 20)];
        yield* Effect.sleep(10);
        return { pages, fibers };
    });

const run = <A, E>(effect: Effect.Effect<A, E, PageBridge>) =>
    Effect.runPromise(effect.pipe(Effect.scoped, Effect.provide(PageBridge.layer)));

describe("sedge asking an app's open page", () => {
    it('gets the page from the viewer that has it, though another answered first', async () => {
        const answer = await run(
            Effect.gen(function* () {
                const { pages, fibers } = yield* viewers('dev-board');
                const value = yield* pages.ask('dev-board', 'snapshot', null);
                for (const fiber of fibers) yield* Fiber.interrupt(fiber);
                return value;
            }),
        );
        expect(answer).toEqual({ title: 'dev-board', controls: 3 });
    });

    it("says it isn't open, at once, when no viewer has it", async () => {
        const started = Date.now();
        const error = await run(
            Effect.gen(function* () {
                const { pages, fibers } = yield* viewers(null);
                const result = yield* pages.ask('dev-board', 'snapshot', null).pipe(Effect.flip);
                for (const fiber of fibers) yield* Fiber.interrupt(fiber);
                return result;
            }),
        );
        expect(error.message).toContain("isn't open");
        expect(Date.now() - started).toBeLessThan(5_000);
    });
});
