import { Agent, type Item, type Spent, type Triage } from '@sedge-hq/agent';
import { splitModel, updateConfig } from '@sedge-hq/core';
import { Inbox, Kv, Outbox, Timers, type InboxItem } from '@sedge-hq/db';
import { type AgentEvent, type AgentRunError, Completion } from '@sedge-hq/protocol';
import {
    Context,
    Cron,
    Fiber,
    type Duration,
    Effect,
    Layer,
    Option,
    PubSub,
    Queue,
    Ref,
    Result,
    Schedule,
} from 'effect';
import { ApprovedCalls } from './approved-calls';
import { Connections } from './connections';
import { Telemetry, type ToolTiming } from './telemetry';
import { DREAM_PROMPT } from './memory';
import { Settings } from './settings';
import { supervise } from './supervise';
import { dayOf, fromYou, Limits } from './limits';
import { join } from 'node:path';
import { BACKGROUND, check, type Job, prune, report } from './background';
import { goalKey, judgeGoal, readGoal } from './goals';
import { LiveConfig, modelFor } from './live-config';
import { Notices, shorten } from './notices';
import { makePools } from './pools';
import { loadImages } from './received';
import { agentOf, subagentOf } from './threads';
import { agentEntry, limitsFor, toolRefusal } from './agent-settings';

/** `/model`, alone or with a name: a channel's command for sedge, not a message for the agent. */
const MODEL_COMMAND = /^\/model(?:@\w+)?(?:\s+|$)/i;

/** The conversation dreaming happens in, apart from the user's. */
export const DREAM_THREAD = 'dream';
const DREAM_CRON = '30 3 * * *';

/** One message on the daemon's internal bus, for the inbox events it concerns. */
export type BusMessage =
    | {
          readonly _tag: 'Event';
          readonly itemIds: ReadonlyArray<string>;
          readonly event: AgentEvent;
      }
    | { readonly _tag: 'Failed'; readonly itemIds: ReadonlyArray<string>; readonly message: string }
    | {
          readonly _tag: 'Completed';
          readonly itemIds: ReadonlyArray<string>;
          readonly completion: Completion;
      };

/** Wakes the inbox worker after an enqueue, instead of leaving it to its next poll. */
export class WorkerWake extends Context.Service<
    WorkerWake,
    {
        readonly wake: Effect.Effect<void>;
        /** Waits for a wake-up, or `timeout` at most. */
        readonly wait: (timeout: Duration.Input) => Effect.Effect<void>;
    }
>()('sedge/daemon/WorkerWake') {
    static readonly layer = Layer.effect(
        WorkerWake,
        Effect.gen(function* () {
            const wakeups = yield* Queue.sliding<void>(1);
            return WorkerWake.of({
                wake: Queue.offer(wakeups, undefined).pipe(Effect.asVoid),
                wait: (timeout) =>
                    Queue.take(wakeups).pipe(Effect.timeoutOption(timeout), Effect.asVoid),
            });
        }),
    );
}

const time = (ms: number) =>
    new Date(ms).toLocaleString([], {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
    });

/**
 * What the agent reads for an event. A terminal task stays as typed; anything else is labelled
 * with where and when it came from, so the agent can tell a timer from a chat message. The time
 * lives here rather than in the system prompt, which would otherwise change every run.
 */
export const formatItem = (item: InboxItem): string =>
    item.source === 'cli'
        ? item.prompt
        : `[${item.source} · ${time(item.createdAt)}${item.label ? ` · labelled ${item.label}` : ''}] ${item.prompt}`;

/**
 * An inbox item as the agent gets it: its text, and the images it carries. An image deleted since
 * it came is named in the text instead, so the agent can say so.
 */
export const runItem = async (item: InboxItem): Promise<Item> => {
    const { loaded, missing } = await loadImages(item.images);
    const text = formatItem(item);
    return {
        id: item.id,
        text: missing.length
            ? `${text}\n\n(It came with ${missing.length === 1 ? 'an image' : `${missing.length} images`} that ${missing.length === 1 ? "isn't" : "aren't"} there any more: ${missing.join(', ')}.)`
            : text,
        ...(loaded.length ? { images: loaded } : {}),
    };
};

/**
 * The always-on loop. One worker drains the inbox, starting a run for every thread with pending
 * events at once and never two for one thread, so runs never compete for a session; the scheduler turns due timers into inbox events. Both are supervised:
 * a failure that keeps happening backs off instead of spinning.
 */
export class Runtime extends Context.Service<
    Runtime,
    {
        readonly bus: PubSub.PubSub<BusMessage>;
        /** The threads with a run in progress. */
        readonly running: Effect.Effect<ReadonlyArray<string>>;
    }
>()('sedge/daemon/Runtime') {
    static readonly layer = Layer.effect(
        Runtime,
        Effect.gen(function* () {
            const inbox = yield* Inbox;
            const timers = yield* Timers;
            const agent = yield* Agent;
            // Approved setup calls, made before the agent wakes to hear of them (absent in some tests).
            const approvedCalls = yield* Effect.serviceOption(ApprovedCalls);
            const worker = yield* WorkerWake;
            const connections = yield* Connections;
            const telemetry = yield* Telemetry;
            const limits = yield* Limits;
            const kv = yield* Kv;
            const pools = makePools({ inbox, kv, wake: worker.wake });
            const live = yield* LiveConfig;
            const outbox = yield* Outbox;
            const notices = yield* Notices;
            const services = yield* Effect.context<never>();
            const bus = yield* PubSub.unbounded<BusMessage>();
            const running = yield* Ref.make<ReadonlySet<string>>(new Set());
            const scope = yield* Effect.scope;
            const publish = (message: BusMessage) => PubSub.publish(bus, message);

            // Dreaming: once a night the agent reads back over its recent conversations and tidies
            // its memory. `"dreaming": false` in the config turns it off.
            const { paths, config } = yield* Settings;
            const dreams = (yield* timers.list(DREAM_THREAD)).filter((t) => t.name === 'dream');
            if (config.dreaming === false) {
                for (const dream of dreams) yield* timers.cancel(dream.id);
            } else if (dreams.length === 0) {
                const cron = Cron.parse(DREAM_CRON);
                if (Result.isSuccess(cron)) {
                    yield* timers.create({
                        kind: 'schedule',
                        thread: DREAM_THREAD,
                        name: 'dream',
                        cron: DREAM_CRON,
                        prompt: DREAM_PROMPT,
                        cwd: paths.memory,
                        nextRunAt: Cron.next(cron.success, new Date()).getTime(),
                    });
                }
            }

            const recovered = yield* inbox.recoverInterrupted;
            if (recovered > 0) {
                yield* Effect.logWarning(`Requeued ${recovered} interrupted event(s)`);
            }
            // Timers for each start: once per start, so a crash and restart is a start too.
            const startedAt = Date.now();
            for (const timer of yield* timers.list()) {
                if (timer.kind !== 'startup') continue;
                yield* inbox.enqueue({
                    source: 'timer',
                    externalId: `${timer.id}@start:${startedAt}`,
                    thread: timer.thread,
                    prompt: `${timer.name ? `${timer.name}: ` : ''}${timer.prompt}\n\n(sedge just started.)`,
                    cwd: timer.cwd,
                    untrusted: timer.untrusted,
                });
                yield* timers.markFired(timer, startedAt, timer.nextRunAt);
            }

            /** One run: a thread's batch, from start to the outcome everyone waiting hears. */
            const process = (batch: ReadonlyArray<InboxItem>) =>
                Effect.gen(function* () {
                    const first = batch[0]!;
                    const last = batch[batch.length - 1]!;
                    const sub = subagentOf(first.thread);
                    const itemIds = batch.map((item) => item.id);
                    // The agent the run belongs to, and its own settings as config.json says now.
                    const current = yield* live.current;
                    const owner = agentOf(first.thread);
                    const own = agentEntry(current, owner);
                    const triageModel = own?.triageModel ?? current.triageModel;
                    // Any event from outside (a signal's, or one a run woken by one passed on) makes
                    // the run untrusted: its risky tools follow permissions.signals.
                    const untrusted = batch.some((item) => item.untrusted);
                    for (const itemId of itemIds) {
                        yield* publish({
                            _tag: 'Event',
                            itemIds,
                            event: { _tag: 'Started', itemId },
                        });
                    }

                    // Events only from signals with triage on: one cheap model call decides
                    // whether they need the agent. When it can't tell, or fails, the agent wakes.
                    // Events only from signals with triage on: one cheap model call decides
                    // whether they need the agent, and labels those whose signal has labels. When it
                    // can't tell, or fails, the agent wakes.
                    let skipped: string | undefined;
                    let labelled: ReadonlyArray<InboxItem> = batch;
                    if (yield* connections.triaged(batch.map((item) => item.source))) {
                        const shapes = batch.map((item) => connections.labelsOf(item.source));
                        const verdict = yield* agent
                            .triage(
                                batch.map((item, i) => ({
                                    text: item.prompt,
                                    ...(shapes[i] ? { labels: shapes[i].labels } : {}),
                                })),
                                triageModel,
                            )
                            .pipe(
                                Effect.tap((verdict) =>
                                    verdict.spent
                                        ? limits.spend(verdict.spent, owner)
                                        : Effect.void,
                                ),
                                Effect.map((verdict): Triage | undefined => verdict),
                                Effect.catch((error: AgentRunError) =>
                                    Effect.logWarning(
                                        `Triage failed, so the agent wakes: ${error.message}`,
                                    ).pipe(Effect.as(undefined)),
                                ),
                            );
                        if (verdict) {
                            const picked = verdict.labels ?? [];
                            for (const [i, item] of batch.entries()) {
                                const label = picked[i];
                                if (label) yield* inbox.setLabel(item.id, label);
                            }
                            labelled = batch.map((item, i) =>
                                picked[i] ? { ...item, label: picked[i] } : item,
                            );
                            // With wakeOn, a signal's event wakes the agent only when it's labelled one
                            // of them (or wasn't labelled at all); other events go by the model's call.
                            const ruled = batch.map((_, i) => {
                                const wakeOn = shapes[i]?.wakeOn;
                                if (!wakeOn) return undefined;
                                const label = picked[i];
                                return label === undefined || wakeOn.includes(label);
                            });
                            const byRule = ruled.some((r) => r !== undefined);
                            const wake = byRule
                                ? ruled.some((r) => r === true) ||
                                  (ruled.some((r) => r === undefined) && verdict.wake)
                                : verdict.wake;
                            if (!wake) {
                                const labels = picked.filter(Boolean).join(', ');
                                skipped = `Skipped by triage${verdict.model ? ` (${verdict.model})` : ''}: ${
                                    byRule && labels
                                        ? `labelled ${labels}, not one that wakes it`
                                        : verdict.reason
                                }`;
                            }
                        }
                    }

                    // Each tool call's timing, and what the run used, for its record.
                    const startedAt = Date.now();
                    let used: Spent | undefined;
                    const open = new Map<string, number>();
                    const tools: Array<ToolTiming> = [];
                    const timeTools = (event: AgentEvent) => {
                        if (event._tag === 'ToolStart') open.set(event.toolCallId, Date.now());
                        if (event._tag === 'ToolEnd') {
                            const start = open.get(event.toolCallId) ?? Date.now();
                            open.delete(event.toolCallId);
                            tools.push({
                                name: event.name,
                                ms: Date.now() - start,
                                error: event.isError,
                            });
                        }
                    };
                    const outcome =
                        skipped !== undefined
                            ? { ok: true as const, text: skipped }
                            : yield* Effect.gen(function* () {
                                  // "typing…" on the user's channel while the run lasts.
                                  const typing = yield* Effect.forkChild(
                                      connections
                                          .working(first.thread)
                                          .pipe(Effect.repeat(Schedule.spaced('4 seconds'))),
                                  );
                                  const handled = Option.isSome(approvedCalls)
                                      ? yield* Effect.forEach(labelled, approvedCalls.value.handle)
                                      : labelled;
                                  const items = yield* Effect.promise(() =>
                                      Promise.all(handled.map(runItem)),
                                  );
                                  return yield* agent
                                      .run(
                                          {
                                              thread: first.thread,
                                              sources: [
                                                  ...new Set(batch.map((item) => item.source)),
                                              ],
                                              cwd: last.cwd,
                                              subagent: sub !== undefined,
                                              untrusted,
                                              model: modelFor(
                                                  current,
                                                  owner,
                                                  batch.map((item) => item.source),
                                              ),
                                              ...(own?.thinking
                                                  ? { thinkingLevel: own.thinking }
                                                  : {}),
                                              ...(own?.tools || own?.mcp
                                                  ? {
                                                        hideTool: (name: string) =>
                                                            toolRefusal(current, owner, name) !==
                                                            undefined,
                                                    }
                                                  : {}),
                                              onSpent: (spent) => {
                                                  used = spent;
                                                  Effect.runForkWith(services)(
                                                      limits.spend(spent, owner),
                                                  );
                                              },
                                              items,
                                          },
                                          (event) => {
                                              timeTools(event);
                                              return publish({ _tag: 'Event', itemIds, event });
                                          },
                                      )
                                      .pipe(
                                          Effect.ensuring(Fiber.interrupt(typing)),
                                          Effect.map((text) => ({ ok: true as const, text })),
                                          Effect.catch((error: AgentRunError) =>
                                              Effect.succeed({
                                                  ok: false as const,
                                                  text: error.message,
                                              }),
                                          ),
                                      );
                              });

                    // A subagent's answer goes to the agent that started it, before the run counts as
                    // done: a crash in between runs it again, and the inbox drops the second report.
                    // A pool's subagent moves its pool along instead; the pool reports once.
                    const pooled = sub ? yield* pools.answered(sub.id, outcome) : false;
                    if (sub && !pooled) {
                        yield* inbox.enqueue({
                            source: `subagent:${sub.id}`,
                            externalId: `report:${last.id}`,
                            thread: sub.parent,
                            prompt: !outcome.ok
                                ? `Subagent ${sub.id} failed: ${outcome.text}`
                                : outcome.text.trim()
                                  ? `Subagent ${sub.id} answered:\n\n${outcome.text}`
                                  : `Subagent ${sub.id} finished without an answer: it ended without writing one. Start it again with a task that says what to send back, or do it yourself.`,
                            cwd: last.cwd,
                            untrusted,
                        });
                    }
                    yield* inbox.finish(
                        itemIds,
                        outcome.ok ? { result: outcome.text } : { error: outcome.text },
                    );
                    // A goal: a judge reads the round's answer, and the next round starts unless
                    // it's met, blocked, or out of rounds.
                    if (!sub && outcome.ok && skipped === undefined) {
                        const goal = yield* readGoal(kv, first.thread);
                        if (goal) {
                            const used = goal.used + 1;
                            const judged = yield* judgeGoal(
                                agent,
                                goal.goal,
                                outcome.text,
                                triageModel,
                            );
                            if (judged.spent) yield* limits.spend(judged.spent, owner);
                            if (judged.verdict !== 'continue')
                                yield* notices.emit({
                                    kind: 'goal',
                                    agent: agentOf(first.thread),
                                    thread: first.thread,
                                    title: judged.verdict === 'met' ? 'Goal met' : 'Goal blocked',
                                    body: shorten(`${goal.goal}: ${judged.reason}`),
                                    text: outcome.text,
                                    verdict: judged.verdict,
                                });
                            const next =
                                judged.verdict !== 'continue'
                                    ? undefined
                                    : used >= goal.rounds
                                      ? `You've had all ${goal.rounds} rounds for the goal "${goal.goal}" without reaching it. Stop here, and tell the user where it stands and what's left.`
                                      : `Keep working toward your goal (round ${used + 1} of ${goal.rounds}): ${goal.goal}\n\nThe judge's read of your last round: ${judged.reason}`;
                            if (next === undefined || used >= goal.rounds)
                                yield* kv.delete(goalKey(first.thread));
                            else
                                yield* kv.set(
                                    goalKey(first.thread),
                                    JSON.stringify({ ...goal, used }),
                                );
                            if (next !== undefined)
                                yield* inbox.enqueue({
                                    source: 'goal',
                                    externalId: `goal:${first.thread}:${goal.at}:${used}`,
                                    thread: first.thread,
                                    prompt: next,
                                    cwd: last.cwd,
                                    untrusted,
                                });
                        }
                    }
                    if (skipped === undefined)
                        yield* telemetry.recordRun({
                            id: first.id,
                            thread: first.thread,
                            sources: [...new Set(batch.map((item) => item.source))],
                            events: batch.length,
                            startedAt,
                            finishedAt: Date.now(),
                            ok: outcome.ok,
                            ...(outcome.ok ? {} : { error: outcome.text }),
                            tools,
                            ...(used
                                ? {
                                      tokens: used.tokens,
                                      cost: used.cost,
                                      ...(used.cacheRead ? { cacheRead: used.cacheRead } : {}),
                                      ...(used.cacheWrite ? { cacheWrite: used.cacheWrite } : {}),
                                  }
                                : {}),
                        });
                    if (outcome.ok) {
                        for (const itemId of itemIds) {
                            yield* publish({
                                _tag: 'Event',
                                itemIds: [itemId],
                                event: { _tag: 'Finished', itemId, text: outcome.text },
                            });
                        }
                    } else {
                        yield* publish({ _tag: 'Failed', itemIds, message: outcome.text });
                        yield* Effect.logError(`Run for ${first.thread} failed: ${outcome.text}`);
                    }
                    // Work handed over from a terminal, and timers, are news when they end;
                    // a conversation elsewhere (a channel) or dreaming is not.
                    for (const item of batch) {
                        if (
                            (item.source === 'cli' ||
                                item.source === 'timer' ||
                                // It goes on after you approved something: that's its end.
                                (item.source === 'approval' && item.thread.startsWith('cli:'))) &&
                            item.thread !== DREAM_THREAD &&
                            !sub
                        )
                            yield* notices.emit({
                                kind: 'finished',
                                agent: agentOf(item.thread),
                                thread: item.thread,
                                title: `${item.source === 'timer' ? 'Timer' : 'Background task'} ${outcome.ok ? 'finished' : 'failed'}`,
                                body: shorten(
                                    `${shorten(item.prompt, 80)}\n${shorten(outcome.text, 160)}`,
                                ),
                                text: outcome.text,
                                itemId: item.id,
                                source: item.source,
                                prompt: item.prompt,
                                ok: outcome.ok,
                            });
                    }
                    for (const item of batch) {
                        yield* publish({
                            _tag: 'Completed',
                            itemIds: [item.id],
                            completion: new Completion({
                                itemId: item.id,
                                source: item.source,
                                prompt: item.prompt,
                                ok: outcome.ok,
                                text: outcome.text,
                            }),
                        });
                    }
                });

            // Start a run for each thread with pending events, all at once but never two for one
            // thread; then sleep until a run ends, an event arrives, or the next poll.
            /**
             * `/model` on a channel: the model its messages run on. Alone, it shows the current one
             * and buttons for the models you're logged in to; with a name (`/model opus`), it picks
             * the one that matches, or offers the few that do. The buttons come back as
             * `/model <provider/model>`.
             */
            const modelCommand = (item: InboxItem) =>
                Effect.gen(function* () {
                    // `/model opus`, `/model opus medium` or `/model opus:medium`.
                    const words = item.prompt.replace(MODEL_COMMAND, '').trim().split(/\s+/);
                    const last = splitModel(`model:${words.at(-1) ?? ''}`).thinking;
                    const asked = (last ? words.slice(0, -1) : words).join(' ');
                    const { id: wanted, thinking: suffix } = splitModel(asked);
                    const thinking = last ?? suffix;
                    const config = yield* live.current;
                    const current =
                        config.connections?.[item.source]?.model ??
                        config.agents?.[agentOf(item.thread)]?.model ??
                        config.model;
                    const models = yield* agent.models.pipe(
                        Effect.catch(() =>
                            Effect.succeed([] as ReadonlyArray<{ id: string; name: string }>),
                        ),
                    );
                    const say = (
                        text: string,
                        choices?: ReadonlyArray<{ id: string; name: string }>,
                    ) =>
                        Effect.gen(function* () {
                            yield* outbox.enqueue({
                                thread: item.thread,
                                text,
                                ...(choices?.length
                                    ? {
                                          extra: {
                                              quiet: true,
                                              choices: choices.map((m) => ({
                                                  label: m.name,
                                                  value: `model:${m.id}`,
                                              })),
                                          },
                                      }
                                    : { extra: { quiet: true } }),
                            });
                            yield* inbox.finish([item.id], { result: text });
                        });
                    const named = wanted.toLowerCase();
                    const matches = named
                        ? models.filter(
                              (m) =>
                                  m.id.toLowerCase() === named ||
                                  m.id.toLowerCase().includes(named) ||
                                  m.name.toLowerCase().includes(named),
                          )
                        : [];
                    const exact = models.find((m) => m.id.toLowerCase() === named);
                    const pick = exact ?? (matches.length === 1 ? matches[0] : undefined);
                    // Only a level: keep the model and change how hard it thinks.
                    const keep =
                        !named && thinking && current
                            ? models.find((m) => m.id === splitModel(current).id)
                            : undefined;
                    const chosen = pick ?? keep;
                    if (chosen) {
                        const setting = thinking ? `${chosen.id}:${thinking}` : chosen.id;
                        let gone = false;
                        yield* Effect.promise(() =>
                            updateConfig(paths, (saved) => {
                                const entry = saved.connections?.[item.source];
                                if (!entry) return ((gone = true), saved);
                                return {
                                    ...saved,
                                    connections: {
                                        ...saved.connections,
                                        [item.source]: { ...entry, model: setting },
                                    },
                                };
                            }),
                        );
                        if (gone) return yield* say(`${item.source} isn't in the config any more.`);
                        return yield* say(
                            `Messages on ${item.source} now run on ${chosen.name} (${setting}), from the next one.`,
                        );
                    }
                    if (named && matches.length === 0) {
                        return yield* say(
                            `No model you're logged in to matches "${wanted}". Send /model to see them.`,
                        );
                    }
                    const offered = (named ? matches : models).slice(0, 12);
                    return yield* say(
                        `Messages on ${item.source} run on ${current ?? "pi's default model"}. ${
                            offered.length
                                ? 'Pick one, or send /model <name>:'
                                : 'No models are logged in.'
                        }${models.length > offered.length && !named ? ` (${models.length} in all; /model <name> narrows them.)` : ''}`,
                        offered,
                    );
                });

            const drain = Effect.gen(function* () {
                // Limits, as of this pass: events from you always go; automated ones wait while
                // today's budget is used up, or their agent has had its runs for the hour.
                const now = Date.now();
                const current = yield* live.current;
                const budget = yield* limits.overBudget;
                // Agents with a budget of their own that's used up: only their work waits.
                const spentAgents = new Map<string, string>();
                for (const name of Object.keys(current.agents ?? {})) {
                    const why = yield* limits.agentOverBudget(name);
                    if (why) spentAgents.set(name, why);
                }
                const channels = new Set(
                    (yield* connections.list)
                        .filter((connection) => connection.type === 'channel')
                        .map((connection) => connection.name),
                );
                const runsThisHour = new Map<string, number>();
                const count = (thread: string) => {
                    const agent = agentOf(thread);
                    runsThisHour.set(agent, (runsThisHour.get(agent) ?? 0) + 1);
                };
                const perHour = (agent: string) => limitsFor(current, agent);
                const anyPerHour =
                    current.limits?.runsPerHour !== undefined ||
                    Object.values(current.agents ?? {}).some(
                        (entry) => entry.limits?.runsPerHour !== undefined,
                    );
                if (anyPerHour) {
                    for (const run of yield* telemetry.runs({ limit: 1000 })) {
                        if (run.startedAt >= now - 3_600_000) count(run.thread);
                    }
                    for (const thread of yield* Ref.get(running)) count(thread);
                }
                const held = new Map<string, string>();
                const eligible = (item: { source: string; thread: string }) => {
                    if (fromYou(item.source, channels)) return true;
                    if (budget) {
                        held.set(
                            `budget:${dayOf(now)}`,
                            `Sedge has paused automated work: ${budget}. Events from signals, timers and agents wait until tomorrow, or until you raise \`limits\` in config.json. Your messages still get answers.`,
                        );
                        return false;
                    }
                    const agent = agentOf(item.thread);
                    const spent = spentAgents.get(agent);
                    if (spent) {
                        held.set(
                            `budget:agent:${agent}:${dayOf(now)}`,
                            `"${agent}" has paused its automated work: ${spent} (\`agents.${agent}.limits\`). Its events from signals, timers and agents wait until tomorrow, or until you raise its limits in config.json. The other agents carry on, and your messages still get answers.`,
                        );
                        return false;
                    }
                    const { runsPerHour, runsPerHourSetting } = perHour(agent);
                    if (
                        runsPerHour !== undefined &&
                        (runsThisHour.get(agent) ?? 0) >= runsPerHour
                    ) {
                        held.set(
                            `runs:${agent}:${dayOf(now)}:${new Date(now).getHours()}`,
                            `"${agent}" has had its ${runsPerHour} runs for this hour (\`${runsPerHourSetting}\`). Its events wait, and go on as the hour's runs age out. Your messages still get answers.`,
                        );
                        return false;
                    }
                    return true;
                };
                while (true) {
                    const claimed = yield* inbox.claimBatch(
                        [...(yield* Ref.get(running))],
                        eligible,
                    );
                    if (claimed.length === 0) break;
                    // `/model` from a channel is sedge's to answer, not the agent's.
                    const commands = claimed.filter(
                        (item) =>
                            channels.has(item.source) &&
                            !item.untrusted &&
                            MODEL_COMMAND.test(item.prompt),
                    );
                    for (const item of commands) yield* modelCommand(item);
                    const batch = claimed.filter((item) => !commands.includes(item));
                    const thread = batch[0]?.thread;
                    if (thread === undefined) continue;
                    count(thread);
                    yield* Ref.update(running, (set) => new Set(set).add(thread));
                    yield* process(batch).pipe(
                        Effect.catchCause((cause) =>
                            Effect.logError(`Run for ${thread} crashed`, cause),
                        ),
                        Effect.ensuring(
                            Ref.update(running, (set) => {
                                const next = new Set(set);
                                next.delete(thread);
                                return next;
                            }).pipe(Effect.andThen(worker.wake)),
                        ),
                        Effect.forkIn(scope),
                    );
                }
                for (const [key, text] of held) yield* limits.notify(key, text);
                yield* worker.wait('5 seconds');
            });

            // Background commands, the ones started before a restart too: each that ended (or ran
            // past its timeout) wakes its conversation once, then its record goes.
            const backgroundRoot = join(paths.home, 'background');
            yield* Effect.promise(async () => {
                const ids = new Set(
                    (await Effect.runPromise(kv.entries(BACKGROUND))).map((e) =>
                        e.key.slice(BACKGROUND.length),
                    ),
                );
                await prune(backgroundRoot, ids);
            });
            const watchBackground = Effect.gen(function* () {
                for (const { key, value } of yield* kv.entries(BACKGROUND)) {
                    const job = JSON.parse(value) as Job;
                    const ended = yield* Effect.promise(() => check(job));
                    if (!ended) continue;
                    yield* inbox.enqueue({
                        source: 'background',
                        externalId: `background:${job.id}`,
                        thread: job.thread,
                        prompt: report(job, ended),
                        cwd: job.cwd,
                        untrusted: job.untrusted,
                    });
                    yield* kv.delete(key);
                    yield* worker.wake;
                }
                yield* Effect.sleep('3 seconds');
            });

            const tick = Effect.gen(function* () {
                const now = Date.now();
                for (const timer of yield* timers.due(now)) {
                    let next: number | undefined;
                    if (timer.kind === 'schedule') {
                        const cron = Cron.parse(timer.cron ?? '');
                        if (Result.isFailure(cron)) {
                            yield* Effect.logError(
                                `Timer ${timer.id} has an invalid cron: ${timer.cron}`,
                            );
                            yield* timers.cancel(timer.id);
                            continue;
                        }
                        next = Cron.next(cron.success, new Date(now)).getTime();
                        // A schedule with an end is done once its next run would fall after it.
                        if (timer.until != null && next > timer.until) next = undefined;
                    }
                    // The firing's due time makes the event id: a crash before markFired fires
                    // the timer again, and the inbox drops the duplicate.
                    yield* inbox.enqueue({
                        source: 'timer',
                        externalId: `${timer.id}@${timer.nextRunAt}`,
                        thread: timer.thread,
                        prompt: `${timer.name ? `${timer.name}: ` : ''}${timer.prompt}${
                            // Due while sedge was off (or asleep): it fires once, and says so.
                            now - timer.nextRunAt > 120_000
                                ? `\n\n(This was due ${new Date(timer.nextRunAt).toLocaleString()}; sedge wasn't running then, so it fires late${timer.kind === 'schedule' ? ', once for the runs it missed' : ''}.)`
                                : ''
                        }`,
                        cwd: timer.cwd,
                        untrusted: timer.untrusted,
                    });
                    yield* timers.markFired(timer, now, next);
                }
                yield* worker.wake;
                yield* Effect.sleep('15 seconds');
            });

            yield* Effect.forkScoped(supervise('Inbox worker', drain));
            yield* Effect.forkScoped(supervise('Scheduler', tick));
            yield* Effect.forkScoped(supervise('Background commands', watchBackground));

            return Runtime.of({
                bus,
                running: Ref.get(running).pipe(Effect.map((set) => [...set])),
            });
        }),
    );
}
