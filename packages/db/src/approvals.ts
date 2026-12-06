import { and, asc, eq } from 'drizzle-orm';
import { Context, Effect, Layer } from 'effect';
import { Database } from './database';
import { approvals, type Approval, type SecretNeed } from './schema';

export interface ApprovalRequest {
    readonly thread: string;
    readonly toolName: string;
    readonly inputHash: string;
    readonly summary: string;
    /** Asked by a run woken by outside content. */
    readonly untrusted?: boolean | undefined;
    /** The whole call, for the user to read. */
    readonly detail?: string | undefined;
    /** The secrets it needs, typed by the user as they approve it. */
    readonly needs?: ReadonlyArray<SecretNeed> | undefined;
    /** The call's input, for a call sedge makes itself once it's approved. */
    readonly input?: Record<string, unknown> | undefined;
}

/** Deferred tool calls: asked once, answered through the inbox, usable once when approved. */
export class Approvals extends Context.Service<
    Approvals,
    {
        /** Records a request, or returns the pending one for the same call. */
        readonly request: (
            request: ApprovalRequest,
        ) => Effect.Effect<{ readonly approval: Approval; readonly created: boolean }>;
        /** Spends an approval for exactly this call. True when one existed. */
        readonly consume: (thread: string, inputHash: string) => Effect.Effect<boolean>;
        /** Answers a pending request. Undefined when it was already answered or doesn't exist. */
        readonly decide: (id: string, approved: boolean) => Effect.Effect<Approval | undefined>;
        /** A request that is still waiting for its answer. */
        readonly waiting: (id: string) => Effect.Effect<Approval | undefined>;
        /** The requests waiting for an answer, oldest first, for an app to show. */
        readonly pending: Effect.Effect<ReadonlyArray<Approval>>;
        /** A request, whatever its answer. */
        readonly get: (id: string) => Effect.Effect<Approval | undefined>;
        /**
         * Spends an approved request sedge made itself, keeping what making it said. Undefined when
         * it wasn't approved and unused: someone else made it first.
         */
        readonly done: (id: string, result: string) => Effect.Effect<Approval | undefined>;
    }
>()('sedge/db/Approvals') {
    static readonly layer = Layer.effect(
        Approvals,
        Effect.gen(function* () {
            const db = yield* Database;

            const request = (input: ApprovalRequest) =>
                db
                    .transaction((tx) =>
                        Effect.gen(function* () {
                            const [pending] = yield* tx
                                .select()
                                .from(approvals)
                                .where(
                                    and(
                                        eq(approvals.thread, input.thread),
                                        eq(approvals.inputHash, input.inputHash),
                                        eq(approvals.status, 'pending'),
                                    ),
                                )
                                .limit(1);
                            if (pending) return { approval: pending, created: false };
                            const [approval] = yield* tx
                                .insert(approvals)
                                .values({ id: crypto.randomUUID().slice(0, 8), ...input })
                                .returning();
                            return { approval: approval!, created: true };
                        }),
                    )
                    .pipe(Effect.orDie);

            const consume = (thread: string, inputHash: string) =>
                db
                    .transaction((tx) =>
                        Effect.gen(function* () {
                            const [approved] = yield* tx
                                .select({ id: approvals.id })
                                .from(approvals)
                                .where(
                                    and(
                                        eq(approvals.thread, thread),
                                        eq(approvals.inputHash, inputHash),
                                        eq(approvals.status, 'approved'),
                                    ),
                                )
                                .limit(1);
                            if (!approved) return false;
                            yield* tx
                                .update(approvals)
                                .set({ status: 'used' })
                                .where(eq(approvals.id, approved.id));
                            return true;
                        }),
                    )
                    .pipe(Effect.orDie);

            const decide = (id: string, approved: boolean) =>
                db
                    .update(approvals)
                    .set({ status: approved ? 'approved' : 'denied', decidedAt: Date.now() })
                    .where(and(eq(approvals.id, id), eq(approvals.status, 'pending')))
                    .returning()
                    .pipe(
                        Effect.map((rows) => rows[0]),
                        Effect.orDie,
                    );

            const waiting = (id: string) =>
                db
                    .select()
                    .from(approvals)
                    .where(and(eq(approvals.id, id), eq(approvals.status, 'pending')))
                    .limit(1)
                    .pipe(
                        Effect.map((rows) => rows[0]),
                        Effect.orDie,
                    );

            const pending = db
                .select()
                .from(approvals)
                .where(eq(approvals.status, 'pending'))
                .orderBy(asc(approvals.createdAt))
                .limit(200)
                .pipe(Effect.orDie);

            const get = (id: string) =>
                db
                    .select()
                    .from(approvals)
                    .where(eq(approvals.id, id))
                    .limit(1)
                    .pipe(
                        Effect.map((rows) => rows[0]),
                        Effect.orDie,
                    );

            const done = (id: string, result: string) =>
                db
                    .update(approvals)
                    .set({ status: 'used', result })
                    .where(and(eq(approvals.id, id), eq(approvals.status, 'approved')))
                    .returning()
                    .pipe(
                        Effect.map((rows) => rows[0]),
                        Effect.orDie,
                    );

            return Approvals.of({ request, consume, decide, waiting, pending, get, done });
        }),
    );
}
