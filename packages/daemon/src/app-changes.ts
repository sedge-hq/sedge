import { randomUUID } from 'node:crypto';
import type { ChangedBy } from '@sedge-hq/db';
import { Context, Deferred, Effect, Layer, PubSub, Queue, Ref, Stream } from 'effect';

/**
 * What the parts that write into apps (the dispatcher, the workflow engine, the bridge) and the
 * parts that show them (`WatchApp`) share, kept below the agent so the dispatcher can use it:
 * which app changed, and which apps are open somewhere right now (their MCP sources are polled only
 * then).
 */
export class AppChanges extends Context.Service<
    AppChanges,
    {
        readonly changed: (app: string) => Effect.Effect<void>;
        /** Every change, by app name, from now on. */
        readonly changes: Stream.Stream<string>;
        /** Counts as watching `app` while the stream it wraps is open. */
        readonly watching: <A, E, R>(
            app: string,
            stream: Stream.Stream<A, E, R>,
        ) => Stream.Stream<A, E, R>;
        /** The apps open somewhere now. */
        readonly open: Effect.Effect<ReadonlySet<string>>;
        /**
         * A record sedge wrote (the dispatcher delivers them), handed to the apps service to raise
         * its change event like one made on the page: what starts workflows doesn't depend on who.
         */
        readonly written: (record: WrittenRecord) => Effect.Effect<void>;
        /** The records sedge wrote, in order, for the apps service alone. */
        readonly writes: Queue.Dequeue<WrittenRecord>;
    }
>()('sedge/daemon/AppChanges') {
    static readonly layer = Layer.effect(
        AppChanges,
        Effect.gen(function* () {
            const hub = yield* PubSub.unbounded<string>();
            const writes = yield* Queue.unbounded<WrittenRecord>();
            const counts = yield* Ref.make(new Map<string, number>());
            const bump = (app: string, by: number) =>
                Ref.update(counts, (now) => {
                    const next = new Map(now);
                    const count = (next.get(app) ?? 0) + by;
                    if (count > 0) next.set(app, count);
                    else next.delete(app);
                    return next;
                });
            return AppChanges.of({
                changed: (app) => PubSub.publish(hub, app).pipe(Effect.asVoid),
                changes: Stream.unwrap(
                    PubSub.subscribe(hub).pipe(Effect.map(Stream.fromSubscription)),
                ),
                watching: (app, stream) =>
                    Stream.unwrap(
                        Effect.acquireRelease(bump(app, 1), () => bump(app, -1)).pipe(
                            Effect.as(stream),
                        ),
                    ),
                open: Ref.get(counts).pipe(Effect.map((now) => new Set(now.keys()))),
                written: (record) => Queue.offer(writes, record).pipe(Effect.asVoid),
                writes,
            });
        }),
    );
}

/** A record sedge wrote into an app, and what it was before (none when it's new). */
export interface WrittenRecord {
    readonly app: string;
    readonly row: { readonly id: string; readonly data: Readonly<Record<string, unknown>> };
    readonly before?: Readonly<Record<string, unknown>> | undefined;
    readonly by: ChangedBy;
}

/** What sedge asks of an app's page: ui-sdk's agent bridge (`snapshot`, `query`, `act`). */
export interface PageRequest {
    readonly id: string;
    readonly app: string;
    readonly op: 'snapshot' | 'query' | 'act' | 'check';
    readonly input: unknown;
}

/**
 * Sedge reading and using an app the user has open: the request goes to the desktop app (which
 * watches with `WatchPages`), its page answers through ui-sdk's agent bridge, and the answer comes
 * back with `AnswerPage`. Nothing open, or no answer in time, fails with why.
 */
export class PageBridge extends Context.Service<
    PageBridge,
    {
        readonly ask: (
            app: string,
            op: PageRequest['op'],
            input: unknown,
        ) => Effect.Effect<unknown, Error>;
        readonly requests: Stream.Stream<PageRequest>;
        readonly answer: (
            id: string,
            result: {
                readonly value?: unknown;
                readonly error?: string;
                /** This viewer doesn't have the app open; another may. */
                readonly missing?: boolean;
            },
        ) => Effect.Effect<boolean>;
    }
>()('sedge/daemon/PageBridge') {
    static readonly layer = Layer.effect(
        PageBridge,
        Effect.gen(function* () {
            const hub = yield* PubSub.unbounded<PageRequest>();
            const viewers = yield* Ref.make(0);
            // Each request goes to every viewer (a window, a reloaded app); the one with the page open
            // answers, the others say it isn't there. It fails only when none has it.
            const pending = new Map<
                string,
                { done: Deferred.Deferred<unknown, Error>; viewers: number; missing: number }
            >();
            return PageBridge.of({
                ask: (app, op, input) =>
                    Effect.gen(function* () {
                        const count = yield* Ref.get(viewers);
                        if (count === 0)
                            return yield* Effect.fail(
                                new Error(
                                    `The desktop app isn't open, so ${app}'s page isn't either. Its records and sources are still there (app_records).`,
                                ),
                            );
                        const id = randomUUID();
                        const done = yield* Deferred.make<unknown, Error>();
                        pending.set(id, { done, viewers: count, missing: 0 });
                        yield* PubSub.publish(hub, { id, app, op, input });
                        return yield* Deferred.await(done).pipe(
                            Effect.timeoutOrElse({
                                duration: '60 seconds',
                                orElse: () =>
                                    Effect.fail(
                                        new Error(
                                            `${app} didn't answer: open it in the desktop app (Apps in the sidebar) and try again.`,
                                        ),
                                    ),
                            }),
                            Effect.ensuring(Effect.sync(() => pending.delete(id))),
                        );
                    }),
                requests: Stream.unwrap(
                    Effect.gen(function* () {
                        const subscription = yield* PubSub.subscribe(hub);
                        yield* Effect.acquireRelease(
                            Ref.update(viewers, (n) => n + 1),
                            () => Ref.update(viewers, (n) => n - 1),
                        );
                        return Stream.fromSubscription(subscription);
                    }),
                ),
                answer: (id, result) =>
                    Effect.gen(function* () {
                        const waiting = pending.get(id);
                        if (!waiting) return false;
                        if (result.missing && ++waiting.missing < waiting.viewers) return true;
                        yield* result.error === undefined
                            ? Deferred.succeed(waiting.done, result.value)
                            : Deferred.fail(waiting.done, new Error(result.error));
                        return true;
                    }),
            });
        }),
    );
}
