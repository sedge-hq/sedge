import { Agent, type RunInput, type Triage } from '@sedge-hq/agent';
import { AgentRunError } from '@sedge-hq/protocol';
import { sedgePaths } from '@sedge-hq/core';
import { Inbox, type InboxItem, Kv, Outbox, StoresLive } from '@sedge-hq/db';
import { Effect, Layer, ManagedRuntime, Stream } from 'effect';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Agents } from './agents';
import { Connections } from './connections';
import { Limits } from './limits';
import { LiveConfig } from './live-config';
import { Notices } from './notices';
import { type Popup, SystemNotifier } from './system-notify';
import { ApprovedCalls } from './approved-calls';
import { Runtime, WorkerWake } from './runtime';
import { Settings } from './settings';
import { openTelemetry, Telemetry } from './telemetry';
import { BACKGROUND, type Job, launch } from './background';
import { goalKey } from './goals';
import { makePools } from './pools';
import { keepPosted } from './received';
import { subagentThread } from './threads';

/** The runtime over real stores, with `answer` and `triage` standing in for the model. */
const setup = async (
    answer: (input: RunInput) => Promise<string>,
    triage?: {
        sources: ReadonlySet<string>;
        decide: (
            events: ReadonlyArray<string>,
            labels: ReadonlyArray<ReadonlyArray<string> | undefined>,
            /** The model asked to triage, as `provider/model`. */
            model?: string,
        ) => Promise<Triage>;
        /** Each source's labels and wakeOn, as a signal's config would set them. */
        labels?: Record<string, { labels: ReadonlyArray<string>; wakeOn?: ReadonlyArray<string> }>;
    },
) => {
    const paths = sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-runtime-')));
    /** Writes config.json, as the user would; the runtime reads its limits from there. */
    // Each write a second after the one before, even on a coarse clock: config.json is read again
    // when its modification time changes, and two stamps drawn at random could meet.
    let stamp = Date.now() + 2000;
    const configure = async (config: object) => {
        await writeFile(paths.config, JSON.stringify(config));
        stamp += 1000;
        await utimes(paths.config, new Date(stamp), new Date(stamp));
    };
    const deps = Layer.mergeAll(
        StoresLive(':memory:'),
        WorkerWake.layer,
        // An approved setup call, made: what the agent then hears instead of the answer itself.
        Layer.succeed(ApprovedCalls)(
            ApprovedCalls.of({
                handle: (item) =>
                    Effect.succeed(
                        item.source === 'approval'
                            ? { ...item, prompt: `sedge made it: ${item.prompt}` }
                            : item,
                    ),
            }),
        ),
        Settings.layer(paths, { dreaming: false }),
        await openTelemetry(paths),
        Layer.succeed(Agent)(
            Agent.of({
                run: (input) => Effect.promise(() => answer(input)),
                triage: (events, model) =>
                    Effect.tryPromise({
                        try: () =>
                            triage!.decide(
                                events.map((e) => (typeof e === 'string' ? e : e.text)),
                                events.map((e) => (typeof e === 'string' ? undefined : e.labels)),
                                model,
                            ),
                        catch: (cause) => new AgentRunError({ message: String(cause) }),
                    }),
                decide: (input) =>
                    Effect.succeed({
                        answer: input.answers[0] ?? 'unsure',
                        reason: 'test',
                        model: 'test/decide',
                    }),
                mcp: {
                    servers: Effect.succeed([]),
                    tools: () => Effect.succeed([]),
                    call: () => Effect.fail(new AgentRunError({ message: 'no MCP here' })),
                    read: () => Effect.fail(new AgentRunError({ message: 'no MCP here' })),
                    reload: Effect.succeed([]),
                },
                models: Effect.succeed([
                    { id: 'anthropic/claude-opus-5-5', name: 'Claude Opus 5.5' },
                    { id: 'anthropic/claude-haiku-5-5', name: 'Claude Haiku 5.5' },
                    { id: 'openai/gpt-6-luna', name: 'GPT-6 Luna' },
                ]),
                extensionPlan: () => Effect.succeed({ plan: null }),
                title: (text: string) => Effect.succeed({ title: text.slice(0, 20) }),
                sample: () =>
                    Effect.succeed({ text: 'a sample', details: {}, model: 'test/sample' }),
                judge: () => Effect.succeed({ verdict: 'ask' as const, reason: 'no judge here' }),
                decisionModels: Effect.succeed([]),
                chatDefault: Effect.succeed({ model: null, thinking: null }),
                setChatDefault: () => Effect.succeed({ model: null, thinking: null }),
                providers: Effect.succeed([]),
                signIn: () => Effect.die('no sign-ins here'),
                answerSignIn: () => Effect.succeed(false),
                signOut: () => Effect.void,
                abort: Effect.void,
            }),
        ),
        Layer.succeed(Connections)(
            Connections.of({
                working: () => Effect.void,
                list: Effect.succeed([{ name: 'telegram', type: 'channel' }]),
                labelsOf: (source: string) => triage?.labels?.[source],
                triaged: (sources: ReadonlyArray<string>) =>
                    Effect.succeed(
                        triage !== undefined && sources.every((s) => triage.sources.has(s)),
                    ),
            } as never),
        ),
    );
    // OS notifications are only recorded, never shown.
    const popups: Array<Popup> = [];
    const notifier = Layer.succeed(SystemNotifier)(
        SystemNotifier.of({
            available: true,
            show: (popup) => Effect.sync(() => void popups.push(popup)),
        }),
    );
    const runtime = ManagedRuntime.make(
        Runtime.layer.pipe(
            Layer.provideMerge(Limits.layer),
            Layer.provideMerge(Notices.layer.pipe(Layer.provide(notifier))),
            Layer.provideMerge(LiveConfig.layer),
            Layer.provideMerge(deps),
        ),
    );
    const enqueue = (thread: string, prompt: string, source = 'telegram', untrusted = false) =>
        runtime.runPromise(
            Effect.gen(function* () {
                yield* Runtime;
                yield* (yield* Inbox).enqueue({
                    source,
                    thread,
                    prompt,
                    cwd: paths.workspace,
                    untrusted,
                });
                yield* (yield* WorkerWake).wake;
            }),
        );
    /** Waits until every event is done, and returns them oldest first. */
    const settled = async (count: number): Promise<ReadonlyArray<InboxItem>> => {
        const deadline = Date.now() + 10_000;
        while (Date.now() < deadline) {
            const items = await runtime.runPromise(
                Effect.gen(function* () {
                    return yield* (yield* Inbox).list({ limit: 100 });
                }),
            );
            if (items.length >= count && items.every((item) => item.status === 'done'))
                return [...items].reverse();
            await new Promise((done) => setTimeout(done, 20));
        }
        throw new Error('The events never settled.');
    };
    const pending = () =>
        runtime.runPromise(
            Effect.gen(function* () {
                return (yield* (yield* Inbox).list({ limit: 100 })).filter(
                    (item) => item.status === 'pending',
                );
            }),
        );
    const told = () =>
        runtime.runPromise(
            Effect.gen(function* () {
                return (yield* (yield* Outbox).list({ limit: 100 })).map((m) => m.text);
            }),
        );
    /** Every notice so far, as a stream that opens now replays them. */
    const noticed = () =>
        runtime.runPromise(
            Effect.gen(function* () {
                return yield* (yield* Notices)
                    .watch('other', 0)
                    .pipe(Stream.interruptWhen(Effect.sleep('50 millis')), Stream.runCollect);
            }),
        );
    return {
        runtime,
        enqueue,
        noticed,
        popups,
        settled,
        configure,
        pending,
        told,
        configPath: paths.config,
        workspace: paths.workspace,
    };
};

describe('the inbox worker', () => {
    it('makes an approved setup call before the agent hears of it, and tells it so', async () => {
        const heard: string[] = [];
        const { enqueue, settled } = await setup(async (input) => {
            heard.push(input.items.map((item) => item.text).join(' | '));
            return 'ok';
        });
        await enqueue('main', 'The user approved request #a1.', 'approval');
        await settled(1);
        expect(heard).toHaveLength(1);
        expect(heard[0]).toContain('sedge made it: The user approved request #a1.');
    });

    it('runs every conversation with work at the same time, however many there are', async () => {
        const threads = Array.from({ length: 8 }, (_, i) => `agent:a${i}`);
        let started = 0;
        let everyone: () => void = () => {};
        const all = new Promise<void>((resolve) => (everyone = resolve));
        // Each run waits for all the others to start: with a cap below 8, this never finishes.
        const { runtime, enqueue, settled } = await setup(async (input) => {
            if (++started === threads.length) everyone();
            await Promise.race([
                all,
                new Promise((_, reject) =>
                    setTimeout(() => reject(new Error('not all at once')), 5_000),
                ),
            ]);
            return `done ${input.thread}`;
        });
        for (const thread of threads) await enqueue(thread, 'go');
        const items = await settled(threads.length);
        await runtime.dispose();
        expect(new Set(items.map((item) => item.result))).toEqual(
            new Set(threads.map((thread) => `done ${thread}`)),
        );
    }, 20_000);

    it('shows the agent the images a message from an app carries, after a restart too', async () => {
        const png =
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
        const runs: Array<RunInput> = [];
        const { runtime, settled, workspace } = await setup(async (input) => {
            runs.push(input);
            return 'a green pixel';
        });
        const {
            images: [kept, gone],
        } = await keepPosted(workspace, [
            { type: 'image/png', data: png, name: 'leaf.png' },
            { type: 'image/png', data: png, name: 'gone.png' },
        ]);
        await rm(gone!.path);
        await runtime.runPromise(
            Effect.gen(function* () {
                yield* Runtime;
                yield* (yield* Inbox).enqueue({
                    source: 'app',
                    thread: 'main',
                    prompt: 'what is this?',
                    cwd: workspace,
                    images: [kept!, gone!],
                });
                yield* (yield* WorkerWake).wake;
            }),
        );
        await settled(1);
        const [item] = runs[0]!.items;
        expect(item!.images).toEqual([{ data: png, mimeType: 'image/png' }]);
        expect(item!.text).toContain('what is this?');
        expect(item!.text).toContain(`isn't there any more: ${gone!.path}`);
        await runtime.dispose();
    });

    it('gives a subagent’s answer to the agent that started it', async () => {
        const seen: Array<RunInput> = [];
        const { runtime, enqueue, settled } = await setup(async (input) => {
            seen.push(input);
            return input.subagent ? 'Found 3 flaky tests.' : 'Thanks.';
        });
        await enqueue(subagentThread('agent:ci', 'ab12cd34'), 'Find the flaky tests.', 'agent:ci');
        const items = await settled(2);
        await runtime.dispose();

        expect(seen.map((input) => [input.thread, input.subagent])).toEqual([
            ['agent:ci#sub:ab12cd34', true],
            ['agent:ci', false],
        ]);
        const report = items.find((item) => item.thread === 'agent:ci');
        expect(report?.source).toBe('subagent:ab12cd34');
        expect(report?.prompt).toBe('Subagent ab12cd34 answered:\n\nFound 3 flaky tests.');
    }, 20_000);

    it('tells the agent when a subagent ended without an answer, rather than pass on nothing', async () => {
        const { runtime, enqueue, settled } = await setup(async (input) =>
            input.subagent ? '  ' : 'Thanks.',
        );
        await enqueue(subagentThread('main', 'cd34'), 'Find the flaky tests.', 'agent:main');
        const items = await settled(2);
        await runtime.dispose();
        const report = items.find((item) => item.thread === 'main');
        expect(report?.prompt).toContain('Subagent cd34 finished without an answer');
    }, 20_000);

    it('lets triage skip a signal’s events without waking the agent, and says why', async () => {
        const ran: Array<string> = [];
        const asked: Array<ReadonlyArray<string>> = [];
        const { runtime, enqueue, settled } = await setup(
            async (input) => {
                ran.push(input.items.map((item) => item.text).join(' | '));
                return 'Watered the basil.';
            },
            {
                sources: new Set(['soil']),
                decide: async (events) => {
                    asked.push(events);
                    return events.some((e) => e.includes('12%'))
                        ? { wake: true, reason: 'dry', model: 'cheap/one' }
                        : { wake: false, reason: 'moisture is fine', model: 'cheap/one' };
                },
            },
        );
        await enqueue('main', 'soil at 48%', 'soil');
        let items = await settled(1);
        expect(ran).toEqual([]);
        expect(items[0]?.result).toBe('Skipped by triage (cheap/one): moisture is fine');

        await enqueue('main', 'soil at 12%', 'soil');
        items = await settled(2);
        await runtime.dispose();
        expect(ran).toHaveLength(1);
        expect(ran[0]).toContain('soil at 12%');
        expect(items.find((i) => i.prompt === 'soil at 12%')?.result).toBe('Watered the basil.');
        expect(asked).toEqual([['soil at 48%'], ['soil at 12%']]);
    }, 20_000);

    it('wakes the agent when triage fails, and never triages a message from you', async () => {
        const ran: Array<string> = [];
        const { runtime, enqueue, settled } = await setup(
            async (input) => {
                ran.push(input.items.map((item) => item.text).join(' | '));
                return 'ok';
            },
            {
                sources: new Set(['soil']),
                decide: async () => {
                    throw new Error('no model');
                },
            },
        );
        await enqueue('main', 'soil at 48%', 'soil');
        await settled(1);
        await enqueue('agent:other', 'hello', 'telegram');
        await settled(2);
        await runtime.dispose();
        expect(ran).toHaveLength(2);
        expect(ran[0]).toContain('soil at 48%');
        expect(ran[1]).toContain('hello');
    }, 20_000);

    it('holds an agent’s automated events past its runs per hour, but not your messages', async () => {
        const ran: Array<string> = [];
        const { runtime, enqueue, settled, configure, pending, told } = await setup(
            async (input) => {
                ran.push(input.items.map((item) => item.text).join(' | '));
                return 'ok';
            },
        );
        await configure({ limits: { runsPerHour: 2 } });
        await enqueue('agent:ci', 'build 1 failed', 'ci');
        await settled(1);
        await enqueue('agent:ci', 'build 2 failed', 'ci');
        await settled(2);
        await enqueue('agent:ci', 'build 3 failed', 'ci');
        await enqueue('agent:ci', 'what broke?', 'telegram');
        await settled(3).catch(() => undefined);
        await Bun.sleep(300);

        expect(ran.map((r) => r.split('] ')[1])).toEqual([
            'build 1 failed',
            'build 2 failed',
            'what broke?',
        ]);
        expect((await pending()).map((item) => item.prompt)).toEqual(['build 3 failed']);
        const notices = await told();
        expect(notices).toHaveLength(1);
        expect(notices[0]).toContain('"ci" has had its 2 runs for this hour');

        // Raising the limit in config.json applies without a restart.
        await configure({ limits: { runsPerHour: 10 } });
        await enqueue('main', 'nudge', 'telegram');
        await settled(5);
        await runtime.dispose();
        expect(ran.filter((r) => r.includes('build 3 failed'))).toHaveLength(1);
    }, 30_000);

    it('pauses automated work once today’s budget is spent, and says so once', async () => {
        const ran: Array<string> = [];
        const { runtime, enqueue, settled, configure, pending, told } = await setup(
            async (input) => {
                ran.push(input.items.map((item) => item.text).join(' | '));
                input.onSpent?.({ tokens: 1000, cost: 2 });
                return 'ok';
            },
        );
        await configure({ limits: { dailyCost: 3 } });
        await enqueue('main', 'timer one', 'timer');
        await settled(1);
        await enqueue('main', 'timer two', 'timer');
        await settled(2);
        await Bun.sleep(100);
        // $4 spent of $3: the next automated event waits; yours doesn't.
        await enqueue('main', 'timer three', 'timer');
        await enqueue('agent:ci', 'signal four', 'ci');
        await enqueue('main', 'hello', 'telegram');
        await settled(3).catch(() => undefined);
        await Bun.sleep(300);
        const waiting = (await pending()).map((item) => item.prompt).sort();
        const notices = await told();
        const records = await runtime.runPromise(
            Effect.gen(function* () {
                return yield* (yield* Telemetry).runs({ limit: 10 });
            }),
        );
        await runtime.dispose();

        // Each run's record says what it used, for sedge dash runs.
        expect(records.map((r) => [r.tokens, r.cost])).toEqual([
            [1000, 2],
            [1000, 2],
            [1000, 2],
        ]);

        expect(ran.map((r) => r.split('] ')[1])).toEqual(['timer one', 'timer two', 'hello']);
        expect(waiting).toEqual(['signal four', 'timer three']);
        expect(notices).toHaveLength(1);
        expect(notices[0]).toContain("today's budget of $3.00 is used up ($4.00 so far)");
    }, 30_000);

    it('runs a signal’s events as outside content, and its subagents’ answers too', async () => {
        const seen: Array<[string, boolean | undefined]> = [];
        const { runtime, enqueue, settled } = await setup(async (input) => {
            seen.push([input.thread, input.untrusted]);
            return 'ok';
        });
        await enqueue('main', 'CI failed', 'ci', true);
        await settled(1);
        await enqueue('main', 'hello', 'telegram');
        await settled(2);
        // A subagent a signal-woken run started: its task and its answer stay outside content.
        await enqueue(subagentThread('main', 'ab12'), 'look at the log', 'agent:main', true);
        await settled(4);
        await runtime.dispose();
        expect(seen).toEqual([
            ['main', true],
            ['main', false],
            ['main#sub:ab12', true],
            ['main', true],
        ]);
    }, 20_000);

    it('labels a signal’s events, and wakes only on the labels you chose', async () => {
        const ran: Array<string> = [];
        const { runtime, enqueue, settled } = await setup(
            async (input) => {
                ran.push(input.items.map((item) => item.text).join(' | '));
                return 'Told them.';
            },
            {
                sources: new Set(['cam']),
                labels: {
                    cam: {
                        labels: ['person', 'vehicle', 'nothing'],
                        wakeOn: ['person', 'vehicle'],
                    },
                },
                // The model would wake for both; the labels decide.
                decide: async (events, labels) => {
                    expect(labels).toEqual([['person', 'vehicle', 'nothing']]);
                    return {
                        wake: true,
                        reason: 'motion',
                        model: 'cheap/one',
                        labels: [events[0]!.includes('cat') ? 'nothing' : 'person'],
                    };
                },
            },
        );
        await enqueue('main', 'motion: a cat on the porch', 'cam', true);
        let items = await settled(1);
        expect(ran).toEqual([]);
        expect(items[0]).toMatchObject({
            label: 'nothing',
            result: 'Skipped by triage (cheap/one): labelled nothing, not one that wakes it',
        });

        await enqueue('main', 'motion: someone at the door', 'cam', true);
        items = await settled(2);
        await runtime.dispose();
        expect(ran).toHaveLength(1);
        expect(ran[0]).toContain('labelled person] motion: someone at the door');
        expect(items.find((i) => i.prompt.includes('door'))?.label).toBe('person');
    }, 20_000);

    it('runs each run on the model its config chooses: the channel’s, else the agent’s, else the daemon’s', async () => {
        const seen: Array<[string, string | undefined]> = [];
        const { runtime, enqueue, settled, configure } = await setup(async (input) => {
            seen.push([input.items.map((i) => i.text).join(' '), input.model]);
            return 'ok';
        });
        await configure({
            model: 'openai/gpt-6-luna',
            agents: { ci: { purpose: 'CI', model: 'anthropic/claude-haiku-5-5' } },
            connections: {
                telegram: { kind: 'telegram', settings: {}, model: 'anthropic/claude-opus-5-5' },
            },
        });
        await enqueue('main', 'from my phone', 'telegram');
        await settled(1);
        await enqueue('main', 'a timer', 'timer');
        await settled(2);
        await enqueue('agent:ci', 'build failed', 'ci');
        await settled(3);
        await runtime.dispose();
        expect(seen.map(([text, model]) => [text.split('] ')[1], model])).toEqual([
            ['from my phone', 'anthropic/claude-opus-5-5'],
            ['a timer', 'openai/gpt-6-luna'],
            ['build failed', 'anthropic/claude-haiku-5-5'],
        ]);
    }, 20_000);

    it('answers /model on a channel itself: buttons to pick from, and a name sets it', async () => {
        const ran: Array<string> = [];
        const { runtime, enqueue, settled, configure, told, configPath } = await setup(
            async (input) => {
                ran.push(input.items.map((i) => i.text).join(' '));
                return 'ok';
            },
        );
        await configure({ connections: { telegram: { kind: 'telegram', settings: {} } } });
        await enqueue('main', '/model', 'telegram');
        await settled(1);
        await enqueue('main', '/model opus', 'telegram');
        await settled(2);
        await enqueue('main', '/model haiku medium', 'telegram');
        await settled(3);
        const haiku = JSON.parse(await Bun.file(configPath).text()).connections.telegram.model;
        // Only a level: the model stays.
        await enqueue('main', '/model high', 'telegram');
        await settled(4);
        const messages = await told();
        const saved = JSON.parse(await Bun.file(configPath).text()) as {
            connections: { telegram: { model?: string } };
        };
        await runtime.dispose();
        expect(ran).toEqual([]);
        // Newest first.
        expect(messages[3]).toContain("run on pi's default model");
        expect(messages[2]).toBe(
            'Messages on telegram now run on Claude Opus 5.5 (anthropic/claude-opus-5-5), from the next one.',
        );
        expect(messages[0]).toBe(
            'Messages on telegram now run on Claude Haiku 5.5 (anthropic/claude-haiku-5-5:high), from the next one.',
        );
        expect(haiku).toBe('anthropic/claude-haiku-5-5:medium');
        expect(saved.connections.telegram.model).toBe('anthropic/claude-haiku-5-5:high');
    }, 20_000);
});

describe('notices of finished work', () => {
    it('tells of terminal tasks and timers as they end, not of chats or dreaming', async () => {
        const { runtime, enqueue, settled, noticed, popups } = await setup(async (input) => {
            return `answer to ${input.items.map((item) => item.text).join(' | ')}`;
        });
        await enqueue('cli:/work', 'summarise the logs', 'cli');
        await settled(1);
        await enqueue('main', 'water the plants', 'timer');
        await settled(2);
        await enqueue('main', 'hello', 'telegram');
        await settled(3);
        await enqueue('dream', 'tidy your memory', 'timer');
        await settled(4);
        const notices = await noticed();
        await runtime.dispose();

        expect(notices.map((n) => [n.kind, n.title, n.source, n.ok, n.thread])).toEqual([
            ['finished', 'Background task finished', 'cli', true, 'cli:/work'],
            ['finished', 'Timer finished', 'timer', true, 'main'],
        ]);
        expect(notices[0]!.prompt).toBe('summarise the logs');
        expect(notices[0]!.text).toBe('answer to summarise the logs');
        expect(notices[0]!.itemId).toBeTruthy();
        expect(popups.map((p) => p.title)).toEqual(['Background task finished', 'Timer finished']);
    }, 20_000);
});

describe('working toward a goal', () => {
    it('keeps waking the conversation until the judge says the goal is met', async () => {
        const rounds: Array<string> = [];
        let judged = 0;
        const { runtime, enqueue, settled, noticed } = await setup(
            async (input) => {
                rounds.push(input.items.map((item) => item.text).join(' | '));
                return `Round ${rounds.length}: ${rounds.length < 3 ? '2 tests still fail' : 'all tests pass'}.`;
            },
            {
                sources: new Set(),
                decide: async (events, labels) => {
                    judged++;
                    expect(labels[0]).toEqual(['met', 'blocked', 'continue']);
                    const met = events[0]!.includes('all tests pass');
                    return {
                        wake: true,
                        reason: met ? 'they pass' : 'tests still fail',
                        labels: [met ? 'met' : 'continue'],
                    };
                },
            },
        );
        await runtime.runPromise(
            Effect.gen(function* () {
                yield* (yield* Kv).set(
                    goalKey('main'),
                    JSON.stringify({ goal: 'make the tests pass', rounds: 5, used: 0, at: 1 }),
                );
            }),
        );
        await enqueue('main', 'Fix the tests.');
        const items = await settled(3);
        const notices = await noticed();
        await runtime.dispose();
        // Met once, at the end: the rounds that went on are no news.
        expect(notices.map((n) => [n.kind, n.title, n.verdict])).toEqual([
            ['goal', 'Goal met', 'met'],
        ]);
        expect(notices[0]!.body).toContain('make the tests pass');
        expect(rounds).toHaveLength(3);
        expect(rounds[1]).toContain(
            'Keep working toward your goal (round 2 of 5): make the tests pass',
        );
        expect(rounds[1]).toContain('tests still fail');
        expect(judged).toBe(3);
        expect(items.map((i) => i.source)).toEqual(['telegram', 'goal', 'goal']);
    }, 20_000);

    it('stops at the round limit and asks for where it stands', async () => {
        const rounds: Array<string> = [];
        const { runtime, enqueue, settled } = await setup(
            async (input) => {
                rounds.push(input.items.map((item) => item.text).join(' | '));
                return 'Still failing.';
            },
            {
                sources: new Set(),
                decide: async () => ({ wake: true, reason: 'not yet', labels: ['continue'] }),
            },
        );
        await runtime.runPromise(
            Effect.gen(function* () {
                yield* (yield* Kv).set(
                    goalKey('main'),
                    JSON.stringify({ goal: 'ship it', rounds: 2, used: 0, at: 1 }),
                );
            }),
        );
        await enqueue('main', 'Ship it.');
        await settled(3);
        await runtime.dispose();
        expect(rounds).toHaveLength(3);
        expect(rounds[2]).toContain("You've had all 2 rounds");
    }, 20_000);

    it("stops, and says why, when the judge's answer can't be read", async () => {
        const rounds: Array<string> = [];
        const { runtime, enqueue, settled, noticed } = await setup(
            async (input) => {
                rounds.push(input.items.map((item) => item.text).join(' | '));
                return 'Still failing.';
            },
            {
                sources: new Set(),
                // A judge that ran out of room: no label came back.
                decide: async () => ({ wake: true, reason: 'unclear answer: ', unclear: true }),
            },
        );
        await runtime.runPromise(
            Effect.gen(function* () {
                yield* (yield* Kv).set(
                    goalKey('main'),
                    JSON.stringify({ goal: 'ship it', rounds: 10, used: 0, at: 1 }),
                );
            }),
        );
        await enqueue('main', 'Ship it.');
        await settled(1);
        const notices = await noticed();
        await runtime.dispose();
        // One round, not ten: the user hears that the judge couldn't be read.
        expect(rounds).toHaveLength(1);
        expect(notices.map((n) => [n.title, n.verdict])).toEqual([['Goal blocked', 'blocked']]);
        expect(notices[0]!.body).toContain("couldn't be read");
    }, 20_000);
});

describe('a pool of subagents', () => {
    it('runs stage by stage, checks each result, retries a failed one once, checks the whole, and reports once', async () => {
        const prompts = new Map<string, Array<string>>();
        let firstCheck = true;
        const { runtime, settled } = await setup(async (input) => {
            const text = input.items.map((item) => item.text).join(' | ');
            prompts.set(input.thread, [...(prompts.get(input.thread) ?? []), text]);
            if (input.thread.endsWith('-whole')) return 'PASS: it all fits.';
            if (input.thread.endsWith('-check')) {
                // The first check of the first task fails; everything else passes.
                if (input.thread.endsWith('-0-check') && firstCheck) {
                    firstCheck = false;
                    return 'FAIL: the summary misses the totals.';
                }
                return 'PASS: looks right.';
            }
            if (input.thread.startsWith('main#sub:')) {
                if (text.includes('A check of your result failed')) return 'Summary with totals.';
                return text.startsWith('Summarise') ? 'Summary.' : 'Report built from the summary.';
            }
            return 'Thanks.';
        });
        await runtime.runPromise(
            Effect.gen(function* () {
                yield* Runtime;
                const pools = makePools({
                    inbox: yield* Inbox,
                    kv: yield* Kv,
                    wake: (yield* WorkerWake).wake,
                });
                yield* pools.start({
                    parent: 'main',
                    cwd: '/tmp',
                    untrusted: false,
                    source: 'agent:main',
                    key: 'call-1',
                    tasks: [
                        { task: 'Summarise the sales sheet.', stage: 1 },
                        { task: 'Write the report from the summary.', stage: 2 },
                    ],
                    check: 'numbers match the sheet',
                });
                yield* (yield* WorkerWake).wake;
            }),
        );
        // Task 0, its two checks and the retry; task 1 and its check; the whole; the report to main.
        const items = await settled(8);
        await runtime.dispose();
        const report = items.find((i) => i.thread === 'main');
        expect(report?.prompt).toContain('Your subagents finished');
        expect(report?.prompt).toContain('Summary with totals.');
        expect(report?.prompt).toContain('(check: passed after one retry: PASS: looks right.)');
        expect(report?.prompt).toContain('Report built from the summary.');
        expect(report?.prompt).toContain('### The whole, checked\nPASS: it all fits.');
        // Stage 2 started only after stage 1, and was given what it found.
        const stage2 = [...prompts.entries()].find(([thread]) => thread.endsWith('-1'))?.[1]?.[0];
        expect(stage2).toContain('What the earlier stage found');
        expect(stage2).toContain('Summary with totals.');
        // One report, not one per subagent.
        expect(items.filter((i) => i.thread === 'main')).toHaveLength(1);
    }, 30_000);
});

describe.skipIf(process.platform === 'win32')('a background command', () => {
    it('wakes its conversation when it ends, from its record, so a restarted daemon picks it up too', async () => {
        const told: Array<string> = [];
        const { runtime, settled } = await setup(async (input) => {
            told.push(input.items.map((item) => item.text).join(' | '));
            return 'Noted.';
        });
        const dir = join(await mkdtemp(join(tmpdir(), 'sedge-bg-')), 'job');
        const pid = launch({
            argv: ['/bin/sh', '-c', 'echo all 12 tests pass'],
            command: 'bun test',
            cwd: tmpdir(),
            dir,
        });
        // The record, as the agent's run_in_background leaves it; this runtime didn't start it.
        await runtime.runPromise(
            Effect.gen(function* () {
                yield* Runtime;
                const job: Job = {
                    id: 'feedbeef',
                    thread: 'main',
                    command: 'bun test',
                    label: '"tests" (feedbeef)',
                    cwd: tmpdir(),
                    untrusted: false,
                    dir,
                    pid,
                    startedAt: Date.now(),
                    deadline: Date.now() + 60_000,
                    timeout: '1m',
                };
                yield* (yield* Kv).set(`${BACKGROUND}feedbeef`, JSON.stringify(job));
            }),
        );
        await settled(1);
        const left = await runtime.runPromise(
            Effect.gen(function* () {
                return yield* (yield* Kv).entries(BACKGROUND);
            }),
        );
        await runtime.dispose();
        expect(told[0]).toContain('The background command "tests" (feedbeef) finished');
        expect(told[0]).toContain('all 12 tests pass');
        expect(left).toEqual([]);
    }, 20_000);
});

describe('an agent’s own settings', () => {
    it('pauses only that agent’s automated work once its own budget is spent, and says so once', async () => {
        const ran: Array<string> = [];
        const { runtime, enqueue, settled, configure, pending, told } = await setup(
            async (input) => {
                ran.push(input.items.map((item) => item.text.split('] ')[1]).join(' | '));
                input.onSpent?.({ tokens: 1000, cost: 2 });
                return 'ok';
            },
        );
        await configure({ agents: { ci: { purpose: 'CI', limits: { dailyCost: 3 } } } });
        await enqueue('agent:ci', 'build one', 'ci');
        await settled(1);
        await enqueue('agent:ci', 'build two', 'ci');
        await settled(2);
        await Bun.sleep(100);
        // ci has spent $4 of its $3; main has no budget of its own, and sedge's isn't set.
        await enqueue('agent:ci', 'build three', 'ci');
        await enqueue('agent:ci', 'build four', 'ci');
        await enqueue('main', 'timer for main', 'timer');
        await enqueue('agent:ci', 'what broke?', 'telegram');
        await settled(4).catch(() => undefined);
        await Bun.sleep(300);
        const waiting = (await pending()).map((item) => item.prompt).sort();
        const notices = await told();
        await runtime.dispose();

        expect(ran.slice(0, 2)).toEqual(['build one', 'build two']);
        expect(ran.slice(2).sort()).toEqual(['timer for main', 'what broke?']);
        expect(waiting).toEqual(['build four', 'build three']);
        expect(notices).toHaveLength(1);
        expect(notices[0]).toContain('"ci" has paused its automated work');
        expect(notices[0]).toContain("today's budget of $3.00 is used up ($4.00 so far)");
    }, 30_000);

    it('runs an agent with its own thinking level, triage model and tools, and main with sedge’s', async () => {
        const seen: Array<RunInput> = [];
        const triaged: Array<string | undefined> = [];
        const { runtime, enqueue, settled, configure } = await setup(
            async (input) => {
                seen.push(input);
                return 'ok';
            },
            {
                sources: new Set(['cam']),
                decide: async (_events, _labels, model) => {
                    triaged.push(model);
                    return { wake: true, reason: 'someone is there' };
                },
            },
        );
        await configure({
            triageModel: 'openai/gpt-6-luna',
            agents: {
                ci: {
                    purpose: 'CI',
                    thinking: 'high',
                    triageModel: 'anthropic/claude-haiku-5-5',
                    tools: { deny: ['bash'] },
                },
            },
        });
        await enqueue('agent:ci', 'motion at the door', 'cam', true);
        await settled(1);
        await enqueue('main', 'motion at the door', 'cam', true);
        await settled(2);
        await runtime.dispose();

        expect(seen.map((input) => [input.thread, input.thinkingLevel])).toEqual([
            ['agent:ci', 'high'],
            ['main', undefined],
        ]);
        expect(triaged).toEqual(['anthropic/claude-haiku-5-5', 'openai/gpt-6-luna']);
        expect(seen[0]!.hideTool?.('bash')).toBe(true);
        expect(seen[0]!.hideTool?.('send_message')).toBe(false);
        expect(seen[1]!.hideTool).toBeUndefined();
    }, 20_000);

    it('works in the agent’s own workspace, made when missing, and main in sedge’s', async () => {
        const cwds: Array<[string, string]> = [];
        const { runtime, settled, configure, workspace } = await setup(async (input) => {
            cwds.push([input.thread, input.cwd]);
            return 'ok';
        });
        const own = join(await mkdtemp(join(tmpdir(), 'sedge-agent-ws-')), 'ci', 'work');
        await configure({ agents: { ci: { purpose: 'CI', workspace: own } } });
        const tell = (from: string, to: string) =>
            runtime.runPromise(
                Effect.gen(function* () {
                    yield* Runtime;
                    return yield* (yield* Agents).tell(from, to, 'look at the last build');
                }).pipe(Effect.provide(Agents.layer)),
            );
        await tell('main', 'ci');
        await settled(1);
        await tell('agent:ci', 'main');
        await settled(2);
        await runtime.dispose();

        expect(cwds).toEqual([
            ['agent:ci', own],
            ['main', workspace],
        ]);
        expect(existsSync(own)).toBe(true);
    }, 20_000);
});
