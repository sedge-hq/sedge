import { dirname } from 'node:path';
import { Agent, type AgentConfig, defaultAgentConfig } from '@sedge-hq/agent';
import { isDevBuild, loadConfig, selfCommand, type SedgePaths, VERSION } from '@sedge-hq/core';
import { convertGrid } from './app-files';
import { Inbox, StoresLive } from '@sedge-hq/db';
import { DaemonInfo, PROTOCOL } from '@sedge-hq/protocol';
import { Deferred, Duration, Effect, Layer, Ref, Schedule } from 'effect';
import { mkdir, open, rename, stat } from 'node:fs/promises';
import { acquireDaemonLock, waitForExit } from './lock';
import { Agents } from './agents';
import { openTelemetry } from './telemetry';
import { Connections } from './connections';
import { DispatcherLive } from './dispatcher';
import { AppChanges, PageBridge } from './app-changes';
import { Apps } from './apps';
import { Browser } from './browser';
import { ApprovalWatch } from './approval-answers';
import { ApprovedCalls } from './approved-calls';
import { makeHost } from './host';
import { Limits } from './limits';
import { LocalModelStore } from './local-models';
import { AccountProblemsLive } from './account-problems';
import { Notices } from './notices';
import { SystemNotifier } from './system-notify';
import { configReader, LiveConfig } from './live-config';
import { ownWorkspace } from './agent-settings';
import { agentOf } from './threads';
import { privateGuard } from './private';
import { sedgeSandbox } from './sandbox';
import { State } from './state';
import { ensureMemory } from './memory';
import { ownProgram, type Program, untilReplaced } from './program';
import { Runtime, WorkerWake } from './runtime';
import { McpBridge } from './mcp-bridge';
import { mcpFile } from './mcp-config';
import { watchMcpFiles } from './mcp-watch';
import { Workflows, WorkflowWake } from './workflows';
import { DaemonControl, ServerLive, type ShutdownRequest } from './server';
import { daemonLog, startLoginService, startOnce } from './service';
import { spawnWithoutWindow } from './windows-spawn';
import { Settings } from './settings';
import { detectInstallMethod, Updater } from './updater';

const UPDATE_INTERVAL = Duration.hours(6);

/** Until no run is going and nothing waits in the inbox, so that a restart cuts nothing short. */
const untilIdle = Effect.gen(function* () {
    const runtime = yield* Runtime;
    const inbox = yield* Inbox;
    while ((yield* runtime.running).length > 0 || (yield* inbox.pendingCount) > 0) {
        yield* Effect.sleep('5 seconds');
    }
});

/** Restarts the daemon once its program was replaced by something other than its own updater. */
const restartWhenReplaced = (program: Program) =>
    Effect.gen(function* () {
        const control = yield* DaemonControl;
        const context = yield* Effect.context<Runtime | Inbox>();
        yield* untilReplaced(program, untilIdle.pipe(Effect.provideContext(context), Effect.orDie));
        yield* Deferred.succeed(control.shutdown, { restart: true });
    });

/**
 * Checks the registry on start and every six hours. A newer version is installed straight away
 * but only takes over once the agent is idle, so an update never cuts a run short. Set
 * `SEDGE_NO_UPDATE=1` to only report updates.
 */
const autoUpdate = Effect.gen(function* () {
    const updater = yield* Updater;
    const control = yield* DaemonControl;
    const enabled = !process.env.SEDGE_NO_UPDATE;

    const once = Effect.gen(function* () {
        if (yield* Ref.get(control.pendingUpdate)) return;
        const latest = yield* updater.check;
        if (!latest) return;
        if (!enabled) return yield* Effect.logInfo(`sedge ${latest} is available`);
        yield* Effect.logInfo(`Updating sedge ${VERSION} → ${latest}`);
        yield* updater.apply(latest);
        yield* Ref.set(control.pendingUpdate, latest);
        yield* untilIdle;
        yield* Deferred.succeed(control.shutdown, { restart: true });
    }).pipe(Effect.catch((error) => Effect.logWarning(`Update check failed: ${error.message}`)));

    yield* once.pipe(Effect.delay('30 seconds'), Effect.repeat(Schedule.spaced(UPDATE_INTERVAL)));
});

/**
 * Runs the daemon until a client asks it to stop (or the process gets SIGINT/SIGTERM), then
 * releases everything in reverse order: socket, worker, pi sessions, database, lock. Returns
 * whether it should be relaunched, which the caller does after this scope has closed.
 */
export const runDaemon = (
    paths: SedgePaths,
    options: { readonly loadPi?: AgentConfig['loadPi'] } = {},
) =>
    Effect.gen(function* () {
        const program = yield* ownProgram();
        const replaces = Number.parseInt(process.env.SEDGE_REPLACES_PID ?? '', 10);
        if (replaces) yield* waitForExit(replaces);

        // Under launchd/systemd, exiting just gets us relaunched into the same conflict, so a
        // supervised daemon waits for the lock instead of giving up.
        yield* acquireDaemonLock(paths).pipe(
            process.env.SEDGE_SUPERVISED
                ? Effect.retry({
                      while: (e) => e._tag === 'DaemonAlreadyRunning',
                      schedule: Schedule.spaced('2 seconds'),
                  })
                : (self) => self,
        );
        // One that waited may be from before an update: the new one takes over, not this one.
        if (yield* program.replaced) {
            yield* Effect.logInfo(
                `sedge was updated while ${VERSION} waited: starting the new one`,
            );
            return true;
        }

        const shutdown = yield* Deferred.make<ShutdownRequest>();
        const control = DaemonControl.of({
            info: new DaemonInfo({
                version: VERSION,
                pid: process.pid,
                startedAt: Date.now(),
                home: paths.home,
                protocol: PROTOCOL,
                installMethod: detectInstallMethod(paths),
            }),
            shutdown,
            pendingUpdate: yield* Ref.make<string | null>(null),
        });

        // A first desktop chat needs its working directory even if the daemon is still
        // reading config when the launcher times out. Projects may change it later.
        yield* Effect.promise(() => mkdir(paths.workspace, { recursive: true }));
        // Dashboards and app sizes from before 48 columns: on today's grid, once.
        yield* Effect.promise(() => convertGrid(paths));
        const config = yield* Effect.promise(() => loadConfig(paths));
        // Logs, run records and metrics, kept locally for `sedge dash`.
        const telemetry = yield* Effect.promise(() => openTelemetry(paths));
        yield* Effect.promise(() => ensureMemory(paths.memory));
        // Background runs may use a different directory from desktop chats.
        const workspace = config.workspace ?? paths.workspace;
        if (workspace !== paths.workspace)
            yield* Effect.promise(() => mkdir(workspace, { recursive: true }));

        // Stores and the worker wake-up first; channels, signals and the dispatcher on top of them;
        // the agent gets a host made of all of those; the runtime drives the agent.
        const base = Layer.mergeAll(
            telemetry,
            StoresLive(paths.database),
            WorkerWake.layer,
            ApprovalWatch.layer,
            McpBridge.layer,
            WorkflowWake.layer,
            AppChanges.layer,
            PageBridge.layer,
            Settings.layer(paths, config),
        );
        // What the user hears about, from every part below; OS pop-ups through this platform's.
        const noticed = Notices.layer.pipe(
            Layer.provide(SystemNotifier.layer),
            Layer.provideMerge(LiveConfig.layer),
            Layer.provideMerge(base),
        );
        const delivery = Agents.layer.pipe(
            Layer.provideMerge(Browser.layer),
            Layer.provideMerge(Limits.layer),
            Layer.provideMerge(DispatcherLive),
            Layer.provideMerge(Connections.layer),
            Layer.provideMerge(State.layer),
            Layer.provideMerge(noticed),
        );
        const readConfig = configReader(paths, config);
        const agent = Layer.unwrap(
            makeHost.pipe(
                Effect.map((host) =>
                    Agent.layer({
                        ...defaultAgentConfig(paths.home, workspace, host, options.loadPi),
                        sandbox: sedgeSandbox(paths, config, workspace),
                        piExtensions: config.piExtensions,
                        offLimits: privateGuard(paths, workspace).isPrivate,
                        // An agent's own workspace is as writable for its runs as sedge's is.
                        writable: async (thread) => {
                            const own = ownWorkspace(
                                await readConfig(),
                                agentOf(thread),
                                paths,
                                workspace,
                            );
                            return own ? [own] : [];
                        },
                    }),
                ),
            ),
        ).pipe(Layer.provide(delivery));
        const core = Apps.layer.pipe(
            Layer.provideMerge(Workflows.layer),
            Layer.provideMerge(Runtime.layer),
            Layer.provideMerge(ApprovedCalls.layer),
            Layer.provideMerge(agent),
            Layer.provideMerge(delivery),
        );
        const app = Layer.mergeAll(
            ServerLive(paths),
            AccountProblemsLive,
            Layer.effectDiscard(Effect.forkScoped(autoUpdate)),
            Layer.effectDiscard(Effect.forkScoped(restartWhenReplaced(program))),
            // Channels and signals reach the agent's MCP servers once it's up.
            Layer.effectDiscard(
                Effect.gen(function* () {
                    const bridge = yield* McpBridge;
                    yield* bridge.attach((yield* Agent).mcp);
                    // A server added or a sign-in finished (in a chat, the desktop app or a
                    // terminal): its tools come up without restarting sedge.
                    yield* Effect.acquireRelease(
                        Effect.sync(() => watchMcpFiles(dirname(mcpFile()), () => bridge.reload())),
                        (stop) => Effect.sync(stop),
                    );
                }),
            ),
        ).pipe(
            Layer.provide(core),
            Layer.provide(Updater.layer(paths)),
            Layer.provide(LocalModelStore.layer(paths)),
            Layer.provide(Layer.succeed(DaemonControl, control)),
        );

        yield* Layer.build(app);
        return yield* Effect.gen(function* () {
            yield* Effect.logInfo(
                `sedge ${VERSION}${isDevBuild ? ' (dev)' : ''} listening on ${paths.socket}`,
            );
            const request = yield* Deferred.await(shutdown);
            yield* Effect.logInfo(request.restart ? 'Restarting' : 'Stopping');
            return request.restart;
        }).pipe(Effect.provide(telemetry));
    }).pipe(Effect.scoped);

/**
 * Starts the daemon in the background and returns immediately: through this home's login service if
 * it has one, else by itself, its output going to `logs/daemon.log`. One the desktop app starts (or
 * that replaces it) is launchd's on macOS, so the app's Dock icon goes when you quit the app.
 */
export const startDaemon = (paths: SedgePaths, extra: Record<string, string> = {}) =>
    Effect.gen(function* () {
        if (yield* startLoginService(paths)) return;
        const env = { ...process.env, SEDGE_HOME: paths.home, ...extra };
        yield* Effect.promise(() => prepareLog(paths));
        const ofApp = process.platform === 'darwin' && process.env.SEDGE_INSTALLED_BY === 'desktop';
        if (ofApp && (yield* startOnce(paths, env))) return;
        yield* spawnDetachedDaemon(paths, env);
    });

/** Keeps one previous log and starts fresh past 10 MB, so the log can never fill a disk. */
const prepareLog = async (paths: SedgePaths) => {
    await mkdir(paths.logs, { recursive: true });
    const file = daemonLog(paths);
    const size = await stat(file).then(
        (s) => s.size,
        () => 0,
    );
    if (size > 10 * 1024 * 1024) await rename(file, `${file}.1`);
};

const spawnDetachedDaemon = (paths: SedgePaths, env: Record<string, string | undefined>) =>
    Effect.promise(async () => {
        // Detached, a Windows daemon would have no console, and each console program it runs would
        // flash up a window of its own: it gets a console with none instead (windows-spawn.ts).
        if (process.platform === 'win32') {
            spawnWithoutWindow(selfCommand('start', '--foreground'), {
                log: daemonLog(paths),
                env,
            });
            return;
        }
        const log = await open(daemonLog(paths), 'a');
        const child = Bun.spawn(selfCommand('start', '--foreground'), {
            stdin: 'ignore',
            stdout: log.fd,
            stderr: log.fd,
            env,
            detached: true,
        });
        child.unref();
        await log.close();
    });
