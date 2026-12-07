import { Agent } from '@sedge-hq/agent';
import {
    type AppEntry,
    saveConfig,
    type SedgeConfig,
    sedgePaths,
    type Workflow,
} from '@sedge-hq/core';
import { AppRecords, Inbox, Outbox, StoresLive, WorkflowRuns } from '@sedge-hq/db';
import { AgentRunError, AppSnapshotInfo } from '@sedge-hq/protocol';
import { Effect, Fiber, Layer, ManagedRuntime, Schema, Stream } from 'effect';
import { mkdir, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppChanges, PageBridge } from './app-changes';
import { ApprovalWatch } from './approval-answers';
import { Apps } from './apps';
import { Connections } from './connections';
import { DispatcherLive } from './dispatcher';
import { DispatcherWake } from './host';
import { LiveConfig } from './live-config';
import { Notices } from './notices';
import { WorkerWake } from './runtime';
import { Settings } from './settings';
import { State } from './state';
import { SystemNotifier } from './system-notify';
import { Workflows, WorkflowWake } from './workflows';

const secretStore = process.env.SEDGE_SECRET_STORE;
beforeAll(() => {
    process.env.SEDGE_SECRET_STORE = 'file';
});
afterAll(() => {
    if (secretStore === undefined) delete process.env.SEDGE_SECRET_STORE;
    else process.env.SEDGE_SECRET_STORE = secretStore;
});

const PAGE = `<ui-button><button>Add</button></ui-button>
<script type="module">sedge.on('change', () => undefined); await sedge.ready;</script>`;

/** Apps, the workflow engine and the dispatcher over real stores, with a stand-in MCP server. */
const setup = async (config: SedgeConfig) => {
    const paths = sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-apps-')));
    await mkdir(paths.workspace, { recursive: true });
    await saveConfig(paths, config);
    const calls: Array<{ server: string; tool: string; args: unknown }> = [];
    const agent = Agent.of({
        mcp: {
            servers: Effect.succeed([]),
            tools: () => Effect.succeed([]),
            call: (server: string, tool: string, args: unknown) =>
                Effect.sync(() => {
                    calls.push({ server, tool, args });
                    return {
                        text: JSON.stringify({ open: 3 + calls.length }),
                        isError: false,
                    };
                }),
            read: () => Effect.fail(new AgentRunError({ message: 'none' })),
        },
    } as never);
    const notifier = Layer.succeed(SystemNotifier)(
        SystemNotifier.of({ available: false, show: () => Effect.void }),
    );
    const runtime = ManagedRuntime.make(
        Apps.layer.pipe(
            Layer.provideMerge(Workflows.layer),
            Layer.provideMerge(DispatcherLive),
            Layer.provideMerge(Connections.layer),
            Layer.provideMerge(Notices.layer.pipe(Layer.provide(notifier))),
            Layer.provideMerge(LiveConfig.layer),
            Layer.provideMerge(State.layer),
            Layer.provideMerge(
                Layer.mergeAll(
                    StoresLive(':memory:'),
                    WorkerWake.layer,
                    ApprovalWatch.layer,
                    WorkflowWake.layer,
                    AppChanges.layer,
                    PageBridge.layer,
                    Settings.layer(paths, config),
                    Layer.succeed(Agent)(agent),
                ),
            ),
        ),
    );
    const run = <A, E>(effect: Effect.Effect<A, E, any>) =>
        runtime.runPromise(effect as never) as Promise<A>;
    const until = async (check: () => Promise<boolean>, tries = 300) => {
        for (let i = 0; i < tries; i++) {
            if (await check()) return;
            await Bun.sleep(25);
        }
        throw new Error('timed out');
    };
    const apps = <A>(use: (apps: Apps['Service']) => Effect.Effect<A, any, any>) =>
        run(Effect.flatMap(Apps, use));
    const told = async () =>
        (await run(Effect.flatMap(Outbox, (o) => o.list({ thread: 'main', limit: 20 })))).map(
            (m) => m.text,
        );
    const records = (app: string) => run(Effect.flatMap(AppRecords, (r) => r.list(app)));
    const latest = async (workflow: string) =>
        (await run(Effect.flatMap(WorkflowRuns, (r) => r.recent(workflow, 5))))[0];
    return { paths, run, until, apps, told, records, latest, calls, runtime };
};

const todo: AppEntry = { title: 'To do', signal: {} };

describe('apps', () => {
    it('keeps a page and its entry, and refuses an entry that is wrong', async () => {
        const t = await setup({});
        await t.apps((a) => a.save('todo', todo, PAGE));
        const read = await t.apps((a) => a.read('todo'));
        expect(read.html).toBe(PAGE);
        expect((await t.apps((a) => a.list))[0]).toMatchObject({
            name: 'todo',
            records: 0,
            problems: [],
        });
        await expect(
            t.apps((a) =>
                a.save(
                    'board',
                    {
                        title: 'Board',
                        sidebar: false,
                        sources: [
                            { id: 'q', kind: 'mcp', server: 'gh', tool: 'list', every: 'often' },
                        ],
                    },
                    PAGE,
                ),
            ),
        ).rejects.toThrow(/isn't how often/);
        await expect(t.apps((a) => a.save('Bad Name', todo, PAGE))).rejects.toThrow(/isn't a name/);
        // A page with a form and no script does nothing: refused before anyone is asked, with why.
        const stub =
            '<form><input id="title" placeholder="Book title"><button type="submit">Add</button></form><ul id="list"></ul>';
        await expect(t.apps((a) => a.save('stub', todo, stub))).rejects.toThrow(/no <script>/);
        // A page may load from the web (a library from a CDN).
        expect(
            (
                await t.apps((a) =>
                    a.save(
                        'online',
                        todo,
                        `${PAGE}<script src="https://cdn.example/x.js"></script>`,
                    ),
                )
            ).name,
        ).toBe('online');
        // A method the bridge doesn't have is named, with the ones it does have.
        const madeUp = `<ui-button><button>Add</button></ui-button>
<script type="module">await sedge.ready; sedge.save('books', { title: 'x' });</script>`;
        await expect(t.apps((a) => a.save('made-up', todo, madeUp))).rejects.toThrow(
            /no sedge\.save: it has .*put, remove/,
        );
        // sedge.ready is a promise: calling it throws on the page, so it's caught here.
        await expect(
            t.apps((a) =>
                a.save('called', todo, PAGE.replace('await sedge.ready', 'await sedge.ready()')),
            ),
        ).rejects.toThrow(/sedge\.ready is a value, not a function/);
        // A placeholder for the code it meant to keep, and a page that draws nothing: both refused.
        await expect(
            t.apps((a) =>
                a.save(
                    'cut',
                    todo,
                    '<style>... (existing style) ...</style><div class="board" id="board"></div>',
                ),
            ),
        ).rejects.toThrow(/placeholder.*send all of it/);
        await expect(
            t.apps((a) => a.save('blank', todo, '<div id="board"></div>')),
        ).rejects.toThrow(/shows nothing/);
        // What a model brought from elsewhere: a framework's attributes, onclick into a module,
        // a function read as an object, a name where put takes { id }. Each named, so it's fixed.
        const borrowed = `<form @submit="add"><button onclick="add()">Add</button></form>
<script type="module">await sedge.ready; const b = sedge.records.books; sedge.put({ title: 'x' }, 'books');</script>`;
        const refusal = await t
            .apps((a) => a.save('borrowed', todo, borrowed))
            .then(
                () => '',
                (e: Error) => e.message,
            );
        expect(refusal).toMatch(/framework/);
        expect(refusal).toMatch(/addEventListener/);
        expect(refusal).toMatch(/sedge\.records is a function/);
        expect(refusal).toMatch(/second argument is \{ id \}/);
        await t.runtime.dispose();
    });

    it("turns a change on an app's page into an event the workflow starting from it takes", async () => {
        const flow: Workflow = {
            nodes: {
                start: { type: 'start', signal: 'app:todo' },
                tell: {
                    type: 'notify',
                    text: 'You {{event.details.change}} {{event.details.record.title}}',
                },
            },
            edges: [{ from: 'start', to: 'tell' }],
        };
        const t = await setup({ apps: { todo }, workflows: { added: flow } });
        await t.apps((a) => a.save('todo', todo, PAGE));
        await t.apps((a) => a.call('todo', 'put', { data: { title: 'Buy milk', status: 'todo' } }));
        await t.until(async () => (await t.told()).includes('You added Buy milk'));
        const [card] = await t.records('todo');
        await t.apps((a) =>
            a.call('todo', 'put', { id: card!.id, data: { status: 'done' }, merge: true }),
        );
        await t.until(async () => (await t.told()).includes('You changed Buy milk'));
        // Merged: the title it had is kept.
        expect((await t.records('todo'))[0]!.data).toEqual({ title: 'Buy milk', status: 'done' });
        await t.runtime.dispose();
    });

    it('starts what a drag to Doing starts when sedge moves the card instead, and says who moved it', async () => {
        const flow: Workflow = {
            nodes: {
                start: { type: 'start', signal: 'app:todo' },
                entered: {
                    type: 'filter',
                    when: 'change = changed and record.status = doing and before.status != doing',
                },
                tell: {
                    type: 'notify',
                    text: 'Working on {{event.details.record.title}}, moved by {{event.details.by.kind}}',
                },
            },
            edges: [
                { from: 'start', to: 'entered' },
                { from: 'entered', to: 'tell' },
            ],
        };
        const t = await setup({ apps: { todo }, workflows: { doing: flow } });
        await t.apps((a) => a.save('todo', todo, PAGE));
        await t.apps((a) =>
            a.call('todo', 'put', { data: { title: 'Login bug', status: 'todo' } }),
        );
        const [card] = await t.records('todo');
        // What post_to_app does when you ask sedge on Telegram to move it.
        await t.run(
            Effect.gen(function* () {
                yield* (yield* Outbox).enqueue({
                    thread: 'app:todo',
                    text: 'Login bug',
                    extra: {
                        record: {
                            id: card!.id,
                            data: { status: 'doing' },
                            merge: true,
                            by: { kind: 'sedge', agent: 'main', from: ['telegram'] },
                        },
                    },
                });
                yield* yield* DispatcherWake;
            }),
        );
        await t.until(async () =>
            (await t.told()).includes('Working on Login bug, moved by sedge'),
        );
        expect((await t.records('todo'))[0]!.data).toEqual({ title: 'Login bug', status: 'doing' });
        expect((await t.latest('doing'))!.event.text).toBe(
            'changed "Login bug" (by sedge, from telegram)',
        );
        await t.runtime.dispose();
    });

    it('stops a workflow that keeps adding to the app it starts from', async () => {
        const flow: Workflow = {
            nodes: {
                start: { type: 'start', signal: 'app:todo' },
                again: {
                    type: 'app',
                    app: 'todo',
                    action: 'add',
                    record: '{"title": "Again", "status": "todo"}',
                },
            },
            edges: [{ from: 'start', to: 'again' }],
        };
        const t = await setup({ apps: { todo }, workflows: { echo: flow } });
        await t.apps((a) => a.save('todo', todo, PAGE));
        await t.apps((a) => a.call('todo', 'put', { data: { title: 'First', status: 'todo' } }));
        // Your card starts it once, and its own cards five more times; then it's stopped.
        await t.until(async () => (await t.records('todo')).length === 7, 1200);
        await Bun.sleep(3000);
        expect((await t.records('todo')).length).toBe(7);
        await t.runtime.dispose();
    }, 60_000);

    it('puts what a workflow writes into the app, through the outbox, without telling you', async () => {
        const flow: Workflow = {
            nodes: {
                start: { type: 'start', every: '1d' },
                put: {
                    type: 'app',
                    app: 'todo',
                    action: 'add',
                    record: '{"title": "Reply to {{event.text}}", "status": "todo"}',
                },
            },
            edges: [{ from: 'start', to: 'put' }],
        };
        const t = await setup({
            apps: { todo: { ...todo, signal: undefined } },
            workflows: { mail: flow },
        });
        await t.apps((a) => a.save('todo', { ...todo, signal: undefined }, PAGE));
        await t.run(Effect.flatMap(Workflows, (w) => w.runNow('mail', 'Ada')));
        await t.until(async () => (await t.records('todo')).length === 1);
        expect((await t.records('todo'))[0]!.data).toEqual({
            title: 'Reply to Ada',
            status: 'todo',
        });
        expect(await t.told()).toEqual([]);
        await t.runtime.dispose();
    });

    it('waits until you mark every record it put in done, then goes on with them', async () => {
        const flow: Workflow = {
            nodes: {
                start: { type: 'start', every: '1d' },
                tasks: {
                    type: 'app',
                    app: 'todo',
                    action: 'wait',
                    record: '[{"title": "Draft"}, {"title": "Review"}]',
                },
                done: { type: 'notify', text: 'Finished: {{tasks}}' },
            },
            edges: [
                { from: 'start', to: 'tasks' },
                { from: 'tasks', to: 'done' },
            ],
        };
        const t = await setup({ apps: { todo }, workflows: { launch: flow } });
        await t.apps((a) => a.save('todo', todo, PAGE));
        await t.run(Effect.flatMap(Workflows, (w) => w.runNow('launch', '')));
        await t.until(async () => (await t.records('todo')).length === 2);
        expect((await t.latest('launch'))!.status).toBe('waiting');
        const [draft, review] = await t.records('todo');
        expect(draft!.data).toMatchObject({ title: 'Draft', status: 'todo', workflow: 'launch' });
        await t.apps((a) =>
            a.call('todo', 'put', { id: draft!.id, data: { status: 'done' }, merge: true }),
        );
        await Bun.sleep(300);
        // One of two: still waiting.
        expect((await t.latest('launch'))!.status).toBe('waiting');
        await t.apps((a) =>
            a.call('todo', 'put', {
                id: review!.id,
                data: { status: 'Done', note: 'lgtm' },
                merge: true,
            }),
        );
        await t.until(async () => (await t.latest('launch'))?.status === 'done');
        const [told] = await t.told();
        expect(told).toContain('Finished:');
        expect(told).toContain('"note":"lgtm"');
        await t.runtime.dispose();
    });

    it('hands each record to an agent, and marks it done with its answer', async () => {
        const flow: Workflow = {
            nodes: {
                start: { type: 'start', every: '1d' },
                work: {
                    type: 'app',
                    app: 'todo',
                    action: 'wait',
                    agent: 'main',
                    record: '["Summarise A", "Summarise B"]',
                },
                done: { type: 'notify', text: 'Results: {{work}}' },
            },
            edges: [
                { from: 'start', to: 'work' },
                { from: 'work', to: 'done' },
            ],
        };
        const t = await setup({ apps: { todo }, workflows: { fan: flow } });
        await t.apps((a) => a.save('todo', todo, PAGE));
        await t.run(Effect.flatMap(Workflows, (w) => w.runNow('fan', '')));
        // Two agent tasks wait in the inbox, one per record.
        const tasks = async () =>
            (await t.run(Effect.flatMap(Inbox, (i) => i.list({ limit: 20 })))).filter((i) =>
                i.source.startsWith('workflow:fan:'),
            );
        await t.until(async () => (await tasks()).length === 2);
        for (const task of await tasks())
            await t.run(
                Effect.flatMap(Inbox, (i) =>
                    i.finish([task.id], {
                        result: `done: ${task.prompt.includes('Summarise A') ? 'A' : 'B'}`,
                    }),
                ),
            );
        await t.until(async () => (await t.latest('fan'))?.status === 'done');
        const records = await t.records('todo');
        expect(records.map((r) => r.data.status)).toEqual(['done', 'done']);
        expect(
            records.map((r) => String(r.data.result)).sort((a, b) => a.localeCompare(b)),
        ).toEqual(['done: A', 'done: B']);
        await t.runtime.dispose();
    });

    it("asks an MCP source's tool while the app is open, and the page sees its answer", async () => {
        const board: AppEntry = {
            title: 'Issues',
            sidebar: false,
            sources: [
                {
                    id: 'open',
                    kind: 'mcp',
                    server: 'github',
                    tool: 'count',
                    arguments: '{"repo":"a/b"}',
                    every: '5m',
                },
            ],
        };
        const t = await setup({ apps: { issues: board } });
        await t.apps((a) => a.save('issues', board, PAGE));
        // Closed: nothing is asked.
        await Bun.sleep(300);
        expect(t.calls).toEqual([]);
        const seen: Array<unknown> = [];
        const watching = await t.run(
            Effect.flatMap(Apps, (a) =>
                a.watch('issues').pipe(
                    Stream.runForEach((snapshot) =>
                        Effect.sync(() => seen.push(snapshot.sources.open?.value)),
                    ),
                    Effect.forkDetach,
                ),
            ),
        );
        await t.until(async () => seen.some((v) => JSON.stringify(v) === '{"open":4}'), 400);
        expect(t.calls).toEqual([{ server: 'github', tool: 'count', args: { repo: 'a/b' } }]);
        await t.run(Fiber.interrupt(watching));
        await t.runtime.dispose();
    });

    it('tells an open page its code was saved again, as far as the desktop app', async () => {
        const t = await setup({});
        await t.apps((a) => a.save('todo', todo, PAGE));
        const pages: Array<number | undefined> = [];
        const watching = await t.run(
            Effect.flatMap(Apps, (a) =>
                a.watch('todo').pipe(
                    // What the desktop app gets: the snapshot as the protocol carries it.
                    Stream.runForEach((snapshot) =>
                        Effect.sync(() =>
                            pages.push(Schema.decodeUnknownSync(AppSnapshotInfo)(snapshot).page),
                        ),
                    ),
                    Effect.forkDetach,
                ),
            ),
        );
        await t.until(async () => pages.length > 0, 400);
        // A file system's clock can be coarse: the save comes a moment later.
        await Bun.sleep(30);
        await t.apps((a) => a.save('todo', todo, PAGE.replace('Add', 'Add a card')));
        await t.until(async () => new Set(pages).size > 1, 400);
        await t.run(Fiber.interrupt(watching));
        await t.runtime.dispose();
        expect(pages[0]).toBeGreaterThan(0);
        expect(new Set(pages).size).toBeGreaterThan(1);
    });

    it("refuses what the page's entry doesn't allow", async () => {
        const entry: AppEntry = { title: 'Ops', allow: { tools: ['github/count'] } };
        const t = await setup({ apps: { ops: entry } });
        await t.apps((a) => a.save('ops', entry, PAGE));
        await expect(
            t.apps((a) => a.call('ops', 'tool', { tool: 'github/delete_repo', args: {} })),
        ).rejects.toThrow(/doesn't allow/);
        await expect(t.apps((a) => a.call('ops', 'ask', { text: 'hi' }))).rejects.toThrow(
            /doesn't allow/,
        );
        expect(
            await t.apps((a) => a.call('ops', 'tool', { tool: 'github/count', args: {} })),
        ).toEqual({ open: 4 });
        await t.runtime.dispose();
    });
});
