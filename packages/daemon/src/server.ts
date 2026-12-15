import { BunSocketServer } from '@effect/platform-bun';
import { Agent, fallbackTitle, type SignInStep } from '@sedge-hq/agent';
import { applyChanges, EDITABLE, MODEL_KEYS, ON_RESTART } from './config-edit';
import { builtInAccounts } from './accounts';
import { judgeGoal } from './goals';
import { memoryFiles } from './memory-files';
import { dropEndpoint, endpointId, findModels, findServers, saveEndpoint } from './endpoints';
import {
    appSignal,
    mcpProblems,
    type McpServerSpec,
    type Endpoint,
    loadConfig,
    LOCAL_PROVIDER,
    readEndpoints,
    saveConfig,
    type SedgePaths,
    splitModel,
    VERSION,
    updateConfig,
} from '@sedge-hq/core';
import { Approvals, Inbox, Outbox, Timers, WorkflowRuns } from '@sedge-hq/db';
import type { DaemonInfo } from '@sedge-hq/protocol';
import {
    AgentError,
    FieldInfo,
    AgentInfo,
    ConnectionError,
    ApprovalEntry,
    AgentRunError,
    DaemonStatus,
    InboxEntry,
    type ModelSignInStep,
    LogEntry,
    OutboxEntry,
    RunInfo,
    StatsInfo,
    SedgeRpcs,
    TimerInfo,
    UpdateInfo,
    NamedValueInfo,
} from '@sedge-hq/protocol';
import { Context, Deferred, Effect, Layer, PubSub, Queue, Ref, Result, Stream } from 'effect';
import { RpcSerialization, RpcServer } from 'effect/rpc';
import { Runtime, WorkerWake } from './runtime';
import { discoverWorkflowTemplates } from './plugins';
import {
    findSkills,
    installFrom,
    listSkills,
    previewSource,
    removeInstalled,
    updateInstalled,
} from './skills';
import { Apps } from './apps';
import { Browser } from './browser';
import { DispatcherWake } from './host';
import {
    addMcpServer,
    mcpFile,
    mcpServers,
    prepareMcpSignIn,
    removeMcpServer,
    saveMcpServer,
} from './mcp-config';
import { PageBridge } from './app-changes';
import {
    checkWorkflow,
    removeWorkflow,
    sampleBrief,
    saveWorkflow,
    workflowInfo,
    Workflows,
} from './workflows';
import { type AgentView, Agents } from './agents';
import { workspaceFor } from './agent-settings';
import { Connections } from './connections';
import { keepPosted } from './received';
import { answerApproval, ApprovalWatch } from './approval-answers';
import { LiveConfig } from './live-config';
import { Notices } from './notices';
import { Settings } from './settings';
import { metrics, Telemetry } from './telemetry';
import { Limits } from './limits';
import { type LocalModelError, LocalModelStore } from './local-models';
import { State, STATE_NAME } from './state';
import { agentOf, MAIN, postable, threadOf } from './threads';
import { askForUpdate, Updater } from './updater';

export interface ShutdownRequest {
    readonly restart: boolean;
}

/** Lifecycle state the handlers share with the process that started the daemon. */
export class DaemonControl extends Context.Service<
    DaemonControl,
    {
        readonly info: DaemonInfo;
        readonly shutdown: Deferred.Deferred<ShutdownRequest>;
        /** A version the updater installed that will run after the next restart. */
        readonly pendingUpdate: Ref.Ref<string | null>;
    }
>()('sedge/daemon/DaemonControl') {}

const HandlersLive = SedgeRpcs.toLayer(
    Effect.gen(function* () {
        const control = yield* DaemonControl;
        const runtime = yield* Runtime;
        const inbox = yield* Inbox;
        const approvals = yield* Approvals;
        const approvalWatch = yield* ApprovalWatch;
        const notices = yield* Notices;
        const pendingApprovals = approvals.pending.pipe(
            Effect.map((rows) =>
                rows.map(
                    (row) =>
                        new ApprovalEntry({
                            id: row.id,
                            agent: agentOf(row.thread),
                            thread: row.thread,
                            tool: row.toolName,
                            summary: row.summary,
                            untrusted: row.untrusted,
                            createdAt: row.createdAt,
                            ...(row.detail ? { detail: row.detail } : {}),
                            ...(row.needs?.length ? { needs: row.needs } : {}),
                        }),
                ),
            ),
        );
        const timers = yield* Timers;
        const agent = yield* Agent;
        const live = yield* LiveConfig;
        const { paths, workspace } = yield* Settings;
        const updater = yield* Updater;
        const worker = yield* WorkerWake;
        const connections = yield* Connections;
        const agents = yield* Agents;
        const outbox = yield* Outbox;
        const telemetry = yield* Telemetry;
        const limits = yield* Limits;
        const localModels = yield* LocalModelStore;
        const state = yield* State;
        const workflows = yield* Workflows;
        const apps = yield* Apps;
        const browser = yield* Browser;
        const wakeDispatcher = yield* DispatcherWake;
        const pages = yield* PageBridge;
        /** An app call, its failure said as the protocol says it. */
        const appError = (error: Error) => new AgentError({ message: error.message });
        /** A skills call, its failure said in a line. */
        const skillCall = <A>(work: () => Promise<A>) =>
            Effect.tryPromise({
                try: work,
                catch: (error) =>
                    new AgentError({
                        message: error instanceof Error ? error.message : String(error),
                    }),
            });
        const workflowRuns = yield* WorkflowRuns;
        const memory = memoryFiles(paths, async () =>
            Object.keys((await loadConfig(paths)).agents ?? {}),
        );
        /** Where a conversation's runs that don't come from a terminal work: its agent's workspace. */
        const workspaceOf = (thread: string) =>
            live.current.pipe(
                Effect.map((config) => workspaceFor(config, agentOf(thread), paths, workspace)),
            );
        /**
         * The first of `models` that isn't one you're logged in to (a typo would only show up as a
         * warning at the next run), or `undefined`. Nothing is refused while no models are listed.
         */
        const unknownModel = (models: ReadonlyArray<string | null | undefined>) =>
            Effect.gen(function* () {
                const named = models.filter((m): m is string => typeof m === 'string');
                if (named.length === 0) return undefined;
                const available = [
                    ...(yield* agent.models.pipe(
                        Effect.catch(() =>
                            Effect.succeed([] as ReadonlyArray<{ id: string; name: string }>),
                        ),
                    )),
                    // A decision model can triage and judge.
                    ...(yield* agent.decisionModels.pipe(
                        Effect.catch(() =>
                            Effect.succeed([] as ReadonlyArray<{ id: string; name: string }>),
                        ),
                    )),
                ];
                return named.find(
                    (model) =>
                        available.length > 0 &&
                        !available.some((m) => m.id === splitModel(model).id),
                );
            });
        const agentInfo = (
            view: AgentView,
            state: { readonly running: boolean; readonly pending: number },
        ) =>
            Effect.gen(function* () {
                const own = view.settings;
                return new AgentInfo({
                    name: view.name,
                    purpose: view.purpose,
                    connections: [...view.connections],
                    memory: view.memory,
                    ...state,
                    icon: own.icon ?? null,
                    color: own.color ?? null,
                    model: own.model ?? null,
                    thinking: own.thinking ?? null,
                    triageModel: own.triageModel ?? null,
                    workspace: own.workspace ?? null,
                    permissions: own.permissions ?? null,
                    limits: own.limits ?? null,
                    tools: own.tools ?? null,
                    mcp: own.mcp ?? null,
                    notifications: own.notifications ?? null,
                    folder: view.workspace,
                    today: yield* limits.todayFor(view.name),
                });
            });
        const onMemory = <A>(work: () => Promise<A>) =>
            Effect.tryPromise({
                try: work,
                catch: (error) =>
                    new AgentError({
                        message: error instanceof Error ? error.message : String(error),
                    }),
            });

        return SedgeRpcs.of({
            Hello: () => Effect.succeed(control.info),

            Status: () =>
                Effect.gen(function* () {
                    return new DaemonStatus({
                        info: control.info,
                        running: yield* runtime.running,
                        pending: yield* inbox.pendingCount,
                        timers: yield* timers.count,
                        update: yield* Ref.get(control.pendingUpdate),
                    });
                }),

            // Subscribe before enqueueing so not even the first event of a fast run is missed.
            Prompt: ({ text, cwd, agent }) =>
                Stream.unwrap(
                    Effect.gen(function* () {
                        const subscription = yield* PubSub.subscribe(runtime.bus);
                        const item = yield* inbox.enqueue({
                            source: 'cli',
                            thread: agent ? threadOf(agent) : `cli:${cwd}`,
                            prompt: text,
                            cwd,
                        });
                        if (!item) return yield* new AgentRunError({ message: 'Not queued' });
                        const ahead =
                            (yield* inbox.pendingCount) - 1 + (yield* runtime.running).length;
                        yield* worker.wake;
                        return Stream.make({
                            _tag: 'Queued' as const,
                            itemId: item.id,
                            ahead,
                        }).pipe(
                            Stream.concat(
                                Stream.fromSubscription(subscription).pipe(
                                    Stream.filter(
                                        (message) =>
                                            message.itemIds.includes(item.id) &&
                                            message._tag !== 'Completed',
                                    ),
                                    Stream.mapEffect((message) =>
                                        message._tag === 'Failed'
                                            ? Effect.fail(
                                                  new AgentRunError({ message: message.message }),
                                              )
                                            : message._tag === 'Event'
                                              ? Effect.succeed(message.event)
                                              : Effect.die('unreachable'),
                                    ),
                                    Stream.takeUntil((event) => event._tag === 'Finished'),
                                ),
                            ),
                        );
                    }),
                ),

            Abort: () => agent.abort,

            Watch: () =>
                Stream.unwrap(
                    PubSub.subscribe(runtime.bus).pipe(
                        Effect.map((subscription) =>
                            Stream.fromSubscription(subscription).pipe(
                                Stream.filterMap((message) =>
                                    message._tag === 'Completed'
                                        ? Result.succeed(message.completion)
                                        : Result.failVoid,
                                ),
                            ),
                        ),
                    ),
                ),

            WatchNotices: ({ surface, since }) => notices.watch(surface, since),

            CheckUpdate: ({ apply }) =>
                Effect.gen(function* () {
                    const { latest, problem } = yield* askForUpdate(updater.check);
                    let applied = false;
                    if (apply && latest) {
                        applied = yield* updater.apply(latest).pipe(
                            Effect.as(true),
                            Effect.catch((error) =>
                                Effect.logError(`Update failed: ${error.message}`).pipe(
                                    Effect.as(false),
                                ),
                            ),
                        );
                        if (applied) yield* Ref.set(control.pendingUpdate, latest);
                    }
                    return new UpdateInfo({
                        current: VERSION,
                        latest,
                        installMethod: updater.installMethod,
                        applied,
                        problem,
                    });
                }),

            Agents: () =>
                Effect.gen(function* () {
                    const running = new Set(yield* runtime.running);
                    const pending = yield* inbox.pendingByThread;
                    return yield* Effect.forEach(yield* agents.list, (agent) =>
                        agentInfo(agent, {
                            running: running.has(threadOf(agent.name)),
                            pending: pending[threadOf(agent.name)] ?? 0,
                        }),
                    );
                }),
            SaveAgent: ({ name, purpose, connections: owned, ...settings }) =>
                Effect.gen(function* () {
                    const unknown = yield* unknownModel([settings.model, settings.triageModel]);
                    if (unknown)
                        return yield* new AgentError({
                            message: `"${splitModel(unknown).id}" isn't a model you're logged in to.`,
                        });
                    const saved = yield* agents
                        .save({ name, purpose, connections: owned ?? undefined, settings })
                        .pipe(
                            Effect.mapError((error) => new AgentError({ message: error.message })),
                        );
                    const pending = yield* inbox.pendingByThread;
                    return yield* agentInfo(saved, {
                        running: (yield* runtime.running).includes(threadOf(name)),
                        pending: pending[threadOf(name)] ?? 0,
                    });
                }),
            RemoveAgent: ({ name }) =>
                agents
                    .remove(name)
                    .pipe(Effect.mapError((error) => new AgentError({ message: error.message }))),
            MemoryFiles: ({ agent }) => onMemory(() => memory.list(agent)),
            ReadMemory: ({ agent, path }) => onMemory(() => memory.read(agent, path)),
            WriteMemory: ({ agent, path, content }) =>
                onMemory(() => memory.write(agent, path, content)),
            RenameMemory: ({ agent, from, to }) => onMemory(() => memory.rename(agent, from, to)),
            DeleteMemory: ({ agent, path }) => onMemory(() => memory.remove(agent, path)),
            Approvals: () => pendingApprovals,
            WatchApprovals: () =>
                approvalWatch.watch.pipe(Stream.mapEffect(() => pendingApprovals)),
            Decide: ({ id, approve, secrets }) =>
                answerApproval(
                    id,
                    approve,
                    (thread) => Effect.runPromise(workspaceOf(thread)),
                    secrets,
                ).pipe(
                    Effect.catchTag('SecretsNeeded', (error) =>
                        Effect.fail(new AgentError({ message: error.message })),
                    ),
                    Effect.flatMap((decided) =>
                        decided
                            ? Effect.void
                            : Effect.fail(
                                  new AgentError({
                                      message: `There's no request #${id} waiting: it was answered already, or never asked.`,
                                  }),
                              ),
                    ),
                ),
            Inbox: ({ agent, limit }) =>
                inbox.list({ thread: agent ? threadOf(agent) : undefined, limit }).pipe(
                    Effect.map((items) =>
                        items.map(
                            (item) =>
                                new InboxEntry({
                                    id: item.id,
                                    thread: item.thread,
                                    source: item.source,
                                    prompt: item.prompt,
                                    status: item.status,
                                    createdAt: item.createdAt,
                                    finishedAt: item.finishedAt ?? null,
                                    error: item.error ?? null,
                                    result: item.result ?? null,
                                    label: item.label ?? null,
                                }),
                        ),
                    ),
                ),
            Outbox: ({ agent, limit }) =>
                outbox.list({ thread: agent ? threadOf(agent) : undefined, limit }).pipe(
                    Effect.map((messages) =>
                        messages.map(
                            (message) =>
                                new OutboxEntry({
                                    id: message.id,
                                    thread: message.thread,
                                    kind: message.kind,
                                    text: message.text,
                                    status:
                                        message.extra?.alert?.local && message.status === 'sent'
                                            ? 'local'
                                            : message.status,
                                    ...(message.extra?.alert
                                        ? {
                                              alert: message.extra.alert.source,
                                              ...(message.extra.alert.summary
                                                  ? { alertSummary: message.extra.alert.summary }
                                                  : {}),
                                          }
                                        : {}),
                                    attempts: message.attempts,
                                    createdAt: message.createdAt,
                                    sentAt: message.sentAt ?? null,
                                    error: message.error ?? null,
                                }),
                        ),
                    ),
                ),
            Timers: ({ agent }) =>
                timers.list(agent ? threadOf(agent) : undefined).pipe(
                    Effect.map((active) =>
                        active.map(
                            (timer) =>
                                new TimerInfo({
                                    id: timer.id,
                                    thread: timer.thread,
                                    name: timer.name ?? null,
                                    kind: timer.kind,
                                    cron: timer.cron ?? null,
                                    prompt: timer.prompt,
                                    nextRunAt: timer.nextRunAt,
                                }),
                        ),
                    ),
                ),
            Runs: ({ agent, limit }) =>
                telemetry.runs({ thread: agent ? threadOf(agent) : undefined, limit }).pipe(
                    Effect.map((runs) =>
                        runs.map(
                            (run) =>
                                new RunInfo({
                                    ...run,
                                    error: run.error ?? null,
                                    sources: [...run.sources],
                                    tools: [...run.tools],
                                }),
                        ),
                    ),
                ),
            Logs: ({ level, limit }) =>
                telemetry
                    .logs({ level: level ?? undefined, limit })
                    .pipe(Effect.map((logs) => logs.map((record) => new LogEntry(record)))),
            State: () =>
                state.all.pipe(Effect.map((all) => all.map((value) => new NamedValueInfo(value)))),
            SetNamedValue: ({ name, value }) =>
                STATE_NAME.test(name)
                    ? state.set(name, value ?? null, 'you')
                    : Effect.fail(
                          new AgentError({
                              message: `"${name}" can't be a named value: use letters, digits, - and _, starting with a letter.`,
                          }),
                      ),
            Models: () =>
                Effect.gen(function* () {
                    const config = yield* live.current;
                    const available = yield* agent.models.pipe(
                        Effect.mapError((error) => new AgentError({ message: error.message })),
                    );
                    const pick = <T extends { readonly model?: string | undefined }>(
                        entries: Readonly<Record<string, T>> | undefined,
                    ) =>
                        Object.fromEntries(
                            Object.entries(entries ?? {}).flatMap(([name, entry]) =>
                                entry.model ? [[name, entry.model]] : [],
                            ),
                        );
                    const decision = yield* agent.decisionModels.pipe(
                        Effect.catch(() => Effect.succeed([])),
                    );
                    return {
                        available: [...available],
                        decision: [...decision],
                        judge: config.judgeModel ?? null,
                        daemon: config.model ?? null,
                        agents: pick(config.agents),
                        connections: pick(config.connections),
                    };
                }),
            ChatDefault: () =>
                agent.chatDefault.pipe(
                    Effect.mapError((error) => new AgentError({ message: error.message })),
                ),
            SetChatDefault: ({ model, thinking }) =>
                Effect.gen(function* () {
                    if (model) {
                        // As for SetModel: a model you aren't logged in to would only fail later.
                        const available = yield* agent.models.pipe(
                            Effect.catch(() =>
                                Effect.succeed([] as ReadonlyArray<{ id: string; name: string }>),
                            ),
                        );
                        if (available.length > 0 && !available.some((m) => m.id === model))
                            return yield* new AgentError({
                                message: `"${model}" isn't a model you're logged in to.`,
                            });
                    }
                    return yield* agent.setChatDefault({ model, thinking });
                }).pipe(
                    Effect.mapError((error) =>
                        error instanceof AgentError
                            ? error
                            : new AgentError({ message: error.message }),
                    ),
                ),
            SetModel: ({ agent: name, connection, model }) =>
                Effect.gen(function* () {
                    if (!model) return;
                    // A typo would only show up as a warning at the next run, so refuse it here.
                    const available = yield* agent.models.pipe(
                        Effect.catch(() =>
                            Effect.succeed([] as ReadonlyArray<{ id: string; name: string }>),
                        ),
                    );
                    const { id } = splitModel(model);
                    if (available.length > 0 && !available.some((m) => m.id === id)) {
                        const near = available
                            .filter((m) => m.id.includes(id.split('/').at(-1) ?? id))
                            .map((m) => m.id);
                        return yield* new AgentError({
                            message: `"${id}" isn't a model you're logged in to.${near.length ? ` Did you mean ${near.slice(0, 3).join(', ')}?` : ' `models` lists them.'}`,
                        });
                    }
                }).pipe(
                    Effect.andThen(
                        Effect.tryPromise({
                            try: async () => {
                                const set = <T extends object>(entry: T) => {
                                    const { model: _, ...rest } = entry as T & { model?: string };
                                    return model ? { ...rest, model } : rest;
                                };
                                await updateConfig(paths, (config) => {
                                    if (connection) {
                                        const entry = config.connections?.[connection];
                                        if (!entry)
                                            throw new Error(
                                                `Nothing is connected as "${connection}".`,
                                            );
                                        return {
                                            ...config,
                                            connections: {
                                                ...config.connections,
                                                [connection]: set(entry),
                                            },
                                        };
                                    }
                                    if (name && name !== 'main') {
                                        const entry = config.agents?.[name];
                                        if (!entry) throw new Error(`There is no agent "${name}".`);
                                        return {
                                            ...config,
                                            agents: { ...config.agents, [name]: set(entry) },
                                        };
                                    }
                                    return set(config);
                                });
                            },
                            catch: (error) =>
                                new AgentError({
                                    message: error instanceof Error ? error.message : String(error),
                                }),
                        }),
                    ),
                ),
            Stats: () =>
                Effect.all([telemetry.snapshot, limits.today, limits.current]).pipe(
                    Effect.map(([snapshot, today, set]) => {
                        const find = (metric: { readonly id: string }) =>
                            snapshot.find((s) => s.id === metric.id);
                        const counts = (metric: { readonly id: string }) => {
                            const found = find(metric);
                            return found?.type === 'Frequency'
                                ? [...found.state.occurrences]
                                      .map(([name, count]) => ({ name, count }))
                                      .sort((a, b) => b.count - a.count)
                                : [];
                        };
                        const runs = counts(metrics.runs);
                        const seconds = find(metrics.runSeconds);
                        const histogram =
                            seconds?.type === 'Histogram' && seconds.state.count > 0
                                ? seconds.state
                                : undefined;
                        return new StatsInfo({
                            since: control.info.startedAt,
                            runs: runs.reduce((sum, r) => sum + r.count, 0),
                            failed: runs
                                .filter((r) => r.name.endsWith(':failed'))
                                .reduce((sum, r) => sum + r.count, 0),
                            averageSeconds: histogram ? histogram.sum / histogram.count : null,
                            slowestSeconds: histogram ? histogram.max : null,
                            tools: counts(metrics.tools),
                            events: counts(metrics.events),
                            deliveries: counts(metrics.deliveries),
                            today: {
                                ...today,
                                dailyTokens: set.dailyTokens ?? null,
                                dailyCost: set.dailyCost ?? null,
                            },
                        });
                    }),
                ),
            Connections: () => connections.list,
            Workflows: () =>
                Effect.gen(function* () {
                    const config = yield* live.current;
                    return yield* Effect.forEach(
                        Object.entries(config.workflows ?? {}),
                        ([name, w]) => workflowInfo(config, name, w),
                    );
                }).pipe(Effect.provideService(WorkflowRuns, workflowRuns)),
            SaveWorkflow: ({ name, workflow: raw }) =>
                Effect.gen(function* () {
                    const checked = checkWorkflow(yield* live.current, name, raw);
                    if ('problem' in checked)
                        return yield* new AgentError({ message: checked.problem });
                    const next = yield* saveWorkflow(paths, name, checked.workflow);
                    return yield* workflowInfo(next, name, checked.workflow);
                }).pipe(Effect.provideService(WorkflowRuns, workflowRuns)),
            RemoveWorkflow: ({ name }) =>
                removeWorkflow(paths, name).pipe(
                    Effect.provideService(WorkflowRuns, workflowRuns),
                    Effect.mapError((error) => new AgentError({ message: error.message })),
                ),
            WorkflowTemplates: () =>
                Effect.promise(() => discoverWorkflowTemplates(paths, (m) => console.warn(m))).pipe(
                    Effect.map((found) =>
                        [...found.values()].map(({ template, origin }) => ({
                            name: template.name,
                            summary: template.summary,
                            origin,
                            fields: template.fields.map((field) => new FieldInfo(field)),
                        })),
                    ),
                ),
            BuildWorkflow: ({ template, settings }) =>
                Effect.gen(function* () {
                    const found = yield* Effect.promise(() =>
                        discoverWorkflowTemplates(paths, () => undefined),
                    );
                    const offer = found.get(template);
                    if (!offer)
                        return yield* new AgentError({
                            message: `No installed package offers a workflow called ${template}.`,
                        });
                    const built = yield* Effect.try({
                        try: () => offer.template.build(settings as Record<string, unknown>),
                        catch: (e) =>
                            new AgentError({
                                message: `Its settings don't fit: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`,
                            }),
                    });
                    const workflow = { ...built, from: offer.origin };
                    const checked = checkWorkflow(
                        yield* live.current,
                        template.replace(/[^a-z0-9-]/g, '-'),
                        workflow,
                    );
                    return {
                        workflow,
                        problems: 'problem' in checked ? [checked.problem] : [],
                    };
                }),
            SampleWorkflowEvent: ({ name }) =>
                Effect.gen(function* () {
                    const config = yield* live.current;
                    const workflow = config.workflows?.[name];
                    if (!workflow)
                        return yield* Effect.fail(
                            new AgentError({ message: `There's no workflow called ${name}.` }),
                        );
                    const recent: Record<string, ReadonlyArray<string>> = {};
                    for (const node of Object.values(workflow.nodes))
                        if (node.type === 'start' && node.signal)
                            recent[node.signal] = (yield* connections
                                .recent(node.signal)
                                .pipe(Effect.orElseSucceed(() => []))).map((v) => v.text);
                    return yield* agent
                        .sample(sampleBrief(config, name, workflow, recent))
                        .pipe(
                            Effect.mapError((error) => new AgentError({ message: error.message })),
                        );
                }),
            RunWorkflow: ({ name, text, details }) =>
                workflows
                    .runNow(name, text ?? '', details)
                    .pipe(Effect.mapError((error) => new AgentError({ message: error.message }))),
            WorkflowRuns: ({ name, limit }) =>
                workflowRuns.recent(name, Math.min(limit ?? 20, 100)).pipe(
                    Effect.map((runs) =>
                        runs.map((run) => ({
                            id: run.id,
                            status: run.status,
                            event: { text: run.event.text, source: run.event.source },
                            at: run.createdAt,
                            ...(run.finishedAt ? { finishedAt: run.finishedAt } : {}),
                            ...(run.error ? { error: run.error } : {}),
                            ...(run.status === 'waiting' && run.waitingFor?.kind === 'answer'
                                ? { question: run.waitingFor.question }
                                : {}),
                            steps: run.steps.map((step) => ({
                                node: step.node,
                                outcome: step.outcome,
                                ...(step.output ? { output: step.output } : {}),
                                at: step.createdAt,
                            })),
                        })),
                    ),
                ),
            AnswerWorkflow: ({ run, yes }) => workflows.answer(run, yes),
            Apps: () => apps.list,
            App: ({ name }) => apps.read(name).pipe(Effect.mapError(appError)),
            SaveApp: ({ name, entry, html, files }) =>
                apps.save(name, entry, html, files).pipe(Effect.mapError(appError)),
            AppVersions: ({ name }) => apps.versions(name),
            RevertApp: ({ name, at }) => apps.revert(name, at).pipe(Effect.mapError(appError)),
            BuildApp: ({ files }) =>
                apps.build(files).pipe(
                    Effect.map((errors) => ({ errors })),
                    Effect.mapError(appError),
                ),
            RemoveApp: ({ name }) => apps.remove(name).pipe(Effect.mapError(appError)),
            WatchApp: ({ name }) => apps.watch(name).pipe(Stream.mapError(appError)),
            AppCall: ({ app, method, args }) =>
                apps.call(app, method, args).pipe(Effect.mapError(appError)),
            WatchPages: () => pages.requests,
            AnswerPage: ({ id, value, error, missing }) =>
                pages.answer(id, {
                    ...(error === undefined ? { value } : { error }),
                    ...(missing ? { missing } : {}),
                }),
            WriteApp: ({ app, id, data, merge }) =>
                Effect.gen(function* () {
                    const config = yield* live.current;
                    if (!config.apps?.[app])
                        return yield* new AgentError({ message: `There's no app called ${app}.` });
                    yield* outbox.enqueue({
                        thread: appSignal(app),
                        text:
                            typeof data.title === 'string'
                                ? data.title
                                : JSON.stringify(data).slice(0, 200),
                        extra: {
                            record: {
                                ...(id ? { id } : {}),
                                data,
                                ...(merge === undefined ? {} : { merge }),
                                // From sedge in a chat (the terminal's or the desktop app's).
                                by: { kind: 'sedge', from: ['chat'] },
                            },
                        },
                    });
                    yield* wakeDispatcher;
                }),
            AskPage: ({ app, op, input }) =>
                pages.ask(app, op, input).pipe(Effect.mapError(appError)),
            McpConfig: () =>
                Effect.tryPromise({
                    try: async () => ({ file: mcpFile(), servers: await mcpServers() }),
                    catch: (e) => new AgentError({ message: String(e) }),
                }),
            AddMcpServer: ({ name, server, secrets }) =>
                Effect.gen(function* () {
                    const spec = server as McpServerSpec;
                    const problems = mcpProblems(name, spec);
                    if (problems.length > 0)
                        return yield* new AgentError({ message: problems.join(' ') });
                    yield* Effect.tryPromise({
                        try: () => addMcpServer(paths, name, spec, secrets),
                        catch: (e) =>
                            new AgentError({ message: e instanceof Error ? e.message : String(e) }),
                    });
                    const states = yield* agent.mcp.reload.pipe(
                        Effect.mapError((e) => new AgentError({ message: e.message })),
                    );
                    return states.find((s) => s.name === name)?.status ?? 'not connected';
                }),
            RemoveMcpServer: ({ name }) =>
                Effect.gen(function* () {
                    const removed = yield* Effect.promise(() => removeMcpServer(paths, name));
                    if (!removed)
                        return yield* new AgentError({
                            message: `There's no MCP server called ${name}.`,
                        });
                    yield* agent.mcp.reload.pipe(Effect.ignore);
                }),
            SaveMcpServer: ({ name, server }) =>
                Effect.gen(function* () {
                    yield* Effect.tryPromise({
                        try: () => saveMcpServer(name, server),
                        catch: (e) =>
                            new AgentError({ message: e instanceof Error ? e.message : String(e) }),
                    });
                    const states = yield* agent.mcp.reload.pipe(
                        Effect.mapError((e) => new AgentError({ message: e.message })),
                    );
                    return states.find((s) => s.name === name)?.status ?? 'saved';
                }),
            PrepareMcpSignIn: ({ name }) =>
                Effect.tryPromise({
                    try: () => prepareMcpSignIn(name),
                    catch: (e) =>
                        new AgentError({ message: e instanceof Error ? e.message : String(e) }),
                }),
            Browser: ({ args }) => browser.run(args).pipe(Effect.mapError(appError)),
            BrowserStatus: () => browser.status,
            Dashboards: () => apps.dashboards,
            SaveDashboard: ({ name, dashboard }) =>
                apps.saveDashboard(name, dashboard).pipe(Effect.mapError(appError)),
            RemoveDashboard: ({ name }) =>
                apps.removeDashboard(name).pipe(Effect.mapError(appError)),
            Skills: () => skillCall(() => listSkills()),
            SearchSkills: ({ query }) => skillCall(() => findSkills(query)),
            PreviewSkills: ({ source }) => skillCall(() => previewSource(source)),
            InstallSkills: ({ source, skills }) =>
                skillCall(() => installFrom(source, skills)).pipe(
                    Effect.tap((names) =>
                        Effect.logInfo(`Skills installed from ${source}: ${names.join(', ')}`),
                    ),
                ),
            RemoveSkill: ({ name }) =>
                skillCall(() => removeInstalled(name)).pipe(
                    Effect.tap(() => Effect.logInfo(`Skill ${name} removed`)),
                ),
            UpdateSkills: ({ name }) => skillCall(() => updateInstalled(name)),
            Kinds: () => connections.kinds,
            McpServers: () =>
                agent.mcp.servers.pipe(
                    Effect.mapError((error) => new AgentError({ message: error.message })),
                ),
            McpTools: ({ server }) =>
                agent.mcp
                    .tools(server)
                    .pipe(Effect.mapError((error) => new AgentError({ message: error.message }))),
            CheckSettings: ({ kind, settings }) => connections.check(kind, settings),
            Connect: (input) => connections.connect(input),
            Disconnect: ({ name }) => connections.disconnect(name),
            UpdateSignal: ({ name, agent: owner, ...changes }) =>
                Effect.gen(function* () {
                    if (Object.keys(changes).length > 0) yield* connections.update(name, changes);
                    // `null` or `main` gives it back to main.
                    if (owner !== undefined)
                        yield* connections
                            .assign(name, owner ?? MAIN)
                            .pipe(
                                Effect.mapError(
                                    (error) => new ConnectionError({ message: error.message }),
                                ),
                            );
                }),
            SignalEvents: ({ name }) =>
                connections.recent(name).pipe(
                    Effect.flatMap((verdicts) =>
                        Effect.forEach(verdicts, ({ externalId, ...verdict }) =>
                            externalId === undefined
                                ? Effect.succeed(verdict)
                                : inbox.find(name, externalId).pipe(
                                      Effect.map((item) => ({
                                          ...verdict,
                                          result:
                                              item === undefined
                                                  ? null
                                                  : item.status === 'done'
                                                    ? (item.result ?? null)
                                                    : item.status === 'failed'
                                                      ? `failed: ${item.error ?? ''}`
                                                      : item.status,
                                      })),
                                  ),
                        ),
                    ),
                ),
            TestSignal: ({ name, text, details }) =>
                connections.test(name, details === undefined ? { text } : { text, details }),
            Invite: ({ name }) => connections.invite(name),
            AddKind: ({ name, code }) => connections.addKind(name, code),
            ReloadKinds: () => connections.reloadKinds,
            AccountProviders: () => Effect.sync(builtInAccounts),
            Accounts: () => connections.accounts,
            ReadConfig: () =>
                Effect.tryPromise({
                    try: () => loadConfig(paths),
                    catch: (error) => new AgentError({ message: String(error) }),
                }).pipe(
                    Effect.map((config) => ({
                        config,
                        editable: [...EDITABLE],
                        onRestart: [...ON_RESTART],
                    })),
                ),
            UpdateConfig: ({ changes }) =>
                Effect.gen(function* () {
                    // A typo in a model would only show up at the next run: refuse it here.
                    const unknown = yield* unknownModel(
                        MODEL_KEYS.map((key) =>
                            typeof changes[key] === 'string' ? (changes[key] as string) : undefined,
                        ),
                    );
                    if (unknown)
                        return yield* new AgentError({
                            message: `"${splitModel(unknown).id}" isn't a model you're logged in to.`,
                        });
                    return yield* Effect.tryPromise({
                        try: async () => {
                            let restart: string[] = [];
                            await updateConfig(paths, (config) => {
                                const applied = applyChanges(config, changes);
                                if ('error' in applied) throw new Error(applied.error);
                                restart = [...applied.restart];
                                return applied.next;
                            });
                            return { restart };
                        },
                        catch: (error) =>
                            new AgentError({
                                message: error instanceof Error ? error.message : String(error),
                            }),
                    });
                }),
            PlanExtensionSetup: (input) =>
                Effect.gen(function* () {
                    // A single text transformation, without a conversation, tools or agent turn.
                    const answer = yield* agent.extensionPlan(input).pipe(
                        Effect.timeout('40 seconds'),
                        Effect.orElseSucceed(() => null),
                    );
                    if (answer?.spent) yield* limits.spend(answer.spent);
                    return answer?.plan ?? null;
                }),
            ChatTitle: ({ text }) =>
                Effect.gen(function* () {
                    const config = yield* live.current;
                    const named = yield* agent
                        .title(text, config.titleModel ?? config.triageModel)
                        .pipe(Effect.catch(() => Effect.succeed({ title: fallbackTitle(text) })));
                    if ('spent' in named && named.spent) yield* limits.spend(named.spent);
                    return { title: named.title };
                }),
            Post: ({ thread, text, files = [] }) =>
                Effect.gen(function* () {
                    const known = Object.keys((yield* live.current).agents ?? {});
                    if (!postable(thread, known))
                        return yield* new AgentError({
                            message: `"${thread}" isn't one of the daemon's conversations.`,
                        });
                    if (text.trim() === '' && files.length === 0)
                        return yield* new AgentError({ message: 'Nothing to send.' });
                    // Its agent's workspace: where the run works, and where what came with it is kept.
                    const folder = yield* workspaceOf(thread);
                    const kept = yield* Effect.tryPromise({
                        try: () => keepPosted(folder, files),
                        catch: (error) =>
                            new AgentError({
                                message: error instanceof Error ? error.message : String(error),
                            }),
                    });
                    const item = yield* inbox.enqueue({
                        source: 'app',
                        thread,
                        prompt: `${text}${kept.text}`.trim(),
                        cwd: folder,
                        ...(kept.images.length ? { images: kept.images } : {}),
                    });
                    if (!item) return yield* new AgentError({ message: 'Not queued.' });
                    yield* worker.wake;
                    return { id: item.id };
                }),
            ModelProviders: () =>
                agent.providers.pipe(
                    Effect.mapError((error) => new AgentError({ message: error.message })),
                ),
            // The sign-in runs for as long as the stream is open: closing it cancels the sign-in.
            StartModelSignIn: ({ provider, method }) =>
                Stream.callback<ModelSignInStep, AgentError>((queue) =>
                    agent
                        .signIn(provider, method, (step) => {
                            Queue.offerUnsafe(queue, signInStep(step));
                        })
                        .pipe(
                            Effect.matchEffect({
                                onSuccess: (done) =>
                                    Effect.sync(() => {
                                        Queue.offerUnsafe(queue, {
                                            _tag: 'SignedIn',
                                            ...done,
                                        });
                                        Queue.endUnsafe(queue);
                                    }),
                                onFailure: (error) =>
                                    Queue.fail(queue, new AgentError({ message: error.message })),
                            }),
                            Effect.forkScoped,
                        ),
                ),
            AnswerModelSignIn: ({ id, value, cancel }) =>
                Effect.gen(function* () {
                    if (!cancel && value === undefined)
                        return yield* new AgentError({ message: 'Give a value, or cancel.' });
                    const open = yield* agent
                        .answerSignIn(id, cancel ? { cancel: true } : { value: value! })
                        .pipe(
                            Effect.mapError((error) => new AgentError({ message: error.message })),
                        );
                    if (!open)
                        return yield* new AgentError({
                            message: "That question isn't open any more.",
                        });
                }),
            SignOutModel: ({ provider }) =>
                agent
                    .signOut(provider)
                    .pipe(Effect.mapError((error) => new AgentError({ message: error.message }))),
            LocalModels: () =>
                localModels.status.pipe(
                    Effect.map((status) => ({
                        ...status,
                        models: status.models.map((model) => ({
                            ...model,
                            vision: model.vision !== undefined,
                        })),
                    })),
                    Effect.mapError(localModelError),
                ),
            SearchLocalModels: ({ query }) =>
                localModels.search(query ?? '').pipe(
                    Effect.map((hits) =>
                        hits.map((hit) => ({ ...hit, vision: hit.vision.length > 0 })),
                    ),
                    Effect.mapError(localModelError),
                ),
            BrowseLocalModels: ({ query, format, cursor }) =>
                localModels.browse(query, format, cursor).pipe(Effect.mapError(localModelError)),
            DownloadLocalModel: ({ repo, quant }) =>
                localModels.download(repo, quant).pipe(
                    Effect.map((id) => ({ id })),
                    Effect.mapError(localModelError),
                ),
            PauseLocalModel: ({ id, resume }) =>
                (resume ? localModels.resume(id) : localModels.pause(id)).pipe(
                    Effect.mapError(localModelError),
                ),
            RemoveLocalModel: ({ id }) =>
                localModels.remove(id).pipe(
                    Effect.mapError(localModelError),
                    // sedge can't go on thinking with it: back to having none, which the app says.
                    Effect.andThen(
                        Effect.promise(() =>
                            forgetModels(paths, (model) => model === `${LOCAL_PROVIDER}/${id}`),
                        ),
                    ),
                ),
            Endpoints: () => Effect.sync(() => readEndpoints(paths.home).map(endpointInfo)),
            FindServers: () =>
                Effect.promise(() =>
                    findServers(readEndpoints(paths.home).map((each) => each.url)),
                ),
            AddEndpoint: ({ name, url, key, models }) =>
                Effect.gen(function* () {
                    if (!name.trim()) return yield* new AgentError({ message: 'Give it a name.' });
                    const secret = key?.trim() || undefined;
                    const found = yield* Effect.tryPromise({
                        try: () => findModels(url, secret, models ?? []),
                        catch: (error) =>
                            new AgentError({
                                message: error instanceof Error ? error.message : String(error),
                            }),
                    });
                    const endpoint = {
                        id: endpointId(name),
                        name: name.trim(),
                        key: !!secret,
                        ...found,
                    };
                    const before = readEndpoints(paths.home).find((e) => e.id === endpoint.id);
                    yield* Effect.promise(() => saveEndpoint(paths.home, endpoint));
                    // The key goes where pi's own sign-in puts one: it asks, and this answers.
                    if (secret) {
                        const context = yield* Effect.context<never>();
                        yield* agent
                            .signIn(endpoint.id, 'api_key', (step) => {
                                if (step._tag === 'Ask')
                                    Effect.runForkWith(context)(
                                        agent.answerSignIn(step.id, { value: secret }),
                                    );
                            })
                            .pipe(
                                Effect.tapError(() =>
                                    Effect.promise(() =>
                                        before
                                            ? saveEndpoint(paths.home, before)
                                            : dropEndpoint(paths.home, endpoint.id),
                                    ),
                                ),
                                Effect.mapError(
                                    (error) => new AgentError({ message: error.message }),
                                ),
                            );
                    } else if (before?.key) yield* agent.signOut(endpoint.id).pipe(Effect.ignore);
                    return endpointInfo(endpoint);
                }),
            RemoveEndpoint: ({ id }) =>
                Effect.gen(function* () {
                    const endpoint = readEndpoints(paths.home).find((each) => each.id === id);
                    if (!endpoint)
                        return yield* new AgentError({ message: 'That endpoint is gone already.' });
                    if (endpoint.key) yield* agent.signOut(id).pipe(Effect.ignore);
                    yield* Effect.promise(() => dropEndpoint(paths.home, id));
                    yield* Effect.promise(() =>
                        forgetModels(paths, (model) => model.startsWith(`${id}/`)),
                    );
                }),
            JudgeCall: ({ tool, call, task, cwd }) =>
                Effect.gen(function* () {
                    const config = yield* live.current;
                    const verdict = yield* agent
                        .judge(
                            { tool, call, ...(task ? { task } : {}), ...(cwd ? { cwd } : {}) },
                            config.judgeModel ?? config.triageModel,
                        )
                        .pipe(
                            Effect.mapError((error) => new AgentError({ message: error.message })),
                        );
                    if (verdict.spent) yield* limits.spend(verdict.spent);
                    yield* Effect.logInfo(
                        `judge ${verdict.model ?? ''}: ${verdict.verdict} ${tool} (${verdict.reason})`,
                    );
                    return {
                        verdict: verdict.verdict,
                        reason: verdict.reason,
                        ...(verdict.model ? { model: verdict.model } : {}),
                    };
                }),
            JudgeGoal: ({ goal, answer }) =>
                Effect.gen(function* () {
                    const judged = yield* judgeGoal(
                        agent,
                        goal,
                        answer,
                        (yield* live.current).triageModel,
                    );
                    if (judged.spent) yield* limits.spend(judged.spent);
                    return { verdict: judged.verdict, reason: judged.reason };
                }),
            Emit: ({ name, text, details }) =>
                connections.emit(name, details === undefined ? { text } : { text, details }),
            StartSignIn: (input) => connections.startSignIn(input),
            FinishSignIn: ({ id }) => connections.finishSignIn(id),
            CancelSignIn: ({ id }) => connections.cancelSignIn(id),
            SignOut: ({ name }) => connections.signOut(name),

            // Answer first, then stop: the reply must leave before the socket closes.
            Shutdown: ({ restart }) =>
                Deferred.succeed(control.shutdown, { restart }).pipe(
                    Effect.delay('50 millis'),
                    Effect.forkDetach,
                    Effect.asVoid,
                ),
        });
    }),
);

/** When sedge's default model is one that's gone, it's back to having none, which the app says. */
const forgetModels = async (paths: SedgePaths, gone: (model: string) => boolean) => {
    const { model, ...config } = await loadConfig(paths);
    if (model && gone(splitModel(model).id)) await saveConfig(paths, config);
};

const endpointInfo = (endpoint: Endpoint) => ({
    ...endpoint,
    models: endpoint.models.map((model) => model.id),
});

const localModelError = (error: LocalModelError) => new AgentError({ message: error.message });

/** A sign-in step as the protocol carries it. */
const signInStep = (step: SignInStep): ModelSignInStep =>
    step._tag === 'Notify'
        ? { _tag: 'Notice', notice: step.event }
        : step._tag === 'Ask'
          ? { _tag: 'Question', id: step.id, question: step.prompt }
          : { _tag: 'Withdrawn', id: step.id };

export const ServerLive = (paths: SedgePaths) =>
    RpcServer.layer(SedgeRpcs).pipe(
        Layer.provide(HandlersLive),
        Layer.provide(RpcServer.layerProtocolSocketServer),
        Layer.provide(RpcSerialization.layerNdjson),
        Layer.provide(BunSocketServer.layer({ path: paths.socket })),
    );
