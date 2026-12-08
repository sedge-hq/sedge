import { readFile, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { Agent } from '@sedge-hq/agent';
import {
    type AppEntry,
    appProblems,
    appSignal,
    type AppSource,
    type DashboardEntry,
    loadConfig,
    MIN_POLL,
    parseDuration,
    type SedgeConfig,
    type SourceValue,
} from '@sedge-hq/core';
import {
    AppRecords,
    Inbox,
    Kv,
    Outbox,
    WorkflowRuns,
    type AppRecordRow,
    type ChangedBy,
} from '@sedge-hq/db';
import { Context, Effect, Layer, Option, Queue, Result, Stream } from 'effect';
import { AppChanges } from './app-changes';
import {
    checkApp,
    checkDashboard,
    deleteApp,
    deleteDashboard,
    pageFile,
    writeApp,
    writeDashboard,
} from './app-files';
import { type AppFiles, buildApp, readAppFiles, removeAppFiles, saveAppFiles } from './app-build';
import { keepVersion, listVersions, readVersion } from './app-versions';
import { Connections } from './connections';
import { LiveConfig } from './live-config';
import { WorkerWake } from './runtime';
import { Settings } from './settings';
import { State } from './state';
import { supervise } from './supervise';
import { MAIN, signalThread } from './threads';
import { handledByWorkflow, startFromSignal, Workflows, WorkflowWake } from './workflows';
import { workspaceFor } from './agent-settings';

/**
 * Apps in the daemon (see core's apps.ts): their pages and entries (config.json and the
 * apps folder), their records, what their sources read now, the MCP tools they poll while they're
 * open, and what their pages may ask through the bridge. A change made on a page is an event of the
 * signal `app:<name>`; what sedge writes into an app goes through the outbox (dispatcher.ts).
 */

export interface AppInfo {
    readonly name: string;
    readonly entry: AppEntry;
    readonly records: number;
    readonly problems: ReadonlyArray<string>;
}

export interface AppSnapshot {
    readonly records: ReadonlyArray<AppRecordRow>;
    readonly sources: Readonly<Record<string, SourceValue>>;
    /** When its page was last saved: an open page reads it again when this changes. */
    readonly page: number;
}

/** What a page may ask through the bridge (`sedge.*` in the page). */
export type BridgeMethod =
    | 'records'
    | 'put'
    | 'remove'
    | 'source'
    | 'refresh'
    | 'emit'
    | 'ask'
    | 'run'
    | 'tool';

const sourceKey = (app: string, id: string) => `app-src:${app}:${id}`;
/** How long a page's question to sedge may take before the page is told to look later. */
const ASK_WAIT = 5 * 60_000;
const KEEP = 20;
const TICK = '2 seconds';

/** A record's title in a few words, for the events its changes become. */
/** A workflow started this often by changes to one record within a minute is looping. */
const LOOP_STARTS = 5;
const LOOP_WINDOW = 60_000;

/** Who made a change, for its event's text: nothing for the page, else sedge or the workflow. */
export const byText = (by: ChangedBy) =>
    by.kind === 'workflow'
        ? by.workflow
            ? ` (by the workflow ${by.workflow})`
            : ' (by a workflow)'
        : by.kind === 'sedge'
          ? ` (by ${by.agent && by.agent !== MAIN ? by.agent : 'sedge'}${by.from?.length ? `, from ${by.from.join(', ')}` : ''})`
          : '';

const titleOf = (data: Readonly<Record<string, unknown>>) => {
    for (const key of ['title', 'name', 'text', 'label', 'subject'])
        if (typeof data[key] === 'string' && data[key]) return (data[key] as string).slice(0, 80);
    return JSON.stringify(data).slice(0, 80);
};

/** A tool's answer as the page gets it: its JSON when it is JSON, else its text. */
const valueOf = (text: string, structured?: unknown) => {
    if (structured !== undefined) return structured;
    try {
        return JSON.parse(text) as unknown;
    } catch {
        return text;
    }
};

/** A text the page sent, or nothing. */
const str = (value: unknown) => (typeof value === 'string' ? value : '');

const recordOf = (value: unknown): Readonly<Record<string, unknown>> =>
    value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : { value };

export class Apps extends Context.Service<
    Apps,
    {
        readonly list: Effect.Effect<ReadonlyArray<AppInfo>>;
        readonly read: (
            name: string,
        ) => Effect.Effect<
            { readonly entry: AppEntry; readonly html: string; readonly files?: AppFiles },
            Error
        >;
        /**
         * Checks and writes an app: its entry into config.json, its page into the apps folder. With
         * files, they're built into the page first, and kept beside it.
         */
        readonly save: (
            name: string,
            entry: unknown,
            html: string,
            files?: AppFiles,
            /** Who saved it, for its History: an agent's name, or `you`. */
            by?: string,
            note?: string,
        ) => Effect.Effect<AppInfo, Error>;
        /** Its versions, newest first, for its History. */
        readonly versions: (name: string) => Effect.Effect<
            ReadonlyArray<{
                at: number;
                by: string;
                note: string;
                title: string;
                kind: 'files' | 'page';
            }>
        >;
        /** Goes back to a version: saved again as the newest, by you. */
        readonly revert: (name: string, at: number) => Effect.Effect<AppInfo, Error>;
        /** Builds files without keeping anything: what fails to build. */
        readonly build: (files: AppFiles) => Effect.Effect<ReadonlyArray<string>, Error>;
        readonly remove: (name: string) => Effect.Effect<void, Error>;
        readonly snapshot: (name: string) => Effect.Effect<AppSnapshot, Error>;
        /** A snapshot now and on every change, for as long as it's open (the app counts as open). */
        readonly watch: (name: string) => Stream.Stream<AppSnapshot, Error>;
        /** A page's call through the bridge, checked against what its entry allows. */
        readonly call: (
            name: string,
            method: string,
            args: unknown,
        ) => Effect.Effect<unknown, Error>;
        /** Writes records as sedge (the outbox delivers them through `deliver`); no event. */
        readonly write: (
            name: string,
            record: { readonly id?: string; readonly data: Readonly<Record<string, unknown>> },
            merge?: boolean,
        ) => Effect.Effect<AppRecordRow, Error>;
        readonly dashboards: Effect.Effect<Readonly<Record<string, DashboardEntry>>>;
        readonly saveDashboard: (name: string, dashboard: unknown) => Effect.Effect<void, Error>;
        readonly removeDashboard: (name: string) => Effect.Effect<void, Error>;
    }
>()('sedge/daemon/Apps') {
    static readonly layer = Layer.effect(
        Apps,
        Effect.gen(function* () {
            const { paths, workspace } = yield* Settings;
            const live = yield* LiveConfig;
            const records = yield* AppRecords;
            const changes = yield* AppChanges;
            const kv = yield* Kv;
            const inbox = yield* Inbox;
            const outbox = yield* Outbox;
            const runs = yield* WorkflowRuns;
            const workflowWake = yield* WorkflowWake;
            const workflows = yield* Workflows;
            const state = yield* State;
            const agent = yield* Agent;
            const connections = yield* Connections;
            const workerWake = yield* Effect.serviceOption(WorkerWake);

            const entryOf = (config: SedgeConfig, name: string) =>
                Effect.gen(function* () {
                    const entry = config.apps?.[name];
                    if (!entry)
                        return yield* Effect.fail(new Error(`There's no app called ${name}.`));
                    return entry;
                });

            const infoOf = (config: SedgeConfig, name: string, entry: AppEntry, count: number) => ({
                name,
                entry,
                records: count,
                problems: appProblems(name, entry, {
                    apps: Object.keys(config.apps ?? {}),
                    workflows: Object.keys(config.workflows ?? {}),
                }),
            });

            /** What one source reads now. */
            const read = (app: string, source: AppSource): Effect.Effect<SourceValue> =>
                Effect.gen(function* () {
                    const keep =
                        'keep' in source && source.keep ? Math.min(source.keep, 200) : KEEP;
                    const at = Date.now();
                    switch (source.kind) {
                        case 'mcp': {
                            const saved = yield* kv.get(sourceKey(app, source.id));
                            return saved
                                ? (JSON.parse(saved) as SourceValue)
                                : { value: null, at: 0 };
                        }
                        case 'signal': {
                            const recent = yield* connections
                                .recent(source.signal)
                                .pipe(Effect.result);
                            if (Result.isFailure(recent))
                                return { value: [], at, error: recent.failure.message };
                            return { value: recent.success.slice(-keep).reverse(), at };
                        }
                        case 'outbox': {
                            const sent = yield* outbox.list({
                                thread: source.thread ?? MAIN,
                                limit: keep,
                            });
                            return {
                                value: sent.map((m) => ({
                                    text: m.text,
                                    at: m.createdAt,
                                    status: m.status,
                                })),
                                at,
                            };
                        }
                        case 'inbox': {
                            const came = yield* inbox.list({ limit: source.source ? 200 : keep });
                            return {
                                value: came
                                    .filter((i) => !source.source || i.source === source.source)
                                    .slice(0, keep)
                                    .map((i) => ({
                                        source: i.source,
                                        text: i.prompt,
                                        at: i.createdAt,
                                        status: i.status,
                                        ...(i.result ? { result: i.result } : {}),
                                    })),
                                at,
                            };
                        }
                        case 'runs': {
                            const config = yield* live.current;
                            const names = source.workflow
                                ? [source.workflow]
                                : Object.keys(config.workflows ?? {});
                            const all = yield* Effect.forEach(names, (w) => runs.recent(w, keep));
                            return {
                                value: all
                                    .flat()
                                    .sort((a, b) => b.createdAt - a.createdAt)
                                    .slice(0, keep)
                                    .map((r) => ({
                                        id: r.id,
                                        workflow: r.workflow,
                                        status: r.status,
                                        event: r.event.text,
                                        at: r.createdAt,
                                        ...(r.error ? { error: r.error } : {}),
                                        steps: r.steps.map((s) => ({
                                            node: s.node,
                                            outcome: s.outcome,
                                        })),
                                    })),
                                at,
                            };
                        }
                        case 'state': {
                            const all = state.snapshot();
                            const named = source.names?.length
                                ? Object.fromEntries(source.names.map((n) => [n, all[n] ?? null]))
                                : all;
                            return { value: named, at };
                        }
                        case 'records': {
                            const rows = yield* records.list(source.app);
                            return { value: rows.map((r) => ({ id: r.id, ...r.data })), at };
                        }
                    }
                });

            const snapshot = (name: string) =>
                Effect.gen(function* () {
                    const entry = yield* entryOf(yield* live.current, name);
                    const values: Record<string, SourceValue> = {};
                    for (const source of entry.sources ?? [])
                        values[source.id] = yield* read(name, source);
                    const page = yield* Effect.promise(() =>
                        stat(pageFile(paths, name)).then(
                            (file) => file.mtimeMs,
                            () => 0,
                        ),
                    );
                    return { records: yield* records.list(name), sources: values, page };
                });

            /** Asks an MCP source's tool now and keeps the answer. */
            const poll = (app: string, source: Extract<AppSource, { kind: 'mcp' }>) =>
                Effect.gen(function* () {
                    let args: Record<string, unknown> = {};
                    if (source.arguments?.trim())
                        args = JSON.parse(source.arguments) as Record<string, unknown>;
                    const answer = yield* agent.mcp
                        .call(source.server, source.tool, args)
                        .pipe(Effect.result);
                    const value: SourceValue = Result.isFailure(answer)
                        ? { value: null, at: Date.now(), error: answer.failure.message }
                        : answer.success.isError
                          ? {
                                value: null,
                                at: Date.now(),
                                error: answer.success.text.slice(0, 500),
                            }
                          : {
                                value: valueOf(answer.success.text, answer.success.structured),
                                at: Date.now(),
                            };
                    // A failed read keeps the last good value to show, with why it's old.
                    if (value.error) {
                        const before = yield* kv.get(sourceKey(app, source.id));
                        if (before) {
                            const last = JSON.parse(before) as SourceValue;
                            yield* kv.set(
                                sourceKey(app, source.id),
                                JSON.stringify({ ...last, error: value.error, tried: value.at }),
                            );
                            yield* changes.changed(app);
                            return;
                        }
                    }
                    yield* kv.set(sourceKey(app, source.id), JSON.stringify(value));
                    yield* changes.changed(app);
                }).pipe(Effect.catchCause(() => Effect.void));

            /** MCP sources of the apps open now, each asked when its time has come. */
            const polling = Effect.gen(function* () {
                const config = yield* live.current;
                const open = yield* changes.open;
                for (const name of open) {
                    for (const source of config.apps?.[name]?.sources ?? []) {
                        if (source.kind !== 'mcp') continue;
                        const every = Math.max(parseDuration(source.every) ?? 60_000, MIN_POLL);
                        const saved = yield* kv.get(sourceKey(name, source.id));
                        const last = saved
                            ? Math.max(
                                  (JSON.parse(saved) as SourceValue & { tried?: number }).at,
                                  (JSON.parse(saved) as { tried?: number }).tried ?? 0,
                              )
                            : 0;
                        if (Date.now() - last >= every) yield* poll(name, source);
                    }
                }
                yield* Effect.sleep(TICK);
            });
            yield* Effect.forkScoped(supervise('App sources', polling));

            /**
             * How often each workflow was started lately, by changes to one record, or by changes
             * it made itself anywhere in the app. Who changed a record doesn't matter for what
             * starts, so a workflow that changes the records it starts from would start itself
             * for ever: past `LOOP_STARTS` in `LOOP_WINDOW` it isn't started from them again until
             * things calm down.
             */
            const recent = new Map<string, Array<number>>();
            const notLooping =
                (name: string, record: string | undefined, by: ChangedBy | undefined) =>
                (workflow: string) => {
                    const key =
                        by?.kind === 'workflow' && by.workflow === workflow
                            ? `${workflow}\n${name}`
                            : record === undefined
                              ? undefined
                              : `${workflow}\n${name}\n${record}`;
                    if (key === undefined) return true;
                    const now = Date.now();
                    const times = (recent.get(key) ?? []).filter((t) => now - t < LOOP_WINDOW);
                    if (times.length >= LOOP_STARTS) {
                        recent.set(key, times);
                        return false;
                    }
                    recent.set(key, [...times, now]);
                    return true;
                };

            /** A change to its records: an event of its signal, for workflows or its agent. */
            const emit = (
                name: string,
                text: string,
                details: unknown,
                record?: string,
                by?: ChangedBy,
            ) =>
                Effect.gen(function* () {
                    const config = yield* live.current;
                    const entry = config.apps?.[name];
                    if (!entry?.signal) return 'not a signal';
                    const signal = appSignal(name);
                    if (handledByWorkflow(config, signal)) {
                        const allow = notLooping(name, record, by);
                        const skipped: Array<string> = [];
                        const started = yield* startFromSignal(
                            config,
                            signal,
                            { text, details },
                            (workflow) => allow(workflow) || (skipped.push(workflow), false),
                        ).pipe(
                            Effect.provideService(WorkflowRuns, runs),
                            Effect.provideService(WorkflowWake, workflowWake),
                        );
                        if (skipped.length)
                            yield* Effect.logWarning(
                                `Not starting ${skipped.join(', ')} from ${name} again: it started ${LOOP_STARTS} times in a minute from the same records, which looks like a loop.`,
                            );
                        return `started ${started} workflow run${started === 1 ? '' : 's'}`;
                    }
                    if (!entry.signal.wake) return 'kept';
                    const owner = entry.signal.agent ?? MAIN;
                    yield* inbox.enqueue({
                        source: signal,
                        externalId: randomUUID(),
                        thread: signalThread(owner, signal),
                        cwd: workspaceFor(config, owner, paths, workspace),
                        // A page shows what others wrote too (an email a workflow put there).
                        untrusted: true,
                        prompt: `From the app "${entry.title}" (${signal}): ${text}${details === undefined ? '' : `\n\nDetails:\n${JSON.stringify(details, null, 2).slice(0, 4000)}`}`,
                    });
                    if (Option.isSome(workerWake)) yield* workerWake.value.wake;
                    return 'woke its agent';
                });

            /** Its change event: the same whoever made it, with `by` saying who. */
            const raise = (
                name: string,
                change: 'added' | 'changed' | 'removed',
                row: { readonly id: string; readonly data: Readonly<Record<string, unknown>> },
                before: Readonly<Record<string, unknown>> | undefined,
                by: ChangedBy,
            ) =>
                emit(
                    name,
                    `${change} "${titleOf(row.data)}"${byText(by)}`,
                    {
                        app: name,
                        change,
                        record: { id: row.id, ...row.data },
                        ...(before ? { before } : {}),
                        by,
                    },
                    row.id,
                    by,
                );

            /** A change made on the page. */
            const changedRecord = (
                name: string,
                entry: AppEntry,
                change: 'added' | 'changed' | 'removed',
                row: { readonly id: string; readonly data: Readonly<Record<string, unknown>> },
                before?: Readonly<Record<string, unknown>>,
            ) =>
                Effect.gen(function* () {
                    yield* changes.changed(name);
                    // A record a workflow waits on may be done now.
                    yield* workflowWake.wake;
                    if (entry.signal) yield* raise(name, change, row, before, { kind: 'page' });
                });

            // What sedge wrote (delivered by the dispatcher) raises its event the same way.
            yield* Effect.forkScoped(
                supervise(
                    'App changes by sedge',
                    Effect.forever(
                        Queue.take(changes.writes).pipe(
                            Effect.flatMap((w) =>
                                raise(w.app, w.before ? 'changed' : 'added', w.row, w.before, w.by),
                            ),
                        ),
                    ),
                ),
            );

            const allowed = (ok: boolean | undefined, what: string, name: string) =>
                ok
                    ? Effect.void
                    : Effect.fail(
                          new Error(`${name} may not ${what}: its entry doesn't allow it.`),
                      );

            const call = (name: string, method: string, args: unknown) =>
                Effect.gen(function* () {
                    const config = yield* live.current;
                    const entry = yield* entryOf(config, name);
                    const a = recordOf(args);
                    switch (method as BridgeMethod) {
                        case 'records':
                            return (yield* records.list(name)).map((r) => ({
                                id: r.id,
                                ...r.data,
                                createdAt: r.createdAt,
                                updatedAt: r.updatedAt,
                            }));
                        case 'put': {
                            const id = typeof a.id === 'string' ? a.id : undefined;
                            const data = recordOf(a.data);
                            const before = id ? yield* records.get(name, id) : undefined;
                            const row = yield* records.put(name, { id, data }, a.merge === true);
                            yield* changedRecord(
                                name,
                                entry,
                                before ? 'changed' : 'added',
                                row,
                                before?.data,
                            );
                            return { id: row.id, ...row.data };
                        }
                        case 'remove': {
                            const id = str(a.id);
                            const before = yield* records.get(name, id);
                            if (!before) return false;
                            yield* records.remove(name, id);
                            yield* changedRecord(name, entry, 'removed', before);
                            return true;
                        }
                        case 'source': {
                            const source = (entry.sources ?? []).find((s) => s.id === a.id);
                            if (!source)
                                return yield* Effect.fail(
                                    new Error(`${name} has no source "${String(a.id)}".`),
                                );
                            return yield* read(name, source);
                        }
                        case 'refresh': {
                            const source = (entry.sources ?? []).find((s) => s.id === a.id);
                            if (!source)
                                return yield* Effect.fail(
                                    new Error(`${name} has no source "${String(a.id)}".`),
                                );
                            if (source.kind === 'mcp') yield* poll(name, source);
                            return yield* read(name, source);
                        }
                        case 'emit':
                            return yield* emit(name, str(a.text).slice(0, 2000), a.details);
                        case 'ask': {
                            yield* allowed(entry.allow?.ask, 'ask sedge', name);
                            const owner = entry.signal?.agent ?? MAIN;
                            const signal = appSignal(name);
                            const externalId = randomUUID();
                            yield* inbox.enqueue({
                                source: signal,
                                externalId,
                                thread: signalThread(owner, signal),
                                cwd: workspaceFor(config, owner, paths, workspace),
                                untrusted: true,
                                prompt: `The app "${entry.title}" asks: ${str(a.text).slice(0, 8000)}\n\nYour answer goes back to the app's page as text.`,
                            });
                            if (Option.isSome(workerWake)) yield* workerWake.value.wake;
                            const until = Date.now() + ASK_WAIT;
                            while (Date.now() < until) {
                                const item = yield* inbox.find(signal, externalId);
                                if (item?.status === 'done') return item.result ?? '';
                                if (item?.status === 'failed')
                                    return yield* Effect.fail(
                                        new Error(item.error ?? 'sedge could not answer'),
                                    );
                                yield* Effect.sleep('1 second');
                            }
                            return yield* Effect.fail(new Error('sedge is still working on it.'));
                        }
                        case 'run': {
                            const workflow = str(a.workflow);
                            yield* allowed(
                                entry.allow?.workflows?.includes(workflow),
                                `start ${workflow}`,
                                name,
                            );
                            return yield* workflows.runNow(workflow, str(a.text));
                        }
                        case 'tool': {
                            const tool = str(a.tool);
                            yield* allowed(
                                entry.allow?.tools?.includes(tool),
                                `call ${tool}`,
                                name,
                            );
                            const [server, toolName] = tool.split('/') as [string, string];
                            const answer = yield* agent.mcp
                                .call(server, toolName, recordOf(a.args) as Record<string, unknown>)
                                .pipe(Effect.mapError((e) => new Error(e.message)));
                            if (answer.isError)
                                return yield* Effect.fail(new Error(answer.text.slice(0, 500)));
                            return valueOf(answer.text, answer.structured);
                        }
                        default:
                            return yield* Effect.fail(
                                new Error(`A page can't ask for "${method}".`),
                            );
                    }
                });

            const self: Apps['Service'] = Apps.of({
                list: Effect.gen(function* () {
                    const config = yield* live.current;
                    const counts = yield* records.counts;
                    return Object.entries(config.apps ?? {}).map(([name, entry]) =>
                        infoOf(config, name, entry, counts[name] ?? 0),
                    );
                }),
                read: (name) =>
                    Effect.gen(function* () {
                        const entry = yield* entryOf(yield* live.current, name);
                        const html = yield* Effect.promise(() =>
                            readFile(pageFile(paths, name), 'utf8').catch(() => ''),
                        );
                        const files = yield* Effect.promise(() => readAppFiles(paths, name));
                        return files ? { entry, html, files } : { entry, html };
                    }),
                versions: (name) => Effect.promise(() => listVersions(paths, name)),
                revert: (name, at) =>
                    Effect.gen(function* () {
                        const version = yield* Effect.promise(() => readVersion(paths, name, at));
                        if (!version)
                            return yield* Effect.fail(
                                new Error(`${name} has no version from then.`),
                            );
                        const when = new Date(version.at).toLocaleString(undefined, {
                            month: 'short',
                            day: 'numeric',
                            hour: 'numeric',
                            minute: '2-digit',
                        });
                        return yield* self.save(
                            name,
                            version.entry,
                            version.html ?? '',
                            version.files,
                            'you',
                            `Went back to the version of ${when}`,
                        );
                    }),
                build: (files) =>
                    Effect.tryPromise({
                        try: () => buildApp(paths, files),
                        catch: (e) => (e instanceof Error ? e : new Error(String(e))),
                    }).pipe(Effect.map((built) => (built.ok ? [] : built.errors))),
                save: (name, raw, given, files, by = 'sedge', note) =>
                    Effect.gen(function* () {
                        const config = yield* Effect.promise(() => loadConfig(paths));
                        const had = config.apps?.[name] !== undefined;
                        let html = given;
                        if (files) {
                            const built = yield* Effect.tryPromise({
                                try: () => buildApp(paths, files),
                                catch: (e) => (e instanceof Error ? e : new Error(String(e))),
                            });
                            if (!built.ok)
                                return yield* Effect.fail(
                                    new Error(`It doesn't build:\n${built.errors.join('\n')}`),
                                );
                            html = built.html;
                        }
                        const checked = checkApp(config, name, raw, html, files !== undefined);
                        if ('problem' in checked)
                            return yield* Effect.fail(new Error(checked.problem));
                        yield* Effect.promise(() => writeApp(paths, name, checked.entry, html));
                        // Files, or one page: an app that was files and is now a page drops them.
                        yield* Effect.promise(() =>
                            files ? saveAppFiles(paths, name, files) : removeAppFiles(paths, name),
                        );
                        yield* Effect.promise(() =>
                            keepVersion(paths, name, {
                                by,
                                note: note ?? (had ? 'Changed' : 'Made'),
                                entry: checked.entry,
                                ...(files ? { files } : { html }),
                            }),
                        );
                        yield* changes.changed(name);
                        yield* Effect.logInfo(`App ${name} saved`);
                        const counts = yield* records.counts;
                        return infoOf(config, name, checked.entry, counts[name] ?? 0);
                    }),
                remove: (name) =>
                    Effect.gen(function* () {
                        const removed = yield* Effect.promise(() => deleteApp(paths, name));
                        if (!removed)
                            return yield* Effect.fail(new Error(`There's no app called ${name}.`));
                        yield* records.removeAll(name);
                        for (const { key } of yield* kv.entries(`app-src:${name}:`))
                            yield* kv.delete(key);
                        yield* changes.changed(name);
                        yield* Effect.logInfo(`App ${name} removed`);
                    }),
                snapshot,
                watch: (name) =>
                    changes.watching(
                        name,
                        Stream.concat(
                            Stream.make(undefined),
                            Stream.merge(
                                changes.changes.pipe(Stream.filter((app) => app === name)),
                                // Sources that live elsewhere (a signal, the outbox, runs) change
                                // without telling apps: look again every few seconds.
                                Stream.tick('3 seconds'),
                            ),
                        ).pipe(
                            Stream.mapEffect(() => snapshot(name)),
                            Stream.changesWith((a, b) => JSON.stringify(a) === JSON.stringify(b)),
                        ),
                    ),
                call,
                write: (name, record, merge = true) =>
                    Effect.gen(function* () {
                        yield* entryOf(yield* live.current, name);
                        const row = yield* records.put(name, record, merge);
                        yield* changes.changed(name);
                        yield* workflowWake.wake;
                        return row;
                    }),
                dashboards: live.current.pipe(Effect.map((config) => config.dashboards ?? {})),
                saveDashboard: (name, raw) =>
                    Effect.gen(function* () {
                        const checked = checkDashboard(
                            yield* Effect.promise(() => loadConfig(paths)),
                            name,
                            raw,
                        );
                        if ('problem' in checked)
                            return yield* Effect.fail(new Error(checked.problem));
                        yield* Effect.promise(() => writeDashboard(paths, name, checked.dashboard));
                    }),
                removeDashboard: (name) =>
                    Effect.gen(function* () {
                        if (!(yield* Effect.promise(() => deleteDashboard(paths, name))))
                            return yield* Effect.fail(
                                new Error(`There's no dashboard called ${name}.`),
                            );
                    }),
            });
            return self;
        }),
    );
}
