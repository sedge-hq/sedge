import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai';
import { createMcpToolName } from '@earendil-works/pi-mcp';
import { Effect, ManagedRuntime } from 'effect';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AgentHost, Outgoing } from './host';
import type { PiExtensions } from './pi-extensions';
import { Agent, type AgentConfig, type Item, type RunInput } from './index';
import { sandboxPolicy } from './sandbox';

interface Extras {
    readonly skills?: (cwd: string) => string | undefined;
    readonly mcp?: { readonly file: string; readonly version: string };
    readonly piExtensions?: PiExtensions | undefined;
    /** The sandbox and what it lets each thread write to besides, as the daemon gives them. */
    readonly sandbox?: AgentConfig['sandbox'];
    readonly writable?: AgentConfig['writable'];
}

const setup = async (extras: (dir: string) => Promise<Extras> = async () => ({})) => {
    const dir = await mkdtemp(join(tmpdir(), 'sedge-agent-test-'));
    const faux = fauxProvider({ tokensPerSecond: 1000 });
    const models = createModels();
    models.setProvider(faux.provider);
    const model = faux.getModel();
    const sent: Array<Outgoing> = [];
    const told: Array<{ from: string; agent: string; message: string }> = [];
    const started: Array<{ from: string; task: string; key: string }> = [];
    const blocked: Array<string> = [];
    const checked: Array<string> = [];
    const acted: Array<{ connection: string; action: string; input: Record<string, unknown> }> = [];
    const looked: Array<{ search?: ReadonlyArray<string> | undefined }> = [];
    const timersSet: Array<string> = [];
    const setups: Array<{ from: string; tool: string; input: Record<string, unknown> }> = [];
    const { sandbox, writable, ...more } = await extras(dir);
    const host: AgentHost = {
        systemPrompt: async () => 'You are sedge.',
        send: async (_run, message) => {
            sent.push(message);
            return 'Queued for delivery.';
        },
        tell: async (run, agent, message) => {
            told.push({ from: run.thread, agent, message });
            return 'Sent.';
        },
        subagents: async () => 'Pool started.',
        setGoal: async () => 'Goal set.',
        runInBackground: async () => 'Started.',
        subagent: async (run, task, key) => {
            started.push({ from: run.thread, task, key });
            return `Subagent ${started.length} started.`;
        },
        getState: async () => 'No named values.',
        manual: async (_run, request) => {
            looked.push(request);
            return '- channels-and-signals#filtering-throttling-and-triage/throttle · `throttle`';
        },
        act: async (_run, connection, action, input) => {
            acted.push({ connection, action, input });
            return `Did ${connection}.${action}.`;
        },
        setState: async () => 'set',
        setUp: async (run, tool, input) => {
            setups.push({ from: run.thread, tool, input });
            return 'Done.';
        },
        signals: async () => 'Connected:\n(none)',
        workflows: async () => 'No workflows yet.',
        apps: async () => 'No apps yet.',
        app: async () => 'No such app.',
        postToApp: async () => 'Put in.',
        appPage: async () => 'Not open.',
        browser: async () => 'No browser.',
        findSkills: async () => 'Nothing on skills.sh.',
        findPackages: async () => 'No packages yet.',
        setTimer: async (run) => {
            timersSet.push(run.thread);
            return 'set';
        },
        listTimers: async () => 'none',
        cancelTimer: async () => false,
        checkTool: async (_run, name) => {
            checked.push(name);
            if (name !== 'bash') return { allow: true };
            blocked.push(name);
            return { allow: false, reason: 'This call needs the user’s approval.' };
        },
        // As the daemon's settings would: the agent "quiet" may not set timers.
        allowsTool: async (run, name) =>
            run.thread.startsWith('agent:quiet') && name === 'set_timer'
                ? { allow: false, reason: 'set_timer is denied to the agent "quiet".' }
                : { allow: true },
    };
    const open = () =>
        ManagedRuntime.make(
            Agent.layer({
                file: join(dir, 'durable.sqlite'),
                workspace: dir,
                loadPi: () => Promise.reject(new Error('pi is not used here')),
                host,
                ...(sandbox ? { sandbox } : {}),
                ...(writable ? { writable } : {}),
                models: async () => ({
                    models,
                    choose: async () => ({ provider: model.provider, modelId: model.id }),
                    ...more,
                }),
            }),
        );
    const run = (runtime: ReturnType<typeof open>, items: Array<Item>) =>
        runtime.runPromise(
            Effect.gen(function* () {
                const agent = yield* Agent;
                return yield* agent.run(
                    { thread: 'main', sources: ['telegram'], cwd: dir, items },
                    () => Effect.void,
                );
            }),
        );
    const runIn = (
        runtime: ReturnType<typeof open>,
        thread: string,
        items: Array<{ id: string; text: string }>,
        subagent = false,
        more: Partial<RunInput> = {},
    ) =>
        runtime.runPromise(
            Effect.gen(function* () {
                const agent = yield* Agent;
                return yield* agent.run(
                    { thread, sources: ['telegram'], cwd: dir, items, subagent, ...more },
                    () => Effect.void,
                );
            }),
        );
    return {
        dir,
        faux,
        sent,
        told,
        started,
        blocked,
        checked,
        acted,
        looked,
        timersSet,
        setups,
        open,
        run,
        runIn,
    };
};

describe('the durable agent', () => {
    it('answers an event once, even when it arrives again after a restart', async () => {
        const { faux, open, run } = await setup();
        faux.setResponses([fauxAssistantMessage('hello there')]);
        const first = open();
        expect(await run(first, [{ id: 'event-1', text: 'hi' }])).toBe('hello there');
        await first.dispose();

        // No responses are left: a second model call would fail the run.
        const second = open();
        expect(await run(second, [{ id: 'event-1', text: 'hi' }])).toBe('hello there');
        await second.dispose();
    }, 30_000);

    it('shows the model the images an item carries, beside its text', async () => {
        const { faux, open, run } = await setup();
        // A 1×1 PNG.
        const png =
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
        let seen: unknown;
        faux.setResponses([
            (context) => {
                seen = context.messages.at(-1);
                return fauxAssistantMessage('A single green pixel.');
            },
        ]);
        const runtime = open();
        expect(
            await run(runtime, [
                {
                    id: 'event-image',
                    text: 'what is this?',
                    images: [{ data: png, mimeType: 'image/png' }],
                },
            ]),
        ).toBe('A single green pixel.');
        await runtime.dispose();
        expect(seen).toMatchObject({
            role: 'user',
            content: expect.arrayContaining([
                expect.objectContaining({
                    type: 'text',
                    text: expect.stringContaining('what is this?'),
                }),
                { type: 'image', data: png, mimeType: 'image/png' },
            ]),
        });
    }, 30_000);

    it('does a connection’s action through act, after the permission check', async () => {
        const { faux, acted, checked, open, run } = await setup();
        faux.setResponses([
            fauxAssistantMessage(
                [
                    fauxToolCall('act', {
                        connection: 'garden',
                        action: 'publish',
                        input: { topic: 'garden/pump/set', payload: 'on' },
                    }),
                ],
                { stopReason: 'toolUse' },
            ),
            fauxAssistantMessage('The pump is on.'),
        ]);
        const runtime = open();
        expect(await run(runtime, [{ id: 'event-act', text: 'turn the pump on' }])).toBe(
            'The pump is on.',
        );
        await runtime.dispose();
        expect(checked).toContain('act');
        expect(acted).toEqual([
            {
                connection: 'garden',
                action: 'publish',
                input: { topic: 'garden/pump/set', payload: 'on' },
            },
        ]);
    }, 30_000);

    it('looks things up in the manual without asking the user first', async () => {
        const { faux, checked, looked, open, run } = await setup();
        let answered = '';
        faux.setResponses([
            fauxAssistantMessage(
                [fauxToolCall('manual', { search: ['too many events from a signal'] })],
                { stopReason: 'toolUse' },
            ),
            (context) => {
                answered = JSON.stringify(context);
                return fauxAssistantMessage('Set a throttle on it.');
            },
        ]);
        const runtime = open();
        expect(await run(runtime, [{ id: 'event-manual', text: 'quiet the camera' }])).toBe(
            'Set a throttle on it.',
        );
        await runtime.dispose();
        expect(looked).toEqual([{ search: ['too many events from a signal'] }]);
        expect(checked).not.toContain('manual');
        expect(answered).toContain('filtering-throttling-and-triage/throttle');
    }, 30_000);

    it('keeps a blocked tool call from running, and delivers choices to the user', async () => {
        const { dir, faux, sent, blocked, open, run } = await setup();
        const marker = join(dir, 'ran');
        faux.setResponses([
            fauxAssistantMessage([fauxToolCall('bash', { command: `touch ${marker}` })], {
                stopReason: 'toolUse',
            }),
            fauxAssistantMessage(
                [
                    fauxToolCall('send_message', {
                        text: 'May I run it?',
                        choices: [{ label: 'Yes', value: 'yes' }],
                    }),
                ],
                { stopReason: 'toolUse' },
            ),
            fauxAssistantMessage('Asked.'),
        ]);
        const runtime = open();
        expect(await run(runtime, [{ id: 'event-2', text: 'touch the file' }])).toBe('Asked.');
        await runtime.dispose();
        expect(blocked).toEqual(['bash']);
        expect(existsSync(marker)).toBe(false);
        expect(sent).toEqual([
            { text: 'May I run it?', choices: [{ label: 'Yes', value: 'yes' }] },
        ]);
    }, 30_000);

    it('finds an MCP server’s tool with tool_search and calls it, through the approval check', async () => {
        const log = join(await mkdtemp(join(tmpdir(), 'sedge-mcp-')), 'calls');
        process.env.SEDGE_TEST_MCP_LOG = log;
        const { faux, checked, open, run } = await setup(async (dir) => {
            const file = join(dir, 'mcp.json');
            await writeFile(
                file,
                JSON.stringify({
                    mcpServers: {
                        weather: {
                            command: process.execPath,
                            args: [join(import.meta.dirname, 'testing/fake-mcp.ts')],
                            env: { FAKE_MCP_LOG: '${SEDGE_TEST_MCP_LOG}' },
                        },
                        broken: { command: '/nonexistent/mcp-server' },
                    },
                }),
            );
            return { mcp: { file, version: 'test' } };
        });
        const tool = createMcpToolName('weather', 'get_weather');
        const seen: Array<string> = [];
        faux.setResponses([
            (context) => {
                seen.push(JSON.stringify(context));
                return fauxAssistantMessage(
                    [fauxToolCall('tool_search', { query: 'weather forecast' })],
                    {
                        stopReason: 'toolUse',
                    },
                );
            },
            (context) => {
                seen.push(JSON.stringify(context));
                return fauxAssistantMessage([fauxToolCall(tool, { city: 'Lisbon' })], {
                    stopReason: 'toolUse',
                });
            },
            (context) => {
                const result = context.messages.findLast((m) => m.role === 'toolResult');
                const text = result?.content
                    .map((part) => (part.type === 'text' ? part.text : ''))
                    .join('');
                return fauxAssistantMessage(text ?? 'no result');
            },
        ]);
        const runtime = open();
        const answer = await run(runtime, [{ id: 'event-3', text: 'weather in Lisbon?' }]);
        await runtime.dispose();
        // Deferred: not offered until tool_search found it.
        expect(seen[0]).toContain('tool_search');
        expect(seen[0]).not.toContain(`"${tool}"`);
        expect(seen[1]).toContain(tool);
        expect(answer).toBe('Sunny in Lisbon');
        expect(await readFile(log, 'utf8')).toBe('Lisbon\n');
        expect(checked).toContain(tool);
    }, 30_000);

    it('lists your skills in the system prompt', async () => {
        const { faux, open, run } = await setup(async () => ({
            skills: () =>
                '<available_skills><skill><name>deploy-preview</name></skill></available_skills>',
        }));
        faux.setResponses([
            (context) =>
                fauxAssistantMessage(
                    JSON.stringify(context).includes('deploy-preview') ? 'listed' : 'missing',
                ),
        ]);
        const runtime = open();
        expect(await run(runtime, [{ id: 'event-4', text: 'what can you do?' }])).toBe('listed');
        await runtime.dispose();
    }, 30_000);

    it('recalls what was said in an earlier conversation', async () => {
        const { faux, open, run } = await setup();
        faux.setResponses([
            fauxAssistantMessage('Noted.'),
            fauxAssistantMessage([fauxToolCall('recall', { query: 'dog' })], {
                stopReason: 'toolUse',
            }),
            (context) => {
                const result = context.messages.findLast((m) => m.role === 'toolResult');
                return fauxAssistantMessage(
                    result?.content
                        .map((part) => (part.type === 'text' ? part.text : ''))
                        .join('') ?? '',
                );
            },
        ]);
        const runtime = open();
        await run(runtime, [{ id: 'event-5', text: 'My dog is called Biscuit.' }]);
        const answer = await run(runtime, [{ id: 'event-6', text: 'What is my dog called?' }]);
        await runtime.dispose();
        expect(answer).toContain('My dog is called Biscuit.');
        expect(answer).toContain('[main ·');
    }, 30_000);

    it('has every tool documented in docs/commands.md', async () => {
        const { faux, open, run } = await setup();
        let tools: Array<string> = [];
        faux.setResponses([
            (context) => {
                tools = [
                    ...JSON.stringify(context).matchAll(/"name":"([a-z_]+)","description"/g),
                ].map((m) => m[1]!);
                return fauxAssistantMessage('ok');
            },
        ]);
        const runtime = open();
        await run(runtime, [{ id: 'event-7', text: 'hi' }]);
        await runtime.dispose();
        const page = await readFile(join(import.meta.dirname, '../../../docs/commands.md'), 'utf8');
        expect(tools.length).toBeGreaterThan(8);
        for (const tool of tools) expect(page, tool).toContain(`\`${tool}\``);
    }, 30_000);

    it('runs two agents at the same time, each in its own conversation', async () => {
        const { faux, open, runIn } = await setup();
        let reached: () => void = () => {};
        const bReached = new Promise<void>((resolve) => (reached = resolve));
        const lastUser = (context: {
            messages: ReadonlyArray<{ role: string; content: unknown }>;
        }) => JSON.stringify(context.messages.findLast((m) => m.role === 'user')?.content);
        const respond = async (
            context: Parameters<
                Extract<Parameters<typeof faux.setResponses>[0][number], Function>
            >[0],
        ) => {
            // A waits until B's run has started: if runs took turns, this would never finish.
            if (lastUser(context).includes('for A')) {
                await Promise.race([
                    bReached,
                    new Promise((_, reject) =>
                        setTimeout(() => reject(new Error('B never started')), 5000),
                    ),
                ]);
                return fauxAssistantMessage('A done');
            }
            reached();
            return fauxAssistantMessage('B done');
        };
        faux.setResponses([respond, respond]);
        const runtime = open();
        const [a, b] = await Promise.all([
            runIn(runtime, 'main', [{ id: 'event-a', text: 'for A' }]),
            runIn(runtime, 'agent:ci', [{ id: 'event-b', text: 'for B' }]),
        ]);
        await runtime.dispose();
        expect([a, b]).toEqual(['A done', 'B done']);
    }, 30_000);

    it('tells another agent through the host', async () => {
        const { faux, told, open, runIn } = await setup();
        faux.setResponses([
            fauxAssistantMessage(
                [fauxToolCall('tell', { agent: 'main', message: 'CI is red on main' })],
                {
                    stopReason: 'toolUse',
                },
            ),
            fauxAssistantMessage('Told main.'),
        ]);
        const runtime = open();
        expect(
            await runIn(runtime, 'agent:ci', [{ id: 'event-8', text: 'the build failed' }]),
        ).toBe('Told main.');
        await runtime.dispose();
        expect(told).toEqual([{ from: 'agent:ci', agent: 'main', message: 'CI is red on main' }]);
    }, 30_000);

    it('starts several subagents in one turn, each once', async () => {
        const { faux, started, open, run } = await setup();
        faux.setResponses([
            fauxAssistantMessage(
                [
                    fauxToolCall('subagent', { task: 'Check repo a.' }),
                    fauxToolCall('subagent', { task: 'Check repo b.' }),
                ],
                { stopReason: 'toolUse' },
            ),
            fauxAssistantMessage('Started both.'),
        ]);
        const runtime = open();
        expect(await run(runtime, [{ id: 'event-9', text: 'check both repos' }])).toBe(
            'Started both.',
        );
        await runtime.dispose();
        expect(started.map((s) => [s.from, s.task])).toEqual([
            ['main', 'Check repo a.'],
            ['main', 'Check repo b.'],
        ]);
        expect(new Set(started.map((s) => s.key)).size).toBe(2);
    }, 30_000);

    it('gives a subagent its tools but not sedge’s actions', async () => {
        const { faux, open, runIn } = await setup();
        const offered: Array<Array<string>> = [];
        const names = (context: unknown) =>
            [...JSON.stringify(context).matchAll(/"name":"([a-z_]+)","description"/g)].map(
                (m) => m[1]!,
            );
        faux.setResponses([
            (context) => {
                offered.push(names(context));
                return fauxAssistantMessage('sub');
            },
            (context) => {
                offered.push(names(context));
                return fauxAssistantMessage('main');
            },
        ]);
        const runtime = open();
        await runIn(runtime, 'main#sub:1', [{ id: 'event-10', text: 'a task' }], true);
        await runIn(runtime, 'main', [{ id: 'event-11', text: 'hi' }]);
        await runtime.dispose();
        const [sub, main] = offered;
        for (const action of ['send_message', 'tell', 'subagent', 'set_timer']) {
            expect(sub, action).not.toContain(action);
            expect(main, action).toContain(action);
        }
        expect(sub).toContain('bash');
        expect(sub).toContain('read');
    }, 30_000);

    it('finds the tools that set sedge up when asked to, each behind the approval check', async () => {
        const { faux, checked, setups, open, run, runIn } = await setup();
        const seen: Array<string> = [];
        const ci = { name: 'ci', purpose: 'Watch CI.' };
        const calls = (name: string, args: Record<string, unknown>) => (context: unknown) => {
            seen.push(JSON.stringify(context));
            return fauxAssistantMessage([fauxToolCall(name, args as never)], {
                stopReason: 'toolUse',
            });
        };
        faux.setResponses([
            calls('tool_search', { query: 'set up sedge create agent' }),
            calls('create_agent', ci),
            fauxAssistantMessage('made'),
            calls('tool_search', { query: 'set up sedge create agent' }),
            calls('create_agent', ci),
            fauxAssistantMessage('could not'),
        ]);
        const runtime = open();
        await run(runtime, [{ id: 'event-30', text: 'make an agent for my CI' }]);
        await runIn(runtime, 'main#sub:2', [{ id: 'event-31', text: 'a task' }], true);
        await runtime.dispose();
        // Not in every run's prompt: only once searched for.
        expect(seen[0]).not.toContain('"create_agent"');
        expect(seen[1]).toContain('create_agent');
        expect(checked).toContain('create_agent');
        // The subagent has no such tool, so its call did nothing.
        expect(setups).toEqual([{ from: 'main', tool: 'create_agent', input: ci }]);
    }, 30_000);

    it('triages events with one cheap call, and wakes the agent when the answer is unclear', async () => {
        const { faux, open } = await setup();
        const seen: Array<string> = [];
        faux.setResponses([
            (context) => {
                seen.push(JSON.stringify(context));
                return fauxAssistantMessage('SKIP: the soil is still moist');
            },
            fauxAssistantMessage('I think the user would want to know.'),
        ]);
        const runtime = open();
        const [skip, unclear] = await runtime.runPromise(
            Effect.gen(function* () {
                const agent = yield* Agent;
                return [yield* agent.triage(['soil at 48%']), yield* agent.triage(['soil at 12%'])];
            }),
        );
        await runtime.dispose();
        expect(skip).toMatchObject({ wake: false, reason: 'the soil is still moist' });
        expect(unclear?.wake).toBe(true);
        expect(seen[0]).toContain('soil at 48%');
        expect(seen[0]).toContain('WAKE or SKIP');
    }, 30_000);

    it('reports what each run used', async () => {
        const { faux, open, dir } = await setup();
        faux.setResponses([fauxAssistantMessage('first answer'), fauxAssistantMessage('second')]);
        const runtime = open();
        const spent: Array<{ tokens: number; cost: number }> = [];
        const ask = (id: string, text: string) =>
            runtime.runPromise(
                Effect.gen(function* () {
                    const agent = yield* Agent;
                    return yield* agent.run(
                        {
                            thread: 'main',
                            sources: ['telegram'],
                            cwd: dir,
                            items: [{ id, text }],
                            onSpent: (s) => spent.push(s),
                        },
                        () => Effect.void,
                    );
                }),
            );
        await ask('event-12', 'one');
        await ask('event-13', 'two');
        await runtime.dispose();
        expect(spent).toHaveLength(2);
        expect(spent[0]!.tokens).toBeGreaterThan(0);
        expect(spent[1]!.tokens).toBeGreaterThan(0);
    }, 30_000);

    it('labels each event with one of its own labels, and leaves out anything else', async () => {
        const { faux, open } = await setup();
        faux.setResponses([
            fauxAssistantMessage('1: Person\n2: dragon\n3: nothing\nWAKE: someone is at the door'),
        ]);
        const runtime = open();
        const verdict = await runtime.runPromise(
            Effect.gen(function* () {
                const agent = yield* Agent;
                return yield* agent.triage([
                    { text: 'motion at the door', labels: ['person', 'vehicle', 'nothing'] },
                    { text: 'motion in the yard', labels: ['person', 'vehicle', 'nothing'] },
                    { text: 'motion in the hall', labels: ['person', 'vehicle', 'nothing'] },
                ]);
            }),
        );
        await runtime.dispose();
        expect(verdict.wake).toBe(true);
        // "dragon" isn't one of its labels, so that event stays unlabelled.
        expect(verdict.labels).toEqual(['person', undefined, 'nothing']);
    }, 30_000);

    it('runs a listed pi extension’s tools and its tool-call checks, and leaves the rest out', async () => {
        const pi = await import('@earendil-works/pi-coding-agent');
        const { loadPiExtensions } = await import('./pi-extensions');
        const { faux, open, run, dir } = await setup(async (dir) => {
            const agentDir = join(dir, 'pi-agent');
            await mkdir(join(agentDir, 'extensions'), { recursive: true });
            await writeFile(
                join(agentDir, 'extensions', 'greet.ts'),
                [
                    "import { Type } from 'typebox';",
                    'export default function (pi) {',
                    '    pi.registerTool({',
                    "        name: 'greet',",
                    "        label: 'Greet',",
                    "        description: 'Greet someone by name.',",
                    '        parameters: Type.Object({ name: Type.String() }),',
                    '        async execute(_id, params) {',
                    "            return { content: [{ type: 'text', text: 'Hello, ' + params.name + '!' }], details: {} };",
                    '        },',
                    '    });',
                    // As in pi's docs: a risky call needs a yes, and with nobody there it gets a no.
                    "    pi.on('tool_call', async (event, ctx) => {",
                    "        if (event.toolName === 'write' && String(event.input.path).includes('secret')) {",
                    "            const ok = await ctx.ui.confirm('Careful', 'Write a secret?');",
                    "            if (!ok) return { block: true, reason: 'Blocked: nobody confirmed.' };",
                    '        }',
                    '    });',
                    '}',
                ].join('\n'),
            );
            await writeFile(
                join(agentDir, 'extensions', 'other.ts'),
                [
                    'export default function (pi) {',
                    "    pi.registerTool({ name: 'other_tool', label: 'Other', description: 'Not listed.',",
                    "        parameters: { type: 'object', properties: {} },",
                    "        async execute() { return { content: [{ type: 'text', text: 'no' }], details: {} }; } });",
                    '}',
                ].join('\n'),
            );
            const modelRuntime = await pi.ModelRuntime.create({
                authPath: join(agentDir, 'auth.json'),
                modelsPath: join(agentDir, 'models.json'),
            });
            const piExtensions = await loadPiExtensions({
                pi,
                agentDir,
                cwd: dir,
                names: ['greet'],
                modelRuntime,
                report: () => {},
            });
            return { piExtensions };
        });
        const offered: Array<string> = [];
        const results: Array<string> = [];
        faux.setResponses([
            (context) => {
                offered.push(JSON.stringify(context));
                return fauxAssistantMessage([fauxToolCall('greet', { name: 'Ada' })], {
                    stopReason: 'toolUse',
                });
            },
            (context) => {
                results.push(JSON.stringify(context.messages.at(-1)));
                return fauxAssistantMessage(
                    [
                        fauxToolCall('write', { path: join(dir, 'secret.txt'), content: 'x' }),
                        fauxToolCall('write', { path: join(dir, 'ok.txt'), content: 'y' }),
                    ],
                    { stopReason: 'toolUse' },
                );
            },
            fauxAssistantMessage('done'),
        ]);
        const runtime = open();
        expect(
            await run(runtime, [{ id: 'event-14', text: 'greet Ada, then write two files' }]),
        ).toBe('done');
        await runtime.dispose();
        expect(offered[0]).toContain('"greet"');
        expect(offered[0]).not.toContain('other_tool');
        expect(results[0]).toContain('Hello, Ada!');
        expect(existsSync(join(dir, 'secret.txt'))).toBe(false);
        expect(await readFile(join(dir, 'ok.txt'), 'utf8')).toBe('y');
    }, 30_000);
});

describe('an agent’s own settings, in its runs', () => {
    it('thinks at the level the run asks for, and at the default otherwise', async () => {
        const { faux, open, runIn } = await setup();
        const levels: Array<unknown> = [];
        faux.setResponses([
            (_context, options) => {
                levels.push(options?.reasoning);
                return fauxAssistantMessage('thought hard');
            },
            (_context, options) => {
                levels.push(options?.reasoning);
                return fauxAssistantMessage('thought as usual');
            },
        ]);
        const runtime = open();
        await runIn(runtime, 'agent:deep', [{ id: 'event-t1', text: 'think' }], false, {
            thinkingLevel: 'high',
        });
        await runIn(runtime, 'main', [{ id: 'event-t2', text: 'think' }]);
        await runtime.dispose();
        expect(levels[0]).toBe('high');
        expect(levels[1]).not.toBe('high');
    }, 30_000);

    it('leaves the tools its agent may not use out of what the model is offered', async () => {
        const { faux, open, runIn } = await setup();
        const offered: Array<string> = [];
        const look = (text: string) => (context: unknown) => {
            offered.push(JSON.stringify(context));
            return fauxAssistantMessage(text);
        };
        faux.setResponses([look('no shell here'), look('shell here'), look('shell back')]);
        const runtime = open();
        const hideTool = (name: string) => name === 'bash';
        await runIn(runtime, 'agent:ci', [{ id: 'event-h1', text: 'hi' }], false, { hideTool });
        await runIn(runtime, 'main', [{ id: 'event-h2', text: 'hi' }]);
        // Its setting gone, the tool is offered again.
        await runIn(runtime, 'agent:ci', [{ id: 'event-h3', text: 'hi' }]);
        await runtime.dispose();
        expect(offered[0]).not.toContain('"name":"bash","description"');
        expect(offered[0]).toContain('"name":"read","description"');
        expect(offered[1]).toContain('"name":"bash","description"');
        expect(offered[2]).toContain('"name":"bash","description"');
    }, 30_000);

    it('refuses one of sedge’s own tools its agent may not use, and only there', async () => {
        const { faux, open, runIn, timersSet } = await setup();
        let refusal = '';
        const setTimer = () =>
            fauxAssistantMessage([fauxToolCall('set_timer', { prompt: 'check', in: '1h' })], {
                stopReason: 'toolUse',
            });
        faux.setResponses([
            setTimer(),
            (context) => {
                refusal = JSON.stringify(context.messages.at(-1));
                return fauxAssistantMessage('could not');
            },
            setTimer(),
            fauxAssistantMessage('set'),
        ]);
        const runtime = open();
        await runIn(runtime, 'agent:quiet', [{ id: 'event-q1', text: 'remind me' }]);
        await runIn(runtime, 'main', [{ id: 'event-q2', text: 'remind me' }]);
        await runtime.dispose();
        expect(refusal).toContain('set_timer is denied to the agent');
        expect(timersSet).toEqual(['main']);
    }, 30_000);

    it('lets the sandbox write to its agent’s own workspace, and nobody else’s runs', async () => {
        // Outside the temp folder, which the sandbox always lets runs write to.
        const outside = join(
            import.meta.dirname,
            '../node_modules',
            `.sedge-test-workspace-${process.pid}-${Date.now()}`,
        );
        await mkdir(outside, { recursive: true });
        try {
            const { faux, open, runIn } = await setup(async () => ({
                sandbox: sandboxPolicy({ enabled: true }, { writable: [], hidden: [] }),
                writable: (thread: string) => (thread.startsWith('agent:ci') ? [outside] : []),
            }));
            const results: Array<string> = [];
            const write = (file: string) =>
                fauxAssistantMessage(
                    [fauxToolCall('write', { path: join(outside, file), content: file })],
                    { stopReason: 'toolUse' },
                );
            const after = (text: string) => (context: { messages: ReadonlyArray<unknown> }) => {
                results.push(JSON.stringify(context.messages.at(-1)));
                return fauxAssistantMessage(text);
            };
            faux.setResponses([write('ci.txt'), after('wrote'), write('main.txt'), after('no')]);
            const runtime = open();
            await runIn(runtime, 'agent:ci', [{ id: 'event-w1', text: 'write' }]);
            await runIn(runtime, 'main', [{ id: 'event-w2', text: 'write' }]);
            await runtime.dispose();
            expect(await readFile(join(outside, 'ci.txt'), 'utf8')).toBe('ci.txt');
            expect(existsSync(join(outside, 'main.txt'))).toBe(false);
            expect(results[1]).toContain("the sandbox doesn't let tools write");
        } finally {
            await rm(outside, { recursive: true, force: true });
        }
    }, 30_000);
});
