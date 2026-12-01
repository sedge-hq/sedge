import { Approvals, Inbox } from '@sedge-hq/db';
import { Context, Effect, Layer, PubSub, Ref, Stream } from 'effect';
import { WorkerWake } from './runtime';

/**
 * Apps watching for held tool calls. While one is (a `WatchApprovals` stream is open), a risky
 * call is held for its answer even when no channel is connected: the app is where the user sees
 * and answers it. Every request held or answered is announced, so the app's list stays current.
 */
export class ApprovalWatch extends Context.Service<
    ApprovalWatch,
    {
        /** Whether an app is watching right now. */
        readonly watching: Effect.Effect<boolean>;
        /** Says that the pending requests changed: one was held, or answered. */
        readonly changed: Effect.Effect<void>;
        /** Once at the start and once per change, for as long as it's open; it counts as watching. */
        readonly watch: Stream.Stream<void>;
    }
>()('sedge/daemon/ApprovalWatch') {
    static readonly layer = Layer.effect(
        ApprovalWatch,
        Effect.gen(function* () {
            const open = yield* Ref.make(0);
            const changes = yield* PubSub.sliding<void>(1);
            return ApprovalWatch.of({
                watching: Ref.get(open).pipe(Effect.map((count) => count > 0)),
                changed: PubSub.publish(changes, undefined).pipe(Effect.asVoid),
                // Subscribed before the first list goes out, so a change in between isn't missed.
                watch: Stream.unwrap(
                    Effect.gen(function* () {
                        const subscription = yield* PubSub.subscribe(changes);
                        yield* Effect.acquireRelease(
                            Ref.update(open, (count) => count + 1),
                            () => Ref.update(open, (count) => count - 1),
                        );
                        return Stream.concat(
                            Stream.make(undefined),
                            Stream.fromSubscription(subscription),
                        );
                    }),
                ),
            });
        }),
    );
}

/**
 * Answers a pending approval and wakes the conversation that asked, the same way whether the
 * answer came from a channel's buttons or an app: approved, the agent makes exactly that call
 * again (and it goes through once); denied, it finds another way. Undefined when the request
 * was already answered or doesn't exist. Answering doesn't clean what the asking run read: the run
 * it wakes keeps the stricter rules when that one had them.
 */
export const answerApproval = Effect.fn('answerApproval')(function* (
    id: string,
    approved: boolean,
    /** Where the conversation's runs work: one folder, or its agent's, by thread. */
    workspace: string | ((thread: string) => string | Promise<string>),
) {
    const decided = yield* (yield* Approvals).decide(id, approved);
    if (!decided) return undefined;
    yield* (yield* ApprovalWatch).changed;
    const created = yield* (yield* Inbox).enqueue({
        source: 'approval',
        externalId: `${decided.id}:${decided.status}`,
        thread: decided.thread,
        cwd:
            typeof workspace === 'string'
                ? workspace
                : yield* Effect.promise(async () => workspace(decided.thread)),
        prompt: approved
            ? `The user approved request #${decided.id} (${decided.summary}). Make exactly that call again now.`
            : `The user denied request #${decided.id} (${decided.summary}). Do not make that call; find another way or tell them what you need.`,
        untrusted: decided.untrusted,
    });
    if (created) yield* (yield* WorkerWake).wake;
    return decided;
});
