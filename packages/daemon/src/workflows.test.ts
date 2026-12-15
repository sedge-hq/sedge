import { Connections } from './connections';
import { Agent } from '@sedge-hq/agent';
import { type SedgeConfig, sedgePaths, type Workflow } from '@sedge-hq/core';
import { Inbox, Kv, Outbox, StoresLive, WorkflowRuns } from '@sedge-hq/db';
import { AgentRunError } from '@sedge-hq/protocol';
import { Effect, Layer, ManagedRuntime } from 'effect';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LiveConfig } from './live-config';
import { Settings } from './settings';
import { State } from './state';
import {
    answerKey,
    handledByWorkflow,
    startFromSignal,
    sampleBrief,
    workflowProblems,
    Workflows,
    WorkflowWake,
} from './workflows';

/** The engine over real stores, with `decide` standing in for the model. */
const setup = async (
    workflows: Record<string, Workflow>,
    decide: (question: string, text: string) => string = () => 'unsure',
) => {
    const paths = sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-workflows-')));
    const config: SedgeConfig = {
        connections: { ci: { kind: 'webhook', settings: {} } },
        workflows,
    };
    const calls: Array<{ server: string; tool: string; args: unknown }> = [];
    // What Action steps asked of a channel or signal; one called "broken" fails.
    const acted: Array<{ connection: string; action: string; input: unknown }> = [];
    const connections = {
        inboxOnly: Effect.succeed(true),
        act: (connection: string, action: string, input: unknown) =>
            connection === 'broken'
                ? Effect.fail(new Error('Slack said: not_in_channel'))
                : Effect.sync(() => {
                      acted.push({ connection, action, input });
                      return `Posted in ${(input as { channel?: string }).channel}.`;
                  }),
    };
    const agent = Agent.of({
        decide: (input: { question: string; text: string }) =>
            Effect.succeed({
                answer: decide(input.question, input.text),
                reason: 'stand-in',
                model: 'test/decide',
            }),
        mcp: {
            servers: Effect.succeed([]),
            tools: () => Effect.succeed([]),
            call: (server: string, tool: string, args: unknown) =>
                Effect.sync(() => {
                    calls.push({ server, tool, args });
                    // A tool that lists things answers JSON, as MCP servers do.
                    return tool === 'list'
                        ? {
                              text: JSON.stringify({ items: ['first', 'second'], count: 2 }),
                              isError: false,
                              structured: { items: ['first', 'second'], count: 2 },
                          }
                        : { text: `${tool} says ok`, isError: false };
                }),
            read: () => Effect.fail(new AgentRunError({ message: 'none' })),
        },
    } as never);
    // A file, not memory: a restart opens the same database again.
    const database = join(paths.home, 'sedge.db');
    const start = () =>
        ManagedRuntime.make(
            Workflows.layer.pipe(
                Layer.provideMerge(State.layer),
                Layer.provideMerge(
                    Layer.mergeAll(
                        StoresLive(database),
                        WorkflowWake.layer,
                        Settings.layer(paths, config),
                        Layer.succeed(LiveConfig)(
                            LiveConfig.of({ current: Effect.succeed(config) }),
                        ),
                        Layer.succeed(Agent)(agent),
                        Layer.succeed(Connections)(connections as never),
                    ),
                ),
            ),
        );
    let runtime = start();
    const run = <A, E>(effect: Effect.Effect<A, E, any>) =>
        runtime.runPromise(effect as never) as Promise<A>;
    /** Stops the engine as a quitting daemon would, and starts a new one on the same database. */
    const restart = async () => {
        await runtime.dispose();
        runtime = start();
    };
    /** Waits until `check` holds, looking every 20 ms. */
    const until = async (check: () => Promise<boolean>, tries = 250) => {
        for (let i = 0; i < tries; i++) {
            if (await check()) return;
            await Bun.sleep(20);
        }
        throw new Error('timed out');
    };
    const latest = async (name: string) =>
        (await run(Effect.flatMap(WorkflowRuns, (r) => r.recent(name, 5))))[0];
    const outbox = () => run(Effect.flatMap(Outbox, (o) => o.list({ thread: 'main', limit: 20 })));
    return {
        run,
        get runtime() {
            return runtime;
        },
        restart,
        config,
        until,
        latest,
        outbox,
        calls,
        acted,
    };
};

const triageFlow: Workflow = {
    nodes: {
        start: { type: 'start', signal: 'ci' },
        failed: { type: 'filter', match: 'failed' },
        how: { type: 'decide', question: 'How bad is it?', answers: ['urgent', 'routine'] },
        page: { type: 'notify', text: 'Urgent: {{event.text}} ({{how}})' },
        later: { type: 'remember', name: 'routine_failure', value: '{{event.text}}' },
    },
    edges: [
        { from: 'start', to: 'failed' },
        { from: 'failed', to: 'how' },
        { from: 'how', out: 'urgent', to: 'page' },
        { from: 'how', out: 'routine', to: 'later' },
    ],
};

describe('workflows', () => {
    it("takes a signal's events, and sends each down the path its decision picks", async () => {
        const t = await setup({ triage: triageFlow }, (_, text) =>
            text.includes('main') ? 'urgent' : 'routine',
        );
        expect(handledByWorkflow(t.config, 'ci')).toBe(true);
        expect(handledByWorkflow(t.config, 'other')).toBe(false);
        await t.run(startFromSignal(t.config, 'ci', { text: 'Build failed on main' }));
        await t.until(async () => (await t.latest('triage'))?.status === 'done');
        const urgent = await t.latest('triage');
        expect(urgent!.steps.map((s) => `${s.node}: ${s.outcome}`)).toEqual([
            'start: started (ci)',
            'failed: passed',
            'how: urgent: stand-in (test/decide)',
            'page: told you',
        ]);
        expect((await t.outbox()).map((m) => m.text)).toContain(
            'Urgent: Build failed on main (urgent)',
        );

        // Another path: remembered, not sent.
        await t.run(startFromSignal(t.config, 'ci', { text: 'Build failed on a branch' }));
        await t.until(async () => {
            const run = await t.latest('triage');
            return run?.status === 'done' && run.event.text.includes('branch');
        });
        const state = await t.run(State);
        expect(state.snapshot().routine_failure).toBe('Build failed on a branch');
        expect((await t.outbox()).length).toBe(1);

        // A filter stops an event that doesn't match; nothing after it runs.
        await t.run(startFromSignal(t.config, 'ci', { text: 'Build passed' }));
        await t.until(async () => {
            const run = await t.latest('triage');
            return run?.status === 'done' && run.event.text === 'Build passed';
        });
        expect((await t.latest('triage'))!.steps.map((s) => s.outcome)).toEqual([
            'started (ci)',
            'stopped by match',
        ]);
        await t.runtime.dispose();
    });

    it("waits for an agent's answer through the inbox, and hands it to the next step", async () => {
        const flow: Workflow = {
            nodes: {
                start: { type: 'start', signal: 'ci' },
                fix: { type: 'agent', instruction: 'Find why: {{event.text}}' },
                tell: { type: 'notify', text: 'sedge says: {{last}}' },
                oops: { type: 'notify', text: 'The agent failed: {{last}}' },
            },
            edges: [
                { from: 'start', to: 'fix' },
                { from: 'fix', to: 'tell' },
                { from: 'fix', out: 'failed', to: 'oops' },
            ],
        };
        const t = await setup({ fix: flow });
        await t.run(startFromSignal(t.config, 'ci', { text: 'Tests failed' }));
        await t.until(async () => (await t.latest('fix'))?.status === 'waiting');
        const run = (await t.latest('fix'))!;
        const item = await t.run(
            Effect.flatMap(Inbox, (i) => i.find('workflow:fix:fix', `${run.id}:fix`)),
        );
        expect(item!.prompt).toContain('Find why: Tests failed');
        expect(item!.untrusted).toBe(true);
        // The worker would run it; here it's answered.
        await t.run(
            Effect.flatMap(Inbox, (i) => i.finish([item!.id], { result: 'A flaky test.' })),
        );
        await t.run(Effect.flatMap(WorkflowWake, (w) => w.wake));
        await t.until(async () => (await t.latest('fix'))?.status === 'done');
        expect((await t.outbox()).map((m) => m.text)).toEqual(['sedge says: A flaky test.']);
        await t.runtime.dispose();
    });

    it('asks you yes or no on your channels, and goes the way you answer', async () => {
        const flow: Workflow = {
            nodes: {
                start: { type: 'start', signal: 'ci' },
                ask: { type: 'approve', question: 'Restart the deploy for {{event.text}}?' },
                restart: {
                    type: 'tool',
                    server: 'ops',
                    tool: 'restart',
                    arguments: '{"why": "{{event.text}}"}',
                },
                skip: { type: 'notify', text: 'Left it.' },
            },
            edges: [
                { from: 'start', to: 'ask' },
                { from: 'ask', out: 'yes', to: 'restart' },
                { from: 'ask', out: 'no', to: 'skip' },
            ],
        };
        const t = await setup({ deploy: flow });
        await t.run(startFromSignal(t.config, 'ci', { text: 'api' }));
        await t.until(async () => (await t.latest('deploy'))?.status === 'waiting');
        const asked = (await t.outbox())[0]!;
        expect(asked.text).toBe('deploy: Restart the deploy for api?');
        const yes = asked.extra!.choices!.find((c) => c.value.endsWith(':yes'))!.value;
        // A pick of that button stores the answer (connections.ts) and wakes the engine.
        const run = (await t.latest('deploy'))!;
        expect(yes).toBe(`wf:${run.id}:yes`);
        expect(await t.run(Effect.flatMap(Workflows, (w) => w.answer(run.id, true)))).toBe(true);
        await t.until(async () => (await t.latest('deploy'))?.status === 'done');
        expect(t.calls).toEqual([{ server: 'ops', tool: 'restart', args: { why: 'api' } }]);
        // Answered once: a second answer finds nothing waiting.
        expect(await t.run(Effect.flatMap(Workflows, (w) => w.answer(run.id, false)))).toBe(false);
        expect(await t.run(Effect.flatMap(Kv, (k) => k.get(answerKey(run.id))))).toBeUndefined();
        await t.runtime.dispose();
    });

    it('lets a model answer Ask me in a fully automatic workflow, and asks you when it is unsure', async () => {
        const flow: Workflow = {
            automatic: true,
            nodes: {
                start: { type: 'start', signal: 'ci' },
                ask: { type: 'approve', question: 'Restart {{event.text}}?' },
                yes: { type: 'notify', text: 'Restarted {{event.text}}.' },
            },
            edges: [
                { from: 'start', to: 'ask' },
                { from: 'ask', out: 'yes', to: 'yes' },
            ],
        };
        const t = await setup({ auto: flow }, (_question, text) =>
            text.includes('api') ? 'yes' : 'unsure',
        );
        await t.run(startFromSignal(t.config, 'ci', { text: 'api' }));
        await t.until(async () => (await t.latest('auto'))?.status === 'done');
        expect((await t.latest('auto'))!.steps.map((s) => s.outcome)[1]).toBe(
            'a model said yes: stand-in (test/decide)',
        );
        expect((await t.outbox()).map((m) => m.text)).toEqual(['Restarted api.']);
        // Unsure: it asks you after all.
        await t.run(startFromSignal(t.config, 'ci', { text: 'db' }));
        await t.until(async () => (await t.latest('auto'))?.status === 'waiting');
        expect((await t.latest('auto'))!.steps.at(-1)!.outcome).toBe(
            "asked you (a model wasn't sure: stand-in)",
        );
        await t.runtime.dispose();
    });

    it("feeds each step's output to the steps after it, through {{…}}", async () => {
        const flow: Workflow = {
            nodes: {
                start: { type: 'start', signal: 'ci' },
                list: {
                    type: 'tool',
                    server: 'shop',
                    tool: 'list',
                    arguments: '{"repo": "{{event.details.repo}}"}',
                },
                how: {
                    type: 'decide',
                    question: 'Is {{list.count}} a lot for {{event.details.repo}}?',
                    answers: ['many', 'few'],
                },
                keep: { type: 'remember', name: 'last_count', value: '{{list.count}}' },
                tell: {
                    type: 'notify',
                    text: 'Items: {{list.items}}; {{how}} ({{last}}); mode {{state.mode}}; kept {{state.last_count}}; event {{event.text}}',
                },
            },
            edges: [
                { from: 'start', to: 'list' },
                { from: 'list', to: 'how' },
                { from: 'how', out: 'many', to: 'keep' },
                { from: 'keep', to: 'tell' },
            ],
        };
        const questions: Array<string> = [];
        const t = await setup({ chain: flow }, (question) => (questions.push(question), 'many'));
        await t.run(Effect.flatMap(State, (st) => st.set('mode', 'home', 'test')));
        await t.run(
            startFromSignal(t.config, 'ci', { text: 'CI failed', details: { repo: 'acme/app' } }),
        );
        await t.until(async () => (await t.latest('chain'))?.status === 'done');
        // The tool got the event's details in its arguments.
        expect(t.calls).toEqual([{ server: 'shop', tool: 'list', args: { repo: 'acme/app' } }]);
        // The decision read a field of the tool's JSON answer, and the event's details.
        expect(questions).toEqual(['Is 2 a lot for acme/app?']);
        // The last step read the tool's list, the decision's answer, the step before it, a named
        // value, one that a step before it set, and the event.
        expect((await t.outbox()).map((m) => m.text)).toEqual([
            'Items: ["first","second"]; many (2); mode home; kept 2; event CI failed',
        ]);
        await t.runtime.dispose();
    });

    it('stops a run whose wires loop, instead of spinning', async () => {
        const flow: Workflow = {
            nodes: {
                start: { type: 'start', signal: 'ci' },
                a: { type: 'filter' },
                b: { type: 'filter' },
            },
            edges: [
                { from: 'start', to: 'a' },
                { from: 'a', to: 'b' },
                { from: 'b', to: 'a' },
            ],
        };
        const t = await setup({ loop: flow });
        await t.run(startFromSignal(t.config, 'ci', { text: 'x' }));
        await t.until(async () => (await t.latest('loop'))?.status === 'failed');
        expect((await t.latest('loop'))!.error).toContain('does a wire loop back?');
        await t.runtime.dispose();
        // The loop guard takes its time on a slow Windows runner (31 s once).
    }, 120_000);

    it('goes round a Repeat as many times as it says, then on by done', async () => {
        const flow: Workflow = {
            nodes: {
                start: { type: 'start', signal: 'ci' },
                tick: { type: 'notify', text: 'checked' },
                again: { type: 'repeat', times: 3 },
                end: { type: 'notify', text: 'done' },
            },
            edges: [
                { from: 'start', to: 'tick' },
                { from: 'tick', to: 'again' },
                { from: 'again', out: 'again', to: 'tick' },
                { from: 'again', out: 'done', to: 'end' },
            ],
        };
        const t = await setup({ watch: flow });
        await t.run(startFromSignal(t.config, 'ci', { text: 'x' }));
        await t.until(async () => (await t.latest('watch'))?.status === 'done');
        // The first pass and three rounds: four checks, then done once (the outbox lists newest first).
        expect((await t.outbox()).map((m) => m.text).reverse()).toEqual([
            'checked',
            'checked',
            'checked',
            'checked',
            'done',
        ]);
        await t.runtime.dispose();
    });

    it('stops repeating early once its until holds', async () => {
        const flow: Workflow = {
            nodes: {
                start: { type: 'start', signal: 'ci' },
                tick: { type: 'notify', text: 'checked' },
                again: { type: 'repeat', times: 50, until: 'status = ok' },
                end: { type: 'notify', text: 'done' },
            },
            edges: [
                { from: 'start', to: 'tick' },
                { from: 'tick', to: 'again' },
                { from: 'again', out: 'again', to: 'tick' },
                { from: 'again', out: 'done', to: 'end' },
            ],
        };
        const t = await setup({ watch: flow });
        await t.run(startFromSignal(t.config, 'ci', { text: 'x', details: { status: 'ok' } }));
        await t.until(async () => (await t.latest('watch'))?.status === 'done');
        expect((await t.outbox()).map((m) => m.text).reverse()).toEqual(['checked', 'done']);
        await t.runtime.dispose();
    });

    it('picks up a waiting run after a restart', async () => {
        const flow: Workflow = {
            nodes: {
                start: { type: 'start', signal: 'ci' },
                pause: { type: 'wait', for: '1s' },
                tell: { type: 'notify', text: 'after the wait' },
            },
            edges: [
                { from: 'start', to: 'pause' },
                { from: 'pause', to: 'tell' },
            ],
        };
        const t = await setup({ slow: flow });
        await t.run(startFromSignal(t.config, 'ci', { text: 'x' }));
        await t.until(async () => (await t.latest('slow'))?.status === 'waiting');
        await t.restart();
        expect(await t.outbox()).toEqual([]);
        await t.until(async () => (await t.latest('slow'))?.status === 'done', 200);
        expect((await t.outbox()).map((m) => m.text)).toEqual(['after the wait']);
        await t.runtime.dispose();
    });

    it("says what's wrong with a workflow before it's saved", () => {
        const config: SedgeConfig = { connections: { ci: { kind: 'webhook', settings: {} } } };
        expect(
            workflowProblems(config, {
                nodes: {
                    start: { type: 'start', signal: 'nope' },
                    d: { type: 'decide', question: 'q', answers: ['only'] },
                    w: { type: 'wait', for: 'soon' },
                    ag: { type: 'agent', instruction: 'x', agent: 'ghost' },
                },
                edges: [
                    { from: 'start', to: 'd' },
                    { from: 'd', out: 'maybe', to: 'w' },
                    { from: 'w', to: 'start' },
                ],
            }),
        ).toEqual([
            'd: a decision needs two answers or more.',
            'd has no output "maybe".',
            'Nothing can go into a Start (start).',
            "start: there's no signal called nope.",
            'w: can\'t read the time "soon" (30s, 5m, 2h, 1d).',
            "ag: there's no agent called ghost.",
        ]);
        expect(workflowProblems(config, { nodes: {}, edges: [] })).toEqual([
            'It needs a Start: a signal, or a schedule.',
        ]);
        // A Repeat goes 1 to 100 rounds, and needs its again wired.
        expect(
            workflowProblems(config, {
                nodes: {
                    start: { type: 'start', every: '1h' },
                    r: { type: 'repeat', times: 500 },
                },
                edges: [{ from: 'start', to: 'r' }],
            }),
        ).toEqual(['r: repeats 1 to 100 times.', 'r: wire "again" back to the steps to repeat.']);
        // A Tell me on a channel names one that's connected.
        expect(
            workflowProblems(config, {
                nodes: {
                    start: { type: 'start', every: '1h' },
                    tell: { type: 'notify', text: 'hi', channel: 'pager' },
                },
                edges: [{ from: 'start', to: 'tell' }],
            }),
        ).toEqual(["tell: there's no channel called pager."]);
    });

    it("does a channel's action with the event filled in, and takes the failed path when it fails", async () => {
        const post = (connection: string): Workflow => ({
            nodes: {
                start: { type: 'start', signal: 'ci' },
                post: {
                    type: 'act',
                    connection,
                    action: 'post',
                    input: '{"channel": "#deploys", "text": "Shipped: {{event.text}}"}',
                },
                ok: { type: 'notify', text: 'Said: {{post}}' },
                oops: { type: 'notify', text: "Couldn't post: {{post}}" },
            },
            edges: [
                { from: 'start', to: 'post' },
                { from: 'post', to: 'ok' },
                { from: 'post', out: 'failed', to: 'oops' },
            ],
        });
        const t = await setup({ team: post('team-slack'), broken: post('broken') });
        await t.run(startFromSignal(t.config, 'ci', { text: 'api v2' }));
        await t.until(async () => (await t.outbox()).length === 2);
        expect(t.acted).toEqual([
            {
                connection: 'team-slack',
                action: 'post',
                input: { channel: '#deploys', text: 'Shipped: api v2' },
            },
        ]);
        expect((await t.outbox()).map((m) => m.text).sort((a, b) => a.localeCompare(b))).toEqual([
            "Couldn't post: Slack said: not_in_channel",
            'Said: Posted in #deploys.',
        ]);
        await t.runtime.dispose();
    });

    it('tells you on the channel a Tell me step names, and where sedge reaches you without one', async () => {
        const t = await setup({
            ping: {
                nodes: {
                    start: { type: 'start', signal: 'ci' },
                    phone: { type: 'notify', text: 'On the phone: {{event.text}}', channel: 'ci' },
                    any: { type: 'notify', text: 'Anywhere: {{event.text}}' },
                },
                edges: [
                    { from: 'start', to: 'phone' },
                    { from: 'phone', to: 'any' },
                ],
            },
        });
        await t.run(startFromSignal(t.config, 'ci', { text: 'deploy done' }));
        await t.until(async () => (await t.latest('ping'))?.status === 'done');
        const sent = new Map((await t.outbox()).map((m) => [m.text, m.extra?.channel]));
        expect(Object.fromEntries(sent)).toEqual({
            'Anywhere: deploy done': undefined,
            'On the phone: deploy done': 'ci',
        });
        const messages = await t.outbox();
        expect(messages.find((m) => m.extra?.channel)?.extra?.alert?.local).toBe(false);
        expect(messages.find((m) => !m.extra?.channel)?.extra?.alert).toEqual({
            source: 'ping',
            local: true,
        });
        await t.runtime.dispose();
    });

    it("tells the model writing a test event the workflow, its signal and that signal's recent events", () => {
        const config: SedgeConfig = {
            connections: { ci: { kind: 'webhook', settings: {}, instruction: 'CI results' } },
        };
        const brief = sampleBrief(
            config,
            'triage',
            { ...triageFlow, title: 'CI triage' },
            {
                ci: ['Build failed on main', 'Build passed on dev'],
            },
        );
        expect(brief).toContain('The workflow "CI triage":');
        expect(brief).toContain('Filter: matching failed');
        expect(brief).toContain('Its signal ci is a webhook (for: CI results).');
        expect(brief).toContain('- Build failed on main');
        expect(brief).toContain('- Build passed on dev');
    });

    it('takes a title, one emoji and a colour, and says when the icon is a word', () => {
        const config: SedgeConfig = { connections: {} };
        const start = { start: { type: 'start' as const, every: '1h' } };
        expect(
            workflowProblems(config, {
                title: 'Morning brief',
                icon: '☀️',
                color: '#f0883e',
                nodes: start,
                edges: [],
            }),
        ).toEqual([]);
        expect(
            workflowProblems(config, { icon: 'sun', color: 'orange', nodes: start, edges: [] }),
        ).toEqual([
            '"sun" isn\'t an icon: give one emoji (☀️, 📬, 🚀).',
            '"orange" isn\'t a colour: write #rrggbb.',
        ]);
    });
});
