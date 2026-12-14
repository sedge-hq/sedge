import type * as PiModule from '@earendil-works/pi-coding-agent';
import type { AuthType, Models, ModelThinkingLevel } from '@earendil-works/pi-ai';
import {
    builtinSkills,
    keepProviders,
    type SedgeProvider,
    sedgeProviders,
    VERSION,
} from '@sedge-hq/core';
import {
    AgentRunError,
    type AgentEvent,
    type ExtensionBrief,
    type ExtensionPlan,
} from '@sedge-hq/protocol';
import { Context, Effect, Layer, Semaphore } from 'effect';
import { join } from 'node:path';
import { type ChatDefault, readChatDefault, writeChatDefault } from './chat-default';
import type { Durable, Item, ModelChoice, Spent } from './durable';
import { reportAt } from './report';
import type { AgentHost, RunContext } from './host';
import { loadPiExtensions, type PiExtensions } from './pi-extensions';
import type { Sandbox } from './sandbox';
import type { ModelProvider, SignInStep } from './sign-in';
import type { Decision, Triage, TriageEvent } from './triage';
import type { CallToJudge, Verdict } from './judge';
import type { McpAnswer, McpServerState } from './mcp';

export { THINKING_LEVELS, type ChatDefault } from './chat-default';
export type { AgentHost, Outgoing, RunContext, TimerSpec, ToolDecision } from './host';
export type { Item, ModelChoice, Spent } from './durable';
export type { Triage, TriageEvent } from './triage';
export { judgeCall, judgeModel, type CallToJudge, type Verdict } from './judge';
export type { McpAnswer, McpServerState } from './mcp';
export type { ModelProvider, SignInMethod, SignInStep } from './sign-in';
export { cleanTitle, decideAnswer, fallbackTitle, type Decision } from './triage';
export {
    type Sandbox,
    type SandboxPolicy,
    type SandboxSettings,
    canonical,
    resolveFrom,
    sandboxedCommand,
    sandboxedEnv,
    sandboxPolicy,
} from './sandbox';

type Pi = typeof PiModule;

export interface AgentConfig {
    /** pi's agent directory (auth.json, models.json, settings); pi's own default when unset. */
    readonly agentDir?: string | undefined;
    /** The durable store: conversations, runs and tool calls. */
    readonly file: string;
    /** Where runs work when nothing says otherwise. */
    readonly workspace: string;
    /**
     * Loads pi on the first run rather than at startup, so the daemon's socket is up in a fraction
     * of the time. The CLI passes one that runs pi's Bun setup first.
     */
    readonly loadPi: () => Promise<Pi>;
    /** Memory, outbox, timers and permissions, provided by the daemon. */
    readonly host: AgentHost;
    /** When set, commands run in the OS sandbox and file tools keep to its rules. */
    readonly sandbox?: Sandbox | undefined;
    /** Files no tool may read, sandbox or not: sedge's own. `ls`, `find` and `grep` skip them. */
    readonly offLimits?: ((path: string) => boolean) | undefined;
    /** Models and the model choice, for tests; pi's logins and default model otherwise. */
    readonly models?: () => Promise<{
        readonly models: Models;
        /** Brings `models` up to date with what changed since. */
        readonly refresh?: () => void;
        readonly choose: (cwd: string) => Promise<ModelChoice | undefined>;
        readonly skills?: (cwd: string) => string | undefined;
        readonly mcp?: { readonly file: string; readonly version: string };
        readonly piExtensions?: PiExtensions | undefined;
        readonly deviceId?: () => string;
    }>;
    /** pi extensions to load in the daemon's runs, by name or package; none unless listed. */
    readonly piExtensions?: ReadonlyArray<string> | undefined;
    /** What sedge adds to pi's providers: models on this computer, endpoints. Read for every run. */
    readonly providers?: (() => ReadonlyArray<SedgeProvider>) | undefined;
    /**
     * More folders the sandbox lets a thread's runs write to (its agent's own workspace), besides
     * the run's folder and what the sandbox always allows.
     */
    readonly writable?:
        | ((thread: string) => ReadonlyArray<string> | Promise<ReadonlyArray<string>>)
        | undefined;
}

export const defaultAgentConfig = (
    home: string,
    workspace: string,
    host: AgentHost,
    loadPi: () => Promise<Pi> = () => import('@earendil-works/pi-coding-agent'),
): AgentConfig => ({
    agentDir: process.env.SEDGE_AGENT_DIR,
    file: join(home, 'agent', 'durable.sqlite'),
    workspace,
    loadPi,
    host,
    providers: () => sedgeProviders(home),
});

export interface RunInput extends RunContext {
    /** Inbox items, each submitted with its id so a repeat after a restart is answered once. */
    readonly items: ReadonlyArray<Item>;
    /** A subagent's run: no messages to the user or other agents, no timers, no subagents. */
    readonly subagent?: boolean | undefined;
    /** Told what the run used once it ends, whether it answered or failed. */
    readonly onSpent?: ((spent: Spent) => void) | undefined;
    /** The model for this run, as `provider/model`; pi's default when unset or unavailable. */
    readonly model?: string | undefined;
    /** How hard the run thinks, unless its model setting names a level; pi's default otherwise. */
    readonly thinkingLevel?: ModelThinkingLevel | undefined;
    /** Tools the run's agent may not use: the model isn't offered them. */
    readonly hideTool?: ((toolName: string) => boolean) | undefined;
}

/**
 * Your pi logins (auth.json, OAuth subscriptions) and models.json, and the default model and
 * thinking level from pi's settings, read fresh for every run so a change in `sedge` applies.
 */
const piModels = async (config: AgentConfig) => {
    const pi = await config.loadPi();
    const agentDir = config.agentDir ?? pi.getAgentDir();
    const models = await pi.ModelRuntime.create({
        authPath: join(agentDir, 'auth.json'),
        modelsPath: join(agentDir, 'models.json'),
    });
    // They come and go while sedge runs, so they're looked at again before anything is asked of it.
    const refresh = keepProviders(models, () => config.providers?.() ?? []);
    refresh();
    // Before the model is chosen: a default model can come from an extension's provider.
    const piExtensions = config.piExtensions?.length
        ? await loadPiExtensions({
              pi,
              agentDir,
              cwd: config.workspace,
              names: config.piExtensions,
              modelRuntime: models,
              report: reportAt('agent'),
          })
        : undefined;
    const choose = async (cwd: string): Promise<ModelChoice | undefined> => {
        const settings = pi.SettingsManager.create(cwd, agentDir);
        const provider = settings.getDefaultProvider();
        const modelId = settings.getDefaultModel();
        const thinkingLevel = settings.getDefaultThinkingLevel();
        const level = thinkingLevel ? { thinkingLevel } : {};
        if (provider && modelId && models.getModel(provider, modelId)) {
            return { provider, modelId, ...level };
        }
        const [first] = await models.getAvailable();
        return first ? { provider: first.provider, modelId: first.id, ...level } : undefined;
    };
    // Skills as pi finds them (yours in the agent directory, the project's), listed the way pi
    // lists them; the agent reads one with its read tool.
    const skills = (cwd: string) => {
        const { skills: found } = pi.loadSkills({
            cwd,
            agentDir,
            // Sedge's own (apps, ui-sdk, the browser), beside yours.
            skillPaths: [builtinSkills()],
            includeDefaults: true,
        });
        const listed = found.filter((skill) => !skill.disableModelInvocation);
        return listed.length > 0 ? pi.formatSkillsForPrompt(listed, 'read') : undefined;
    };
    return {
        models: models as unknown as Models,
        refresh,
        choose,
        skills,
        mcp: { file: join(agentDir, 'mcp.json'), version: VERSION },
        piExtensions,
        // The same id pi's own `/login` sends, kept in pi's settings.
        deviceId: () => pi.SettingsManager.create(config.workspace, agentDir).getOrCreateDeviceId(),
    };
};

/**
 * The daemon's agent: pi-durable does the reasoning and keeps every conversation (one per thread)
 * in SQLite, so runs survive restarts. Each thread has one run at a time: the daemon's worker
 * already sends them that way, the lock makes that a guarantee rather than a convention.
 */
/** The MCP servers in your mcp.json, by name. */
export interface AgentMcp {
    readonly servers: Effect.Effect<ReadonlyArray<McpServerState>, AgentRunError>;
    readonly tools: (
        server: string,
    ) => Effect.Effect<
        ReadonlyArray<{ readonly name: string; readonly description: string }>,
        AgentRunError
    >;
    readonly call: (
        server: string,
        tool: string,
        args?: Record<string, unknown>,
    ) => Effect.Effect<McpAnswer, AgentRunError>;
    readonly read: (server: string, uri: string) => Effect.Effect<string, AgentRunError>;
    /** Connects mcp.json's servers again, after one was added or removed; how each is doing. */
    readonly reload: Effect.Effect<
        ReadonlyArray<{ readonly name: string; readonly status: string }>,
        AgentRunError
    >;
}

export class Agent extends Context.Service<
    Agent,
    {
        readonly run: (
            input: RunInput,
            onEvent: (event: AgentEvent) => Effect.Effect<void>,
        ) => Effect.Effect<string, AgentRunError>;
        /**
         * One cheap model call on events a signal brought: do they need the agent? `model` is
         * `provider/model`; the cheapest of your provider's models otherwise.
         */
        readonly triage: (
            events: ReadonlyArray<TriageEvent>,
            model?: string,
        ) => Effect.Effect<Triage, AgentRunError>;
        /** Judges a tool call (auto mode): allow, deny, or ask the user. */
        readonly judge: (
            call: CallToJudge,
            model?: string,
        ) => Effect.Effect<Verdict, AgentRunError>;
        /** A workflow's Decide node: one of `answers` (or `unsure`), by `model` or the judge's. */
        readonly decide: (
            input: {
                readonly question: string;
                readonly answers: ReadonlyArray<string>;
                readonly text: string;
            },
            model?: string,
        ) => Effect.Effect<Decision, AgentRunError>;
        /** The decision models you're signed in to: for judging and triage, as `provider/model`. */
        readonly decisionModels: Effect.Effect<
            ReadonlyArray<{ readonly id: string; readonly name: string }>,
            AgentRunError
        >;
        /**
         * A few-word title for a conversation that starts with `text` (an app's chat list), from
         * a small model: `model` (`provider/model`), or the cheapest of your provider's.
         */
        readonly title: (
            text: string,
            model?: string,
        ) => Effect.Effect<
            {
                readonly title: string;
                readonly model?: string;
                readonly spent?: { readonly tokens: number; readonly cost: number };
            },
            AgentRunError
        >;
        /** A tool-free explanation of the installed extension, using only the requested model. */
        readonly extensionPlan: (input: ExtensionBrief) => Effect.Effect<
            {
                readonly plan: ExtensionPlan | null;
                readonly spent?: { readonly tokens: number; readonly cost: number };
            },
            AgentRunError
        >;
        /**
         * A sample event to test a workflow with, written by a model from `about` (its outline,
         * its signal, recent events): its text, the fields it carries, and the model.
         */
        readonly sample: (
            about: string,
            model?: string,
        ) => Effect.Effect<
            {
                readonly text: string;
                readonly details: Readonly<Record<string, unknown>>;
                readonly model: string;
            },
            AgentRunError
        >;
        /** The models you're logged in to, as `provider/model` with their names. */
        readonly models: Effect.Effect<
            ReadonlyArray<{ readonly id: string; readonly name: string }>,
            AgentRunError
        >;
        /** What new chats start on: pi's default model and thinking level. */
        readonly chatDefault: Effect.Effect<ChatDefault, AgentRunError>;
        /** Changes what new chats start on (the model, the thinking level or both). */
        readonly setChatDefault: (change: {
            readonly model?: string | undefined;
            readonly thinking?: string | undefined;
        }) => Effect.Effect<ChatDefault, AgentRunError>;
        /** The model providers pi knows, how to sign in to each, and whether you are. */
        readonly providers: Effect.Effect<ReadonlyArray<ModelProvider>, AgentRunError>;
        /**
         * Signs in to a model provider through pi, as its `/login` does, telling `onStep` what to
         * show: pages to open, codes to enter, questions (answered with `answerSignIn`). Ends
         * signed in, or fails with why; interrupting it cancels the sign-in.
         */
        readonly signIn: (
            provider: string,
            type: AuthType,
            onStep: (step: SignInStep) => void,
        ) => Effect.Effect<{ readonly type: AuthType; readonly source?: string }, AgentRunError>;
        /** Answers (or, with `cancel`, declines) a sign-in's question; false when it's gone. */
        readonly answerSignIn: (
            id: string,
            answer: { readonly value: string } | { readonly cancel: true },
        ) => Effect.Effect<boolean, AgentRunError>;
        /** Forgets your stored login or key for a provider. */
        readonly signOut: (provider: string) => Effect.Effect<void, AgentRunError>;
        /**
         * The MCP servers in your mcp.json, by name, for signals and kinds: how each is doing, its
         * tools, a call to one, a resource read. The same connections and sign-ins runs use.
         */
        readonly mcp: AgentMcp;
        readonly abort: Effect.Effect<void>;
    }
>()('sedge/agent/Agent') {
    static readonly layer = (config: AgentConfig) =>
        Layer.effect(
            Agent,
            Effect.gen(function* () {
                // One run at a time per thread; different threads (agents) run side by side.
                const locks = new Map<string, Semaphore.Semaphore>();
                const lockFor = (thread: string) =>
                    Effect.sync(() => {
                        let lock = locks.get(thread);
                        if (!lock) {
                            lock = Semaphore.makeUnsafe(1);
                            locks.set(thread, lock);
                        }
                        return lock;
                    });
                let opening: Promise<Durable> | undefined;
                let refresh: (() => void) | undefined;
                const open = async () => {
                    const durable = await openOnce();
                    refresh?.();
                    return durable;
                };
                const openOnce = () =>
                    (opening ??= (async () => {
                        const { openDurable } = await import('./durable');
                        const from = await (config.models ?? (() => piModels(config)))();
                        const { models, choose, skills, mcp, piExtensions, deviceId } = from;
                        refresh = from.refresh;
                        return openDurable({
                            file: config.file,
                            workspace: config.workspace,
                            models,
                            model: choose,
                            ...(skills ? { skills } : {}),
                            ...(mcp ? { mcp } : {}),
                            host: config.host,
                            ...(config.sandbox ? { sandbox: config.sandbox } : {}),
                            ...(piExtensions ? { piExtensions } : {}),
                            ...(config.offLimits ? { offLimits: config.offLimits } : {}),
                            ...(config.writable ? { writable: config.writable } : {}),
                            ...(deviceId ? { deviceId } : {}),
                            report: reportAt('agent'),
                        });
                    })().catch((error: unknown) => {
                        opening = undefined;
                        throw error;
                    }));

                // Opened in the background at startup, so a run a restart interrupted resumes
                // without waiting for the next event.
                yield* Effect.forkScoped(
                    Effect.tryPromise(open).pipe(
                        Effect.catch((error) =>
                            Effect.logWarning(`Agent not ready: ${describe(error)}`),
                        ),
                    ),
                );
                yield* Effect.addFinalizer(() =>
                    Effect.promise(async () => {
                        const durable = await opening?.catch(() => undefined);
                        await durable?.close().catch(() => undefined);
                    }),
                );

                const run = Effect.fn('Agent.run')(
                    function* (
                        input: RunInput,
                        onEvent: (event: AgentEvent) => Effect.Effect<void>,
                    ) {
                        const services = yield* Effect.context<never>();
                        const emit = (event: AgentEvent) => {
                            Effect.runForkWith(services)(onEvent(event));
                        };
                        return yield* Effect.tryPromise({
                            try: async () => (await open()).run(input, emit),
                            catch: (cause) => new AgentRunError({ message: describe(cause) }),
                        });
                    },
                    (effect, input) =>
                        Effect.flatMap(lockFor(input.thread), (lock) =>
                            lock.withPermits(1)(effect),
                        ),
                );

                const abort = Effect.promise(async () => {
                    const durable = await opening?.catch(() => undefined);
                    await durable?.abort();
                });

                const triage = (events: ReadonlyArray<TriageEvent>, model?: string) =>
                    Effect.tryPromise({
                        try: async () => (await open()).triage(events, model),
                        catch: (cause) => new AgentRunError({ message: describe(cause) }),
                    });

                const judge = (call: CallToJudge, model?: string) =>
                    Effect.tryPromise({
                        try: async () => (await open()).judge(call, model),
                        catch: (cause) => new AgentRunError({ message: describe(cause) }),
                    });
                const decide = (
                    input: { question: string; answers: ReadonlyArray<string>; text: string },
                    model?: string,
                ) =>
                    Effect.tryPromise({
                        try: async () => (await open()).decide(input, model),
                        catch: (cause) => new AgentRunError({ message: describe(cause) }),
                    });
                const decisionModels = Effect.tryPromise({
                    try: async () => (await open()).decisionModels(),
                    catch: (cause) => new AgentRunError({ message: describe(cause) }),
                });

                const title = (text: string, model?: string) =>
                    Effect.tryPromise({
                        try: async () => (await open()).title(text, model),
                        catch: (cause) => new AgentRunError({ message: describe(cause) }),
                    });

                const extensionPlan = (input: ExtensionBrief) =>
                    Effect.tryPromise({
                        try: async (signal) => (await open()).extensionPlan(input, signal),
                        catch: () =>
                            new AgentRunError({
                                message: 'Couldn’t prepare a guide with this model.',
                            }),
                    });

                const sample = (about: string, model?: string) =>
                    Effect.tryPromise({
                        try: async () => (await open()).sample(about, model),
                        catch: (cause) => new AgentRunError({ message: describe(cause) }),
                    });

                const models = Effect.tryPromise({
                    try: async () => (await open()).models(),
                    catch: (cause) => new AgentRunError({ message: describe(cause) }),
                });

                const attempt = <A>(work: () => Promise<A>) =>
                    Effect.tryPromise({
                        try: work,
                        catch: (cause) => new AgentRunError({ message: describe(cause) }),
                    });

                const providers = attempt(async () => (await open()).providers());

                // pi's settings, read and written without waiting for the agent to open.
                const piSettings = async () => {
                    const pi = await config.loadPi();
                    return { pi, agentDir: config.agentDir ?? pi.getAgentDir() };
                };
                const chatDefault = attempt(async () => {
                    const { pi, agentDir } = await piSettings();
                    return readChatDefault(pi, agentDir, config.workspace);
                });
                const setChatDefault = (change: {
                    readonly model?: string | undefined;
                    readonly thinking?: string | undefined;
                }) =>
                    attempt(async () => {
                        const { pi, agentDir } = await piSettings();
                        return writeChatDefault(pi, agentDir, config.workspace, change);
                    });

                const signIn = (
                    provider: string,
                    type: AuthType,
                    onStep: (step: SignInStep) => void,
                ) =>
                    Effect.tryPromise({
                        try: async (signal) =>
                            (await open()).signIn(provider, type, onStep, signal),
                        catch: (cause) => new AgentRunError({ message: describe(cause) }),
                    });

                const answerSignIn = (
                    id: string,
                    answer: { readonly value: string } | { readonly cancel: true },
                ) =>
                    attempt(async () => {
                        const durable = await open();
                        return 'cancel' in answer
                            ? durable.cancelSignIn(id)
                            : durable.answerSignIn(id, answer.value);
                    });

                const signOut = (provider: string) =>
                    attempt(async () => (await open()).signOut(provider));

                const mcp: AgentMcp = {
                    servers: attempt(async () => (await open()).mcp()),
                    tools: (server) => attempt(async () => (await open()).mcpTools(server)),
                    call: (server, tool, args) =>
                        Effect.tryPromise({
                            try: async (signal) =>
                                (await open()).mcpCall(server, tool, args, signal),
                            catch: (cause) => new AgentRunError({ message: describe(cause) }),
                        }),
                    read: (server, uri) =>
                        Effect.tryPromise({
                            try: async (signal) => (await open()).mcpRead(server, uri, signal),
                            catch: (cause) => new AgentRunError({ message: describe(cause) }),
                        }),
                    reload: attempt(async () => (await open()).mcpReload()),
                };

                return Agent.of({
                    mcp,
                    run,
                    triage,
                    judge,
                    decide,
                    decisionModels,
                    title,
                    extensionPlan,
                    sample,
                    models,
                    chatDefault,
                    setChatDefault,
                    providers,
                    signIn,
                    answerSignIn,
                    signOut,
                    abort,
                });
            }),
        );
}

const describe = (cause: unknown): string =>
    cause instanceof Error ? cause.message : String(cause);
