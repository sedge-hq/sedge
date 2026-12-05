import { and, asc, desc, eq, inArray, isNull, lte, or } from 'drizzle-orm';
import { Context, Effect, Layer } from 'effect';
import { Database } from './database';
import {
    workflowRuns,
    workflowSteps,
    type WorkflowEvent,
    type WorkflowRun,
    type WorkflowStep,
    type WorkflowWait,
} from './schema';

/** What changes when a run moves on: any of these. */
export interface RunChange {
    readonly status?: WorkflowRun['status'];
    readonly frontier?: ReadonlyArray<string>;
    readonly outputs?: Readonly<Record<string, string>>;
    readonly waitUntil?: number | null;
    readonly waitingFor?: WorkflowWait | null;
    readonly error?: string | null;
    readonly finishedAt?: number | null;
}

/** The runs of workflows and what each step did (see the schema). */
export class WorkflowRuns extends Context.Service<
    WorkflowRuns,
    {
        readonly start: (run: {
            readonly workflow: string;
            readonly event: WorkflowEvent;
            readonly frontier: ReadonlyArray<string>;
            readonly untrusted: boolean;
        }) => Effect.Effect<WorkflowRun>;
        readonly get: (id: string) => Effect.Effect<WorkflowRun | undefined>;
        /** Runs that can go on now: running ones, and waiting ones whose time has come. */
        readonly due: (now: number) => Effect.Effect<ReadonlyArray<WorkflowRun>>;
        /** Runs waiting for an agent or for the user: the engine checks on them. */
        readonly waiting: Effect.Effect<ReadonlyArray<WorkflowRun>>;
        readonly update: (id: string, change: RunChange) => Effect.Effect<void>;
        readonly step: (step: {
            readonly runId: string;
            readonly node: string;
            readonly outcome: string;
            readonly output?: string | undefined;
        }) => Effect.Effect<void>;
        /** A workflow's latest runs, newest first, each with its steps in order. */
        readonly recent: (
            workflow: string,
            limit: number,
        ) => Effect.Effect<
            ReadonlyArray<WorkflowRun & { readonly steps: ReadonlyArray<WorkflowStep> }>
        >;
        /** Stops a workflow's unfinished runs (it was removed or turned off). */
        readonly stopAll: (workflow: string, why: string) => Effect.Effect<number>;
    }
>()('sedge/db/WorkflowRuns') {
    static readonly layer = Layer.effect(
        WorkflowRuns,
        Effect.gen(function* () {
            const db = yield* Database;
            const unfinished = inArray(workflowRuns.status, ['running', 'waiting']);

            const start: WorkflowRuns['Service']['start'] = (run) =>
                db
                    .insert(workflowRuns)
                    .values({ id: crypto.randomUUID().slice(0, 12), outputs: {}, ...run })
                    .returning()
                    .pipe(
                        Effect.map((rows) => rows[0]!),
                        Effect.orDie,
                    );

            const get = (id: string) =>
                db
                    .select()
                    .from(workflowRuns)
                    .where(eq(workflowRuns.id, id))
                    .pipe(
                        Effect.map((rows) => rows[0]),
                        Effect.orDie,
                    );

            const due = (now: number) =>
                db
                    .select()
                    .from(workflowRuns)
                    .where(
                        or(
                            eq(workflowRuns.status, 'running'),
                            and(
                                eq(workflowRuns.status, 'waiting'),
                                isNull(workflowRuns.waitingFor),
                                lte(workflowRuns.waitUntil, now),
                            ),
                        ),
                    )
                    .orderBy(asc(workflowRuns.createdAt))
                    .pipe(Effect.orDie);

            const waiting = db
                .select()
                .from(workflowRuns)
                .where(eq(workflowRuns.status, 'waiting'))
                .orderBy(asc(workflowRuns.createdAt))
                .pipe(Effect.orDie);

            const update = (id: string, change: RunChange) =>
                db
                    .update(workflowRuns)
                    .set(change)
                    .where(eq(workflowRuns.id, id))
                    .pipe(Effect.asVoid, Effect.orDie);

            const step: WorkflowRuns['Service']['step'] = (s) =>
                db
                    .insert(workflowSteps)
                    .values({
                        id: crypto.randomUUID().slice(0, 12),
                        runId: s.runId,
                        node: s.node,
                        outcome: s.outcome,
                        output: s.output ?? null,
                    })
                    .pipe(Effect.asVoid, Effect.orDie);

            const recent = (workflow: string, limit: number) =>
                Effect.gen(function* () {
                    const runs = yield* db
                        .select()
                        .from(workflowRuns)
                        .where(eq(workflowRuns.workflow, workflow))
                        .orderBy(desc(workflowRuns.createdAt))
                        .limit(limit)
                        .pipe(Effect.orDie);
                    if (runs.length === 0) return [];
                    const steps = yield* db
                        .select()
                        .from(workflowSteps)
                        .where(
                            inArray(
                                workflowSteps.runId,
                                runs.map((r) => r.id),
                            ),
                        )
                        .orderBy(asc(workflowSteps.createdAt))
                        .pipe(Effect.orDie);
                    return runs.map((run) => ({
                        ...run,
                        steps: steps.filter((s) => s.runId === run.id),
                    }));
                });

            const stopAll = (workflow: string, why: string) =>
                db
                    .update(workflowRuns)
                    .set({
                        status: 'stopped',
                        error: why,
                        finishedAt: Date.now(),
                        waitingFor: null,
                    })
                    .where(and(eq(workflowRuns.workflow, workflow), unfinished))
                    .returning({ id: workflowRuns.id })
                    .pipe(
                        Effect.map((rows) => rows.length),
                        Effect.orDie,
                    );

            return WorkflowRuns.of({ start, get, due, waiting, update, step, recent, stopAll });
        }),
    );
}
