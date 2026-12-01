import type { Spent } from '@sedge-hq/agent';
import type { SedgeConfig } from '@sedge-hq/core';
import { Kv, Outbox } from '@sedge-hq/db';
import { Context, Effect, Layer, Semaphore } from 'effect';
import { Notices, shorten } from './notices';
import { agentEntry } from './agent-settings';
import { configReader } from './live-config';
import { Settings } from './settings';
import { MAIN, threadOf } from './threads';

export type LimitSettings = NonNullable<SedgeConfig['limits']>;

/** The local day, as the key today's usage is kept under. */
export const dayOf = (ms: number) => {
    const date = new Date(ms);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

/** Sources that come from you: your channels' messages, your approvals, the terminal. */
export const fromYou = (source: string, channels: ReadonlySet<string>) =>
    source === 'cli' || source === 'approval' || channels.has(source);

/** Why a day's usage is past its caps, or `undefined` while there's room. */
const pastCaps = (
    caps: { readonly dailyTokens?: number | undefined; readonly dailyCost?: number | undefined },
    so: Spent,
) => {
    if (caps.dailyTokens !== undefined && so.tokens >= caps.dailyTokens) {
        return `today's ${caps.dailyTokens.toLocaleString()} tokens are used up (${so.tokens.toLocaleString()} so far)`;
    }
    if (caps.dailyCost !== undefined && so.cost >= caps.dailyCost) {
        return `today's budget of $${caps.dailyCost.toFixed(2)} is used up ($${so.cost.toFixed(2)} so far)`;
    }
    return undefined;
};

/**
 * What the agents may use: runs per hour, tokens and money per day, subagents at once. Each limit
 * is off until set in `limits` in config.json (or an agent's own, in `agents.<name>.limits`), which
 * is read again when the file changes, so a new limit applies without a restart. Today's usage is
 * kept in the store, in all and by agent, so a restart doesn't reset it.
 */
export class Limits extends Context.Service<
    Limits,
    {
        readonly current: Effect.Effect<LimitSettings>;
        /** Adds what a run or a triage call used to today's total, and to `agent`'s when given. */
        readonly spend: (spent: Spent, agent?: string) => Effect.Effect<void>;
        readonly today: Effect.Effect<Spent>;
        /** What one agent (with its subagents) used today. */
        readonly todayFor: (agent: string) => Effect.Effect<Spent>;
        /** Why today's budget stops automated work, or `undefined` while there's room. */
        readonly overBudget: Effect.Effect<string | undefined>;
        /**
         * Why an agent's own budget (`agents.<name>.limits`) stops its automated work, or
         * `undefined` while it has room, or has no budget of its own.
         */
        readonly agentOverBudget: (agent: string) => Effect.Effect<string | undefined>;
        /**
         * Tells the user, once for each `key`. The budget running out (`budget:…`) is also a
         * problem notice, so its message isn't a notice of its own.
         */
        readonly notify: (key: string, text: string) => Effect.Effect<void>;
    }
>()('sedge/daemon/Limits') {
    static readonly layer = Layer.effect(
        Limits,
        Effect.gen(function* () {
            const { paths, config } = yield* Settings;
            const kv = yield* Kv;
            const outbox = yield* Outbox;
            const notices = yield* Notices;
            const lock = yield* Semaphore.make(1);

            // No file: the limits the daemon started with stand; one that doesn't read keeps the last.
            const read = Effect.promise(configReader(paths, config));
            const current = read.pipe(Effect.map((loaded): LimitSettings => loaded.limits ?? {}));

            const usageKey = (agent?: string) =>
                `usage:${dayOf(Date.now())}${agent === undefined ? '' : `:agent:${agent}`}`;
            const usage = (agent?: string) =>
                kv
                    .get(usageKey(agent))
                    .pipe(
                        Effect.map((saved): Spent =>
                            saved ? (JSON.parse(saved) as Spent) : { tokens: 0, cost: 0 },
                        ),
                    );
            const today = usage();
            const add = (spent: Spent, agent?: string) =>
                Effect.gen(function* () {
                    const so = yield* usage(agent);
                    yield* kv.set(
                        usageKey(agent),
                        JSON.stringify({
                            tokens: so.tokens + spent.tokens,
                            cost: so.cost + spent.cost,
                        }),
                    );
                });
            const spend = (spent: Spent, agent?: string) =>
                lock.withPermits(1)(
                    Effect.gen(function* () {
                        if (spent.tokens === 0 && spent.cost === 0) return;
                        yield* add(spent);
                        if (agent !== undefined) yield* add(spent, agent);
                    }),
                );

            const overBudget = Effect.gen(function* () {
                const limits = yield* current;
                if (limits.dailyTokens === undefined && limits.dailyCost === undefined)
                    return undefined;
                return pastCaps(limits, yield* today);
            });

            const agentOverBudget = (agent: string) =>
                Effect.gen(function* () {
                    const own = agentEntry(yield* read, agent)?.limits;
                    if (own?.dailyTokens === undefined && own?.dailyCost === undefined)
                        return undefined;
                    return pastCaps(own, yield* usage(agent));
                });

            const notify = (key: string, text: string) =>
                Effect.gen(function* () {
                    const seen = `notice:${key}`;
                    if (yield* kv.get(seen)) return;
                    yield* kv.set(seen, String(Date.now()));
                    const budget = key.startsWith('budget:');
                    yield* outbox.enqueue({
                        thread: MAIN,
                        text,
                        ...(budget ? { extra: { quiet: true } } : {}),
                    });
                    // An agent's own budget (`budget:agent:<name>:<day>`) is that agent's problem.
                    const owner = /^budget:agent:([^:]+):/.exec(key)?.[1];
                    if (budget)
                        yield* notices.problem(key, {
                            agent: owner ?? MAIN,
                            thread: owner ? threadOf(owner) : MAIN,
                            title: owner ? `${owner} paused` : 'Automated work paused',
                            body: shorten(text),
                            text,
                        });
                });

            return Limits.of({
                current,
                spend,
                today,
                todayFor: usage,
                overBudget,
                agentOverBudget,
                notify,
            });
        }),
    );
}
