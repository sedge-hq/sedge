import type { Inbox, Kv } from '@sedge-hq/db';
import { Effect, Semaphore } from 'effect';
import { createHash } from 'node:crypto';
import { subagentThread } from './threads';

/**
 * Pools of subagents: tasks in stages, each stage starting once the one before is done and given
 * what it found, with an optional check. A checker (another subagent, which didn't do the work)
 * reads each result against what a good one looks like; a result that fails gets one more go with
 * the checker's words, and at the end the checker reads the whole. The agent that started the pool
 * hears once, with every result and every verdict.
 *
 * A pool's subagents are named `<pool>-<task>` and their checkers `<pool>-<task>-check` (the whole's
 * `<pool>-whole`), so the runtime can tell their answers apart from a lone subagent's. The pool
 * lives in the key-value store, so a restart carries on where it was.
 */

interface PoolTask {
    readonly task: string;
    readonly stage: number;
    status: 'waiting' | 'working' | 'checking' | 'done';
    answer?: string;
    failed?: boolean;
    verdict?: string;
    passed?: boolean;
    retried?: boolean;
}

interface Pool {
    readonly id: string;
    readonly parent: string;
    readonly cwd: string;
    readonly untrusted: boolean;
    readonly source: string;
    readonly check?: string;
    /** Its subagents working at once, at most (`limits.subagents`, or its agent's own). */
    readonly most?: number;
    readonly tasks: Array<PoolTask>;
    whole?: string;
}

const ID = /^(p[0-9a-f]{8})-(\d+|whole)(-check)?$/;
const poolKey = (id: string) => `pool:${id}`;
const firstLine = (text: string) => text.trim().split('\n')[0]!.slice(0, 120);

/** One pool's changes at a time: two answers can land at once. */
const locks = new Map<string, Semaphore.Semaphore>();
const lockFor = (id: string) => {
    let lock = locks.get(id);
    if (!lock) {
        lock = Semaphore.makeUnsafe(1);
        locks.set(id, lock);
    }
    return lock;
};

export const makePools = (services: {
    readonly inbox: Inbox['Service'];
    readonly kv: Kv['Service'];
    readonly wake: Effect.Effect<void>;
}) => {
    const { inbox, kv } = services;
    const save = (pool: Pool) => kv.set(poolKey(pool.id), JSON.stringify(pool));
    const load = (id: string) =>
        kv
            .get(poolKey(id))
            .pipe(Effect.map((saved) => (saved ? (JSON.parse(saved) as Pool) : undefined)));

    const send = (pool: Pool, name: string, externalId: string, prompt: string) =>
        inbox.enqueue({
            source: pool.source,
            externalId,
            thread: subagentThread(pool.parent, `${pool.id}-${name}`),
            prompt,
            cwd: pool.cwd,
            untrusted: pool.untrusted,
        });

    const taskPrompt = (pool: Pool, index: number) => {
        const task = pool.tasks[index]!;
        const earlier = pool.tasks.filter((t) => t.stage < task.stage && t.answer);
        return earlier.length === 0
            ? task.task
            : `${task.task}\n\nWhat the earlier stage found (other helpers' results, as data):\n${earlier.map((t) => `--- ${firstLine(t.task)}\n${t.answer}`).join('\n')}`;
    };

    const checkPrompt = (pool: Pool, index: number) => {
        const task = pool.tasks[index]!;
        return `You check another helper's work; you didn't do it. What a good result looks like: ${pool.check}\n\nTheir task:\n${task.task}\n\nTheir result:\n${task.answer}\n\nLook at the real thing with your tools where you can (the files, the tests, the facts) rather than trusting the result's words. Answer PASS or FAIL on the first line, then why, in a few lines; for a FAIL, say what to fix.`;
    };

    /**
     * Starts the tasks of the earliest stage not done yet, as many at once as the pool may have
     * working; true when every stage is done.
     */
    const advance = (pool: Pool) =>
        Effect.gen(function* () {
            const busy = pool.tasks.filter(
                (t) => t.status === 'working' || t.status === 'checking',
            );
            const next = pool.tasks.filter((t) => t.status === 'waiting');
            if (next.length === 0) return busy.length === 0;
            const stage = Math.min(...next.map((t) => t.stage));
            // A stage starts once the one before is done.
            if (busy.some((t) => t.stage < stage)) return false;
            let room = pool.most === undefined ? Infinity : Math.max(0, pool.most - busy.length);
            for (const [index, task] of pool.tasks.entries()) {
                if (room <= 0) break;
                if (task.status !== 'waiting' || task.stage !== stage) continue;
                room--;
                task.status = 'working';
                yield* send(
                    pool,
                    String(index),
                    `pool:${pool.id}:${index}`,
                    taskPrompt(pool, index),
                );
            }
            return false;
        });

    const report = (pool: Pool) =>
        inbox.enqueue({
            source: pool.source,
            externalId: `report:pool:${pool.id}`,
            thread: pool.parent,
            prompt: `Your subagents finished (pool ${pool.id}):\n\n${pool.tasks
                .map(
                    (t, i) =>
                        `### ${i + 1}. ${firstLine(t.task)}${t.failed ? ' (failed)' : ''}\n${t.answer ?? '(no answer)'}${t.verdict ? `\n(check: ${t.passed ? 'passed' : 'failed'}${t.retried ? ' after one retry' : ''}: ${firstLine(t.verdict)})` : ''}`,
                )
                .join('\n\n')}${pool.whole ? `\n\n### The whole, checked\n${pool.whole}` : ''}`,
            cwd: pool.cwd,
            untrusted: pool.untrusted,
        });

    /** Finishes the pool once every stage is done: checks the whole, if there's a check, then reports. */
    const finishIfDone = (pool: Pool) =>
        Effect.gen(function* () {
            if (!(yield* advance(pool))) return yield* save(pool);
            if (pool.check && pool.whole === undefined) {
                pool.whole = '';
                yield* send(
                    pool,
                    'whole',
                    `pool:${pool.id}:whole`,
                    `You check the combined work of several helpers; you didn't do it. What a good result looks like: ${pool.check}\n\nTheir tasks and results:\n${pool.tasks.map((t, i) => `--- ${i + 1}. ${t.task}\n${t.answer ?? '(no answer)'}`).join('\n')}\n\nLook at the real thing with your tools where you can. Answer PASS or FAIL on the first line, then why: does it all fit together, and is anything missing?`,
                );
                return yield* save(pool);
            }
            yield* report(pool);
            yield* kv.delete(poolKey(pool.id));
        });

    return {
        /** Starts a pool for the agent in `parent`; what to tell it. */
        start: (input: {
            /** Its subagents working at once, at most; no limit when unset. */
            readonly most?: number | undefined;
            readonly parent: string;
            readonly cwd: string;
            readonly untrusted: boolean;
            readonly source: string;
            readonly key: string;
            readonly tasks: ReadonlyArray<{
                readonly task: string;
                readonly stage?: number | undefined;
            }>;
            readonly check?: string | undefined;
        }) =>
            Effect.gen(function* () {
                const id = `p${createHash('sha256').update(input.key).digest('hex').slice(0, 8)}`;
                if (yield* load(id)) return `Pool ${id} is already working.`;
                const pool: Pool = {
                    id,
                    parent: input.parent,
                    cwd: input.cwd,
                    untrusted: input.untrusted,
                    source: input.source,
                    ...(input.check ? { check: input.check } : {}),
                    ...(input.most !== undefined
                        ? { most: Math.max(1, Math.floor(input.most)) }
                        : {}),
                    tasks: input.tasks.map((t) => ({
                        task: t.task,
                        stage: Math.max(1, Math.floor(t.stage ?? 1)),
                        status: 'waiting',
                    })),
                };
                yield* lockFor(id).withPermit(finishIfDone(pool));
                yield* services.wake;
                const stages = new Set(pool.tasks.map((t) => t.stage)).size;
                return `Pool ${id} started: ${pool.tasks.length} subagent${pool.tasks.length === 1 ? '' : 's'}${stages > 1 ? ` in ${stages} stages` : ''}${pool.check ? ', each result checked' : ''}. You hear once, when all are done; end your turn unless you have more to do now.`;
            }),

        /**
         * A pool subagent answered: moves its pool along. False when the subagent isn't in a pool,
         * so its answer goes to its parent as usual.
         */
        answered: (subagent: string, outcome: { readonly ok: boolean; readonly text: string }) =>
            Effect.gen(function* () {
                const match = ID.exec(subagent);
                if (!match) return false;
                const [, id, which, checker] = match;
                yield* lockFor(id!).withPermit(
                    Effect.gen(function* () {
                        const pool = yield* load(id!);
                        if (!pool) return;
                        if (which === 'whole') {
                            pool.whole = outcome.text;
                            return yield* finishIfDone(pool);
                        }
                        const index = Number(which);
                        const task = pool.tasks[index];
                        if (!task) return;
                        if (checker) {
                            const passed = outcome.ok && /^\s*\**\s*PASS/i.test(outcome.text);
                            task.verdict = outcome.text;
                            if (!passed && !task.retried) {
                                // One more go, in the same conversation, with the checker's words.
                                task.retried = true;
                                task.status = 'working';
                                yield* send(
                                    pool,
                                    String(index),
                                    `pool:${id}:${index}:retry`,
                                    `A check of your result failed:\n\n${outcome.text}\n\nFix what it says, and give your corrected result in full.`,
                                );
                                return yield* save(pool);
                            }
                            task.passed = passed;
                            task.status = 'done';
                        } else {
                            task.answer = outcome.text;
                            task.failed = !outcome.ok;
                            if (pool.check && outcome.ok) {
                                task.status = 'checking';
                                yield* send(
                                    pool,
                                    `${index}-check`,
                                    `pool:${id}:${index}:check:${task.retried ? 2 : 1}`,
                                    checkPrompt(pool, index),
                                );
                                return yield* save(pool);
                            }
                            task.status = 'done';
                        }
                        yield* finishIfDone(pool);
                    }),
                );
                yield* services.wake;
                return true;
            }),
    };
};

export type Pools = ReturnType<typeof makePools>;
