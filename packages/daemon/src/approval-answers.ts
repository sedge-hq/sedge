import { type Approval, Approvals, Inbox, type SecretNeed } from '@sedge-hq/db';
import { Context, Data, Effect, Layer, PubSub, Ref, Stream } from 'effect';
import { WorkerWake } from './runtime';

/** How long secrets given with an approval wait for the call they're for. */
const SECRETS_KEPT = 60 * 60_000;

/** An approval that can't go through yet: the call needs secrets nobody has typed. */
export class SecretsNeeded extends Data.TaggedError('SecretsNeeded')<{
    readonly approval: Approval;
    readonly missing: ReadonlyArray<SecretNeed>;
}> {
    override get message() {
        return `Request #${this.approval.id} needs ${this.missing.map((need) => need.name).join(' and ')}, which you type yourself: in the desktop app (Activity › Approvals), or with \`/sedge approve ${this.approval.id}\` in the terminal. It still waits for your answer.`;
    }
}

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
        /**
         * Keeps the secrets given with an answer for the one call they were given for, in memory
         * only: the agent never sees them, and a restart forgets them.
         */
        readonly keepSecrets: (
            call: { readonly thread: string; readonly inputHash: string },
            secrets: Readonly<Record<string, string>>,
        ) => Effect.Effect<void>;
        /** Hands them over, once. */
        readonly takeSecrets: (call: {
            readonly thread: string;
            readonly inputHash: string;
        }) => Effect.Effect<Readonly<Record<string, string>>>;
    }
>()('sedge/daemon/ApprovalWatch') {
    static readonly layer = Layer.effect(
        ApprovalWatch,
        Effect.gen(function* () {
            const open = yield* Ref.make(0);
            const changes = yield* PubSub.sliding<void>(1);
            const given = new Map<
                string,
                { readonly secrets: Readonly<Record<string, string>>; readonly at: number }
            >();
            const callKey = (call: { readonly thread: string; readonly inputHash: string }) =>
                `${call.thread}\n${call.inputHash}`;
            return ApprovalWatch.of({
                watching: Ref.get(open).pipe(Effect.map((count) => count > 0)),
                changed: PubSub.publish(changes, undefined).pipe(Effect.asVoid),
                keepSecrets: (call, secrets) =>
                    Effect.sync(() => {
                        // A call that was approved and never made doesn't keep them for good.
                        for (const [key, { at }] of given)
                            if (Date.now() - at > SECRETS_KEPT) given.delete(key);
                        given.set(callKey(call), { secrets, at: Date.now() });
                    }),
                takeSecrets: (call) =>
                    Effect.sync(() => {
                        const found = given.get(callKey(call));
                        given.delete(callKey(call));
                        return found?.secrets ?? {};
                    }),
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
 * answer came from a channel's buttons or an app: approved, sedge makes a setup call itself
 * (approved-calls.ts) and the agent makes any other again (it goes through once); denied, it finds
 * another way. Undefined when the request
 * was already answered or doesn't exist. Answering doesn't clean what the asking run read: the run
 * it wakes keeps the stricter rules when that one had them.
 */
export const answerApproval = Effect.fn('answerApproval')(function* (
    id: string,
    approved: boolean,
    /** Where the conversation's runs work: one folder, or its agent's, by thread. */
    workspace: string | ((thread: string) => string | Promise<string>),
    secrets: Readonly<Record<string, string>> = {},
) {
    const waiting = yield* (yield* Approvals).waiting(id);
    if (approved && waiting?.needs?.length) {
        const has = (need: SecretNeed) => Boolean(secrets[need.name]?.trim());
        const missing = waiting.needs.filter((need) => !need.optional && !has(need));
        if (missing.length > 0) return yield* new SecretsNeeded({ approval: waiting, missing });
        yield* (yield* ApprovalWatch).keepSecrets(
            waiting,
            Object.fromEntries(
                waiting.needs.filter(has).map((need) => [need.name, secrets[need.name]!.trim()]),
            ),
        );
    }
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
        // A setup call sedge makes itself before the agent hears this (approved-calls.ts), which
        // then words it as what came of it; any other, the agent makes again.
        prompt: approved
            ? `The user approved request #${decided.id} (${decided.summary}). Make exactly that call again now.`
            : `The user denied request #${decided.id} (${decided.summary}). Do not make that call; find another way or tell them what you need.`,
        untrusted: decided.untrusted,
    });
    if (created) yield* (yield* WorkerWake).wake;
    return decided;
});
