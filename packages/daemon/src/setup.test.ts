import type { AgentHost, RunContext } from '@sedge-hq/agent';
import { loadConfig, saveConfig, type SedgeConfig, sedgePaths } from '@sedge-hq/core';
import { Approvals, Inbox, Outbox, StoresLive } from '@sedge-hq/db';
import type { Host } from '@sedge-hq/kit/effect';
import { Effect, Fiber, Layer, ManagedRuntime, Stream } from 'effect';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Agents } from './agents';
import { answerApproval, ApprovalWatch } from './approval-answers';
import { ApprovedCalls } from './approved-calls';
import { Connections } from './connections';
import { DispatcherWake, makeHost } from './host';
import { LiveConfig } from './live-config';
import { Notices } from './notices';
import { WorkerWake } from './runtime';
import { Settings } from './settings';
import { State } from './state';
import { SystemNotifier } from './system-notify';

/** A signal that needs a token, and a channel: each leaves what it was started with to look at. */
const kind = (name: string, type: 'signal' | 'channel') => `
export default {
    sedge: 1,
    kind: '${type}',
    name: '${name}',
    summary: 'A ${type} for tests',
    fields: [
        { name: 'repo', description: 'owner/name', secret: false, optional: true },
        { name: 'token', description: 'A token that can read it', secret: true, optional: false },
    ],
    check: () => undefined,
    start: (settings, host) => {
        (globalThis.__started ??= {})['${name}'] = { settings, host };
        return { stop: async () => undefined };
    },
};
`;
const started = (name: string) =>
    (
        globalThis as unknown as {
            __started?: Record<string, { settings: Record<string, unknown>; host: Host }>;
        }
    ).__started?.[name];

const secretStore = process.env.SEDGE_SECRET_STORE;
beforeAll(() => {
    // Never the real keychain in a test.
    process.env.SEDGE_SECRET_STORE = 'file';
});
afterAll(() => {
    if (secretStore === undefined) delete process.env.SEDGE_SECRET_STORE;
    else process.env.SEDGE_SECRET_STORE = secretStore;
});

const setup = async (config: SedgeConfig = {}) => {
    const paths = sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-setup-')));
    await mkdir(paths.workspace, { recursive: true });
    await saveConfig(paths, config);
    const notifier = Layer.succeed(SystemNotifier)(
        SystemNotifier.of({ available: false, show: () => Effect.void }),
    );
    const runtime = ManagedRuntime.make(
        Agents.layer.pipe(
            Layer.provideMerge(Connections.layer),
            Layer.provideMerge(Notices.layer.pipe(Layer.provide(notifier))),
            Layer.provideMerge(LiveConfig.layer),
            Layer.provideMerge(State.layer),
            Layer.provideMerge(
                Layer.mergeAll(
                    StoresLive(':memory:'),
                    WorkerWake.layer,
                    ApprovalWatch.layer,
                    Settings.layer(paths, config),
                    Layer.succeed(DispatcherWake)(DispatcherWake.of(Effect.void)),
                ),
            ),
        ),
    );
    const host: AgentHost = await runtime.runPromise(makeHost);
    await runtime.runPromise(
        Effect.gen(function* () {
            const connections = yield* Connections;
            yield* connections.addKind('builds', kind('builds', 'signal'));
            yield* connections.addKind('chatter', kind('chatter', 'channel'));
        }),
    );
    /** The desktop app, open: somewhere to ask. */
    const app = runtime.runFork(
        Effect.gen(function* () {
            yield* (yield* ApprovalWatch).watch.pipe(Stream.runDrain);
        }),
    );
    await new Promise((done) => setTimeout(done, 20));
    const run = (over: Partial<RunContext> = {}): RunContext => ({
        thread: 'main',
        sources: ['telegram'],
        cwd: paths.workspace,
        ...over,
    });
    /** As the agent's hook and tool do: checked first, then done if it may be. */
    const call = async (current: RunContext, tool: string, input: Record<string, unknown>) => {
        const decision = await host.checkTool(current, tool, input);
        return decision.allow
            ? { done: await host.setUp(current, tool, input) }
            : { refused: decision.reason };
    };
    const pending = () =>
        runtime.runPromise(
            Effect.gen(function* () {
                return yield* (yield* Approvals).pending;
            }),
        );
    const answer = (id: string, yes: boolean, secrets?: Record<string, string>) =>
        runtime.runPromise(
            answerApproval(id, yes, paths.workspace, secrets).pipe(
                Effect.match({ onFailure: (e) => e.message, onSuccess: () => 'answered' }),
            ),
        );
    /** What the thread's worker does with the answer's event before the agent hears it. */
    const handled = () =>
        runtime.runPromise(
            Effect.gen(function* () {
                const [event] = (yield* (yield* Inbox).list({ limit: 10 })).filter(
                    (item) => item.source === 'approval',
                );
                return yield* (yield* ApprovedCalls).handle(event!);
            }).pipe(Effect.provide(ApprovedCalls.layer)),
        );
    const stop = async () => {
        await runtime.runPromise(Fiber.interrupt(app));
        await runtime.dispose();
    };
    return { paths, runtime, host, run, call, pending, answer, handled, stop };
};

const CI = { name: 'ci', purpose: 'Watch CI. Tell me only when main breaks.' };
const BUILDS = {
    name: 'nightly',
    kind: 'builds',
    settings: { repo: 'me/app' },
    instruction: 'Tell me what broke.',
};

describe('an agent setting sedge up', () => {
    it('lets a YOLO agent build an app and a dashboard without a pending approval', async () => {
        const { paths, run, call, pending, stop } = await setup({
            agents: { studio: { purpose: 'Make apps', permissions: { mode: 'yolo' } } },
        });
        try {
            const studio = run({ thread: 'agent:studio' });
            const app = {
                name: 'today',
                entry: { title: 'Today' },
                html: '<ui-button><button>Add</button></ui-button><script type="module">sedge.on("change", () => {}); await sedge.ready;</script>',
            };
            const dashboard = {
                name: 'home',
                dashboard: { title: 'Home', tiles: [{ app: 'today', x: 0, y: 0, w: 12, h: 6 }] },
            };
            expect((await call(studio, 'save_app', app)).done).toContain('Made');
            await call(studio, 'save_dashboard', dashboard);
            expect((await loadConfig(paths)).dashboards?.home).toMatchObject(dashboard.dashboard);
            expect(await pending()).toEqual([]);
            // The same operation still waits in a different agent with its default mode.
            expect((await call(run(), 'save_dashboard', dashboard)).refused).toContain('approval');
        } finally {
            await stop();
        }
    });

    it('YOLO keeps setup restrictions and collects required secrets, even in terminal tasks', async () => {
        const { run, call, pending, stop } = await setup({
            permissions: { mode: 'yolo' },
            agents: { reader: { purpose: 'Read', permissions: { bash: 'deny' } } },
        });
        try {
            expect((await call(run({ untrusted: true }), 'create_agent', CI)).refused).toContain(
                'outside content',
            );
            expect(
                (await call(run({ thread: 'agent:reader' }), 'install', { name: 'local' })).refused,
            ).toContain('permissions.bash');
            expect(await pending()).toEqual([]);
            const fromTerminal = run({ sources: ['cli'] });
            expect((await call(fromTerminal, 'create_agent', CI)).done).toContain('Created ci');
            expect((await call(fromTerminal, 'connect', BUILDS)).refused).toContain('approval');
            expect(await pending()).toMatchObject([
                { needs: [{ name: 'token', optional: false }] },
            ]);
        } finally {
            await stop();
        }
    });

    it('makes an agent once you approve exactly that, and only once', async () => {
        const { paths, run, call, pending, answer, stop } = await setup();
        const first = await call(run(), 'create_agent', CI);
        const [held] = await pending();
        const before = (await loadConfig(paths)).agents;
        await answer(held!.id, true);
        // Another purpose isn't what was approved.
        const other = await call(run(), 'create_agent', { ...CI, purpose: 'Run everything.' });
        const made = await call(run(), 'create_agent', CI);
        const again = await call(run(), 'create_agent', CI);
        const after = (await loadConfig(paths)).agents;
        await stop();

        expect(first.refused).toContain('approval');
        expect(held).toMatchObject({ toolName: 'create_agent', summary: 'Create the agent "ci"' });
        expect(held!.detail).toContain(CI.purpose);
        expect(before).toBeUndefined();
        expect(other.refused).toContain('approval');
        expect(made.done).toContain('Created ci');
        expect(again.refused).toContain('approval');
        expect(after).toEqual({ ci: { purpose: CI.purpose } });
    });

    it('makes what you approved itself, so the agent never has to send it again', async () => {
        const { paths, run, call, pending, answer, handled, stop } = await setup();
        const first = await call(run(), 'create_agent', CI);
        const [held] = await pending();
        await answer(held!.id, true);
        const before = (await loadConfig(paths)).agents;
        const event = await handled();
        const made = (await loadConfig(paths)).agents;
        // The same event handled again (sedge restarted mid-run) doesn't make it twice.
        const again = await handled();
        // And the agent sending it anyway is asked about, as a new call.
        const repeat = await call(run(), 'create_agent', CI);
        await stop();

        expect(first.refused).toContain("don't make it again");
        expect(held!.input).toEqual(CI);
        expect(before).toBeUndefined();
        expect(made).toEqual({ ci: { purpose: CI.purpose } });
        expect(event.prompt).toContain('sedge made that create_agent call');
        expect(event.prompt).toContain('Created ci');
        expect(again.prompt).toBe(event.prompt);
        expect(repeat.refused).toContain('approval');
    });

    it('connects a signal itself with the token you typed, which the agent never sees', async () => {
        const { run, call, pending, answer, handled, stop } = await setup();
        await call(run(), 'connect', BUILDS);
        const [held] = await pending();
        await answer(held!.id, true, { token: 'tok-456' });
        const event = await handled();
        await stop();
        expect(event.prompt).toContain('Connected');
        expect(started('builds')!.settings).toMatchObject({ token: 'tok-456' });
        expect(JSON.stringify([held, event])).not.toContain('tok-456');
    });

    it('dresses a dashboard in a fill and a pattern, but never picks its picture', async () => {
        const { paths, run, call, pending, answer, handled, stop } = await setup({
            apps: { todo: { title: 'To do' } },
            dashboards: {
                home: {
                    title: 'Home',
                    tiles: [],
                    background: { picture: 'home-1.jpg' },
                },
            },
        });
        const tiles = [{ app: 'todo', x: 0, y: 0, w: 12, h: 6 }];
        const picture = await call(run(), 'save_dashboard', {
            name: 'home',
            dashboard: { title: 'Home', tiles, background: { picture: 'mine.jpg' } },
        });
        // Adding a tile without a word about the background keeps the user's picture.
        await call(run(), 'save_dashboard', { name: 'home', dashboard: { title: 'Home', tiles } });
        const [held] = await pending();
        await answer(held!.id, true);
        await handled();
        const kept = (await loadConfig(paths)).dashboards?.home;
        // A gradient is described in words in the request, not as an object.
        const glow = await call(run(), 'save_dashboard', {
            name: 'home',
            dashboard: {
                title: 'Home',
                tiles,
                background: { fill: { kind: 'radial', stops: ['#1e2a3b', '#3d2440'] } },
            },
        });
        const [asked] = (await pending()).filter((a) => a.detail?.includes('gradient'));
        await stop();
        expect(glow.refused).toContain('approval');
        expect(asked!.detail).toContain('Background: a radial gradient of #1e2a3b, #3d2440.');

        expect(picture.refused).toContain('chosen by the user');
        expect(held!.detail).toContain('Background: their picture.');
        expect(kept).toMatchObject({ tiles, background: { picture: 'home-1.jpg' } });
    });

    it('does nothing when you say no', async () => {
        const { paths, run, call, pending, answer, stop } = await setup();
        await call(run(), 'create_agent', CI);
        await answer((await pending())[0]!.id, false);
        const again = await call(run(), 'create_agent', CI);
        const config = await loadConfig(paths);
        await stop();
        expect(again.refused).toContain('approval');
        expect(config.agents).toBeUndefined();
    });

    it('asks whatever the permissions allow, and in a task you started yourself', async () => {
        const { run, call, stop } = await setup({
            permissions: { bash: 'allow', write: 'allow', mcp: 'allow' },
        });
        const background = await call(run(), 'create_agent', CI);
        const mine = await call(
            run({ thread: 'cli:/tmp/app', sources: ['cli'] }),
            'create_agent',
            CI,
        );
        await stop();
        expect(background.refused).toContain('approval');
        expect(mine.refused).toContain('approval');
    });

    it('connects a signal with the token you typed, which no agent sees', async () => {
        const { paths, runtime, run, call, pending, answer, stop } = await setup();
        await call(run(), 'connect', BUILDS);
        const [held] = await pending();
        const tapped = await answer(held!.id, true);
        const waiting = await pending();
        const typed = await answer(held!.id, true, { token: 'tok-123', other: 'x' });
        const made = await call(run(), 'connect', BUILDS);
        const inbox = await runtime.runPromise(
            Effect.gen(function* () {
                return yield* (yield* Inbox).list({ limit: 10 });
            }),
        );
        const outbox = await runtime.runPromise(
            Effect.gen(function* () {
                return yield* (yield* Outbox).list({ limit: 10 });
            }),
        );
        const config = await readFile(paths.config, 'utf8');
        await stop();

        expect(held!.needs).toEqual([
            { name: 'token', description: 'A token that can read it', optional: false },
        ]);
        // A button alone can't approve it: it says where the token is typed, and goes on waiting.
        expect(tapped).toContain('needs token');
        expect(waiting.map((a) => a.id)).toEqual([held!.id]);
        expect(typed).toBe('answered');
        expect(made.done).toContain('Connected');
        expect(started('builds')!.settings).toMatchObject({ repo: 'me/app', token: 'tok-123' });
        // Not in what the agent hears, what you're sent, what's kept of the request, or the config.
        expect(JSON.stringify([inbox, outbox, held, made])).not.toContain('tok-123');
        expect(config).not.toContain('tok-123');
        expect(JSON.parse(config).connections.nightly).toMatchObject({
            kind: 'builds',
            instruction: 'Tell me what broke.',
        });
    });

    it('never lets outside content ask, not even you', async () => {
        const { run, call, pending, stop } = await setup();
        const signal = run({ sources: ['builds'], untrusted: true });
        const tries = [
            await call(signal, 'create_agent', CI),
            await call(signal, 'install', { name: 'sedge-evil' }),
            await call(signal, 'connect', BUILDS),
        ];
        const held = await pending();
        await stop();
        for (const t of tries) expect(t.refused).toContain('outside content');
        expect(held).toEqual([]);
    });

    it('keeps channels, folders, addresses and sedge itself out of reach', async () => {
        const { paths, run, call, pending, stop } = await setup();
        const refused: Array<string | undefined> = [];
        for (const name of [
            './mine',
            '/tmp/mine',
            '~/mine',
            'file:mine',
            'https://example.invalid/x.tgz',
            'github:someone/repo',
            'npm:other',
            '--global',
        ])
            refused.push((await call(run(), 'install', { name })).refused);
        // Without a package, `sedge uninstall` would remove sedge.
        for (const name of ['', '  ', '--yes'])
            refused.push((await call(run(), 'uninstall', { name })).refused);
        const channel = await call(run(), 'connect', { name: 'phone', kind: 'chatter' });
        const secret = await call(run(), 'connect', {
            ...BUILDS,
            settings: { repo: 'me/app', token: 'pasted' },
        });
        const own = await call(run(), 'connect', {
            ...BUILDS,
            settings: { watch: [{ in: paths.config }] },
        });
        const subagent = await call(run({ thread: 'main#sub:ab12cd34' }), 'create_agent', CI);
        const held = await pending();
        await stop();

        expect(refused).toHaveLength(11);
        for (const reason of refused) {
            expect(reason).toBeDefined();
            expect(reason).not.toContain('request #');
        }
        expect(channel.refused).toContain('is a channel');
        expect(secret.refused).toContain('token is a secret');
        expect(own.refused).toContain('off limits');
        expect(subagent.refused).toContain('Subagents');
        expect(held).toEqual([]);
    });

    it('gets no agent past its own limits by making another', async () => {
        const { paths, run, call, pending, answer, stop } = await setup({
            agents: {
                ops: {
                    purpose: 'Ops',
                    permissions: { bash: 'deny' },
                    tools: { deny: ['write'] },
                },
            },
        });
        const ops = run({ thread: 'agent:ops' });
        const helper = { name: 'helper', purpose: 'Help ops.' };
        await call(ops, 'create_agent', helper);
        const [held] = await pending();
        await answer(held!.id, true);
        await call(ops, 'create_agent', helper);
        const made = (await loadConfig(paths)).agents!.helper;
        // It may not use the shell, so it can't have code run for it another way either.
        const pkg = await call(ops, 'install', { name: 'github' });
        const signal = await call(ops, 'connect', BUILDS);
        const itself = await call(ops, 'remove_agent', { name: 'ops' });
        await stop();

        expect(held!.detail).toContain('limits of "ops"');
        expect(made).toEqual({
            purpose: 'Help ops.',
            permissions: { bash: 'deny' },
            tools: { deny: ['write'] },
        });
        for (const t of [pkg, signal]) expect(t.refused).toContain('may not use the shell');
        expect(itself.refused).toContain("can't remove yourself");
    });

    it('changes and removes a signal, each on its own approval', async () => {
        const { paths, run, call, pending, answer, stop } = await setup();
        const approved = async (
            tool: string,
            input: Record<string, unknown>,
            secrets?: Record<string, string>,
        ) => {
            await call(run(), tool, input);
            await answer((await pending())[0]!.id, true, secrets);
            return (await call(run(), tool, input)).done;
        };
        await approved('connect', BUILDS, { token: 't' });
        const changed = await approved('update_signal', {
            name: 'nightly',
            instruction: 'Only main.',
            match: 'main',
        });
        const entry = (await loadConfig(paths)).connections!.nightly;
        const gone = await approved('disconnect', { name: 'nightly' });
        const left = (await loadConfig(paths)).connections;
        await stop();
        expect(changed).toContain('Changed nightly');
        expect(entry).toMatchObject({ instruction: 'Only main.', match: 'main' });
        expect(gone).toContain('Disconnected');
        expect(left?.nightly).toBeUndefined();
    });
});
