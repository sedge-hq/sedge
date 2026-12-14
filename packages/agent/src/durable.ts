import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/chord/context';
import type { AuthType, Models, ModelThinkingLevel } from '@earendil-works/pi-ai';
import { planExtensionSetup } from './extension-guide';
import type { ExtensionBrief } from '@sedge-hq/protocol';
import { splitModel } from '@sedge-hq/core';
import {
    AssistantEntry,
    type Conversation,
    createRegistry,
    Harness,
    type LiveState,
    type SubmissionRecord,
    UsageDoc,
} from '@earendil-works/pi-durable';
import { NodeExecutionEnv } from '@earendil-works/pi-durable/env/node';
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node';
import { createToolSearchExtension } from '@earendil-works/pi-durable/tool-search';
import {
    createCodingTools,
    DEFAULT_IMAGE_LIMITS,
    type ImageProcessor,
} from '@earendil-works/pi-durable/tools';
import { fitImages } from '@earendil-works/pi-durable/images/fit';
import type { AgentEvent } from '@sedge-hq/protocol';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { AgentHost, RunContext, ToolDecision } from './host';
import { type CallToJudge, judgeCall, judgeModel, type Verdict } from './judge';
import { imageProcessor } from './images';
import { makeSignIns, modelProviders, type SignInStep } from './sign-in';
import { type McpServerState, openMcp } from './mcp';
import { recallExtension } from './recall';
import {
    actionsExtension,
    type Judged,
    searchTools,
    sedgeExtension,
    setupExtension,
    webExtension,
    skillsExtension,
} from './tools';
import type { PiExtensions } from './pi-extensions';
import type { ReportLevel } from './report';
import { type Sandbox, sandboxedEnv } from './sandbox';
import {
    decideAnswer,
    fallbackTitle,
    sampleEvent,
    title,
    type Triage,
    type TriageEvent,
    triage,
    triageModel,
} from './triage';

export interface ModelChoice {
    readonly provider: string;
    readonly modelId: string;
    readonly thinkingLevel?: ModelThinkingLevel;
}

export interface DurableOptions {
    /** The SQLite file conversations, runs and tool calls are kept in. */
    readonly file: string;
    /** Where runs work unless a run says otherwise. */
    readonly workspace: string;
    readonly models: Models;
    /** The model to use for a run in `cwd`: pi's default, read fresh each run. */
    readonly model: (cwd: string) => Promise<ModelChoice | undefined>;
    readonly host: AgentHost;
    /** A note for the daemon's log, at its level: `info` for news, `warn` for what's worth a look. */
    readonly report: (message: string, level?: ReportLevel) => void;
    /** Your MCP servers: the mcp.json to read, and the version sedge introduces itself with. */
    readonly mcp?: { readonly file: string; readonly version: string };
    /** Your skills, as the prompt lists them, for a run in `cwd`. */
    readonly skills?: (cwd: string) => string | undefined;
    /** When set, commands run in the OS sandbox and file tools keep to its rules. */
    readonly sandbox?: Sandbox | undefined;
    /** The pi extensions listed for the daemon, loaded. */
    readonly piExtensions?: PiExtensions | undefined;
    /** Files no tool may read, sandbox or not: sedge's own. `ls`, `find` and `grep` skip them. */
    readonly offLimits?: ((path: string) => boolean) | undefined;
    /** This installation's id, which some sign-ins send (OpenAI's): the one pi's own settings keep. */
    readonly deviceId?: (() => string) | undefined;
    /**
     * More folders the sandbox lets a conversation's runs write to, by its thread (its agent's own
     * workspace), besides the run's folder and what the sandbox always allows.
     */
    readonly writable?:
        | ((thread: string) => ReadonlyArray<string> | Promise<ReadonlyArray<string>>)
        | undefined;
}

export interface Item {
    readonly id: string;
    readonly text: string;
    /** Images the model sees with the text: base64 data and their type (`image/png`). */
    readonly images?: ReadonlyArray<{ readonly data: string; readonly mimeType: string }>;
}

/**
 * What the model gets for an item: its text, or its text and images, each fitted to what models
 * take (without a processor, one over the limit is left out with a note).
 */
export const withImages = async (item: Item, images: ImageProcessor | undefined) => {
    if (!item.images?.length) return item.text;
    const content = [
        { type: 'text' as const, text: item.text },
        ...item.images.map((image) => ({
            type: 'image' as const,
            data: image.data,
            mimeType: image.mimeType,
        })),
    ];
    if (!images) {
        // A provider refuses an image over its limit, and it would stay in the conversation.
        const tooBig = content.filter(
            (part) => part.type === 'image' && part.data.length > DEFAULT_IMAGE_LIMITS.maxBytes,
        ).length;
        return tooBig
            ? [
                  ...content.filter(
                      (part) =>
                          part.type === 'text' || part.data.length <= DEFAULT_IMAGE_LIMITS.maxBytes,
                  ),
                  {
                      type: 'text' as const,
                      text: `(${tooBig === 1 ? 'An image was' : `${tooBig} images were`} too big to show and couldn't be resized.)`,
                  },
              ]
            : content;
    }
    const fitted = await fitImages(content, DEFAULT_IMAGE_LIMITS, images);
    if (fitted.kind === 'unchanged') return content;
    return fitted.notes.length
        ? [...fitted.content, { type: 'text' as const, text: `(${fitted.notes.join(' ')})` }]
        : fitted.content;
};

/** Tokens and money a run (or a triage call) used. Cost is what the model's catalog lists. */
export interface Spent {
    readonly tokens: number;
    readonly cost: number;
    /**
     * Of those tokens, the input read from the provider's prompt cache and written to it, when the
     * provider reports them: a cache that stops working shows here before it shows in the cost.
     */
    readonly cacheRead?: number;
    readonly cacheWrite?: number;
}

export interface RunRequest extends RunContext {
    readonly items: ReadonlyArray<Item>;
    /** Told what the run used once it ends, whether it answered or failed. */
    readonly onSpent?: ((spent: Spent) => void) | undefined;
    /** The model for this run, as `provider/model`; pi's default when unset or unavailable. */
    readonly model?: string | undefined;
    /** A subagent's run: its conversation starts without sedge's actions (messages, timers…). */
    readonly subagent?: boolean | undefined;
    /** How hard the run thinks, unless its model setting names a level; pi's default otherwise. */
    readonly thinkingLevel?: ModelThinkingLevel | undefined;
    /**
     * Tools the run's agent may not use: left out of what the model is offered, so it doesn't keep
     * trying them. (The host's check refuses them all the same.)
     */
    readonly hideTool?: ((toolName: string) => boolean) | undefined;
}

const MAIN = 'main';

/**
 * The daemon's agent, on pi-durable. Each thread is a durable conversation ("main" is the root
 * one), so a run that a crash or restart cuts short picks up where it stopped, and an event that
 * arrives twice is answered once: every inbox item is submitted with its id as the request id.
 * Events that queue up while the agent works are answered together in its next run.
 */
export type Durable = Awaited<ReturnType<typeof openDurable>>;

export const openDurable = async (options: DurableOptions) => {
    // thread → conversation id, and back. Root is "main"; the others are created on first use.
    const mapFile = `${options.file}.threads.json`;
    const threads = new Map<string, number>(
        Object.entries(
            JSON.parse(await readFile(mapFile, 'utf8').catch(() => '{}')) as Record<string, number>,
        ),
    );
    const saveThreads = async () => {
        const temp = `${mapFile}.tmp`;
        await writeFile(temp, JSON.stringify(Object.fromEntries(threads)));
        await rename(temp, mapFile);
    };
    const threadOf = (id: number) =>
        [...threads.entries()].find(([, value]) => value === id)?.[0] ?? MAIN;

    /**
     * A small model's answer that couldn't be read: the safe default was taken (ask, wake, unsure),
     * which costs a question or a run. Logged, so a model that keeps doing it can be changed.
     */
    const unclear = <T extends { readonly unclear?: boolean | undefined; readonly reason: string }>(
        what: string,
        result: T,
        model?: string,
    ): T => {
        if (result.unclear)
            options.report(
                `${what}: ${model ?? 'the model'} gave no answer that could be read (${result.reason}); took the safe default`,
                'warn',
            );
        return result;
    };

    // What each conversation's current run is about. A run the harness resumes after a restart has
    // no entry: it counts as unattended, the safe assumption.
    const runs = new Map<string, RunContext>();
    /** Auto mode's judge: allows, refuses with its reason, or leaves it to the user. */
    const judgeFirst = async (
        decision: Judged,
        current: RunContext,
        toolName: string,
    ): Promise<ToolDecision> => {
        const cheap = await triageModel(options.models, await options.model(options.workspace));
        const model = judgeModel(options.models, decision.judge.model, cheap);
        if (!model) return decision.judge.otherwise();
        const verdict = unclear(
            'judge',
            await judgeCall(options.models, model as never, {
                tool: toolName,
                call: decision.judge.call,
                task: current.task,
                untrusted: current.untrusted,
                cwd: current.cwd,
            }),
            `${model.provider}/${model.id}`,
        );
        decision.judge.onVerdict?.(verdict);
        if (verdict.verdict === 'allow') return { allow: true };
        if (verdict.verdict === 'deny')
            return {
                allow: false,
                reason: `Not run: sedge's judge (${verdict.model}) refused it: ${verdict.reason}. Don't try to get the same done another way; say what you wanted to do and why.`,
            };
        return decision.judge.otherwise();
    };

    const runFor = (conversationId: number): RunContext => {
        const thread = threadOf(conversationId);
        // A run a restart resumes: what woke it isn't known here, so it gets the stricter rules.
        return (
            runs.get(thread) ?? {
                thread,
                sources: ['resumed'],
                cwd: options.workspace,
                untrusted: true,
            }
        );
    };

    // Resizes images to what models take: the ones `read` returns and the ones messages bring.
    const images = await imageProcessor((line) => options.report(line, 'warn'));
    const registry = createRegistry();
    registry.install(createCodingTools(images ? { images } : {}));
    registry.install(
        searchTools(
            (path) =>
                (options.offLimits?.(path) ?? false) || (options.sandbox?.isHidden(path) ?? false),
        ),
    );
    registry.install(webExtension());
    registry.install(sedgeExtension(options.host, runFor, judgeFirst));
    const actions = actionsExtension(options.host, runFor);
    registry.install(actions);
    const setup = setupExtension(options.host, runFor);
    registry.install(setup);
    registry.install(createToolSearchExtension());
    if (options.piExtensions) {
        registry.install(options.piExtensions.extension);
        options.report(`pi extensions: ${options.piExtensions.names.join(', ')}`, 'info');
    }
    if (options.skills) {
        const skills = options.skills;
        registry.install(skillsExtension((id) => skills(runFor(id).cwd)));
    }

    await mkdir(dirname(options.file), { recursive: true });
    const storage = await openNodeSqliteStorage(options.file);
    const harness = await Harness.open(
        storage,
        {
            models: options.models,
            registry,
            env: async ({ cwd, conversationId }) => {
                if (!options.sandbox) {
                    return new NodeExecutionEnv({ cwd: cwd ?? options.workspace });
                }
                // The sandbox takes credentials out of a command's environment as it starts it.
                const local = new NodeExecutionEnv({ cwd: cwd ?? options.workspace });
                const also = (await options.writable?.(threadOf(conversationId as number))) ?? [];
                return sandboxedEnv(local, options.sandbox.forRun(local.cwd, also));
            },
            settings: { followUpMode: 'all', steeringMode: 'all', afterFailedRun: 'withdraw' },
            onReport: (report) =>
                options.report(
                    `${report.kind}: ${report.error instanceof Error ? report.error.message : JSON.stringify(report.error)}`,
                    'error',
                ),
        },
        ctx,
    );
    harness.resume();
    await options.piExtensions
        ?.start()
        .catch((error: unknown) =>
            options.report(
                `pi extensions: ${error instanceof Error ? error.message : String(error)}`,
            ),
        );
    threads.set(MAIN, (await harness.root(ctx)).id as number);
    registry.install(
        recallExtension({
            threads: () => [...threads.entries()],
            conversation: (id) => harness.conversation(id as never, ctx),
        }),
    );

    // MCP servers connect in the background; their tools join the registry when they are up, so a
    // slow server never holds up a run.
    let mcpStates: ReadonlyArray<McpServerState> = [];
    const connectMcp = () =>
        options.mcp
            ? openMcp({ ...options.mcp, cwd: options.workspace }).then(
                  (servers) => {
                      registry.install(servers.extension);
                      mcpStates = servers.states;
                      for (const state of servers.states)
                          options.report(
                              `mcp ${state.name}: ${state.status}`,
                              state.status.startsWith('ready') || state.status === 'off'
                                  ? 'info'
                                  : 'warn',
                          );
                      return servers;
                  },
                  (error: unknown) => {
                      options.report(
                          `mcp: ${error instanceof Error ? error.message : String(error)}`,
                      );
                      return undefined;
                  },
              )
            : Promise.resolve(undefined);
    let mcp = connectMcp();

    const conversationFor = async (thread: string, subagent: boolean): Promise<Conversation> => {
        if (thread === MAIN) {
            const root = await harness.root(ctx);
            threads.set(MAIN, root.id as number);
            return root;
        }
        const known = threads.get(thread);
        const existing =
            known === undefined ? undefined : await harness.conversation(known as never, ctx);
        if (existing) return existing;
        const created = await harness.createConversation(
            {
                ownership: { kind: 'ownerless' },
                ...(subagent ? { agent: { extensions: { remove: [actions, setup] } } } : {}),
            },
            ctx,
        );
        threads.set(thread, created.id as number);
        await saveThreads();
        return created;
    };

    // Model and working directory follow pi's settings and the run; only changes are written.
    /** A model by `provider/model[:thinking]`, when it's one you can use. */
    const named = (wanted: string | undefined) => {
        if (!wanted) return undefined;
        const { id, thinking } = splitModel(wanted);
        const at = id.indexOf('/');
        const model =
            at > 0 ? options.models.getModel(id.slice(0, at), id.slice(at + 1)) : undefined;
        if (!model) options.report(`model "${wanted}" isn't available; using the default`);
        return model
            ? { provider: model.provider, modelId: model.id, ...(thinking ? { thinking } : {}) }
            : undefined;
    };

    // The tools each conversation was last told to leave out, as written; '' for none.
    const hidden = new Map<number, string>();

    const prepare = async (conversation: Conversation, input: RunRequest) => {
        const { cwd } = input;
        const fallback = await options.model(cwd);
        const chosen = named(input.model);
        // A level set with the model wins; then the run's (its agent's); otherwise the default's.
        const level = chosen?.thinking ?? input.thinkingLevel ?? fallback?.thinkingLevel;
        const choice = chosen
            ? {
                  provider: chosen.provider,
                  modelId: chosen.modelId,
                  ...(level ? { thinkingLevel: level } : {}),
              }
            : fallback && { ...fallback, ...(level ? { thinkingLevel: level } : {}) };
        if (!choice) throw new Error('No model is set up. Run `sedge` and log in with /login.');
        const agent = await conversation.agent(ctx);
        // What the run's agent may not use is left out of the tools the model is offered.
        const hide = input.hideTool;
        const removed = hide
            ? [
                  ...new Map(
                      registry
                          .snapshot()
                          .tools()
                          .filter(({ tool }) => hide(tool.name))
                          .map(({ tool }) => [tool.name, tool]),
                  ).values(),
              ]
            : [];
        const id = conversation.id as number;
        const written = removed.map((tool) => tool.name).join('\n');
        const change = {
            ...(agent.model?.provider !== choice.provider || agent.model?.modelId !== choice.modelId
                ? { model: { provider: choice.provider, modelId: choice.modelId } }
                : {}),
            ...(choice.thinkingLevel && agent.thinkingLevel !== choice.thinkingLevel
                ? { thinkingLevel: choice.thinkingLevel }
                : {}),
            ...(agent.cwd !== cwd ? { cwd } : {}),
            ...(hidden.get(id) !== written
                ? { tools: removed.length > 0 ? { remove: removed } : null }
                : {}),
        };
        if (Object.keys(change).length > 0) await conversation.configure(change, ctx);
        hidden.set(id, written);
    };

    const active = new Map<string, Conversation>();

    /** A conversation's running totals, over every model it used. */
    const spentSoFar = async (conversation: Conversation): Promise<Spent> => {
        const usage = await harness.snapshot(UsageDoc, conversation.id, ctx);
        let tokens = 0;
        let cost = 0;
        let cacheRead = 0;
        let cacheWrite = 0;
        for (const model of Object.values(usage?.models ?? {})) {
            const counted = model as {
                totalTokens?: number;
                cacheRead?: number;
                cacheWrite?: number;
                cost?: { total?: number };
            };
            tokens += counted.totalTokens ?? 0;
            cost += counted.cost?.total ?? 0;
            cacheRead += counted.cacheRead ?? 0;
            cacheWrite += counted.cacheWrite ?? 0;
        }
        return { tokens, cost, cacheRead, cacheWrite };
    };

    const run = async (
        input: RunRequest,
        onEvent: (event: AgentEvent) => void,
    ): Promise<string> => {
        // The first run after a start waits a little for MCP servers, so their tools are there.
        await Promise.race([mcp, new Promise((done) => setTimeout(done, 10_000).unref())]);
        const conversation = await conversationFor(input.thread, input.subagent ?? false);
        await prepare(conversation, input);
        runs.set(input.thread, {
            thread: input.thread,
            sources: input.sources,
            cwd: input.cwd,
            untrusted: input.untrusted ?? false,
            task: input.items.map((item) => item.text).join('\n\n'),
            ...(input.hideTool ? { hideTool: input.hideTool } : {}),
        });
        active.set(input.thread, conversation);
        // One run per conversation at a time, so the change in its totals is this run's own.
        const before = await spentSoFar(conversation);

        // The live document carries the answer as it streams and each tool call's state.
        let shown = '';
        let thought = '';
        const tools = new Map<string, string>();
        const watch = await conversation.watch(ctx);
        watch.start(async (call) => {
            if (call.kind !== 'value') return;
            const live = call.value.docs['pi.live'] as LiveState | undefined;
            const content = (live?.generation?.message?.content ?? []) as ReadonlyArray<{
                type: string;
                text?: string;
                thinking?: string;
            }>;
            const said = content.map((part) => part.text ?? '').join('');
            const thinking = content.map((part) => part.thinking ?? '').join('');
            if (said !== shown) {
                const delta = said.startsWith(shown) ? said.slice(shown.length) : said;
                if (delta) onEvent({ _tag: 'TextDelta', delta });
                shown = said;
            }
            if (thinking !== thought) {
                const delta = thinking.startsWith(thought)
                    ? thinking.slice(thought.length)
                    : thinking;
                if (delta) onEvent({ _tag: 'ThinkingDelta', delta });
                thought = thinking;
            }
            for (const slot of live?.tools ?? []) {
                const before = tools.get(slot.callId);
                if (before === slot.status) continue;
                tools.set(slot.callId, slot.status);
                if (!before && slot.status !== 'pending') {
                    onEvent({ _tag: 'ToolStart', toolCallId: slot.callId, name: slot.name });
                }
                if (slot.status === 'done') {
                    onEvent({
                        _tag: 'ToolEnd',
                        toolCallId: slot.callId,
                        name: slot.name,
                        isError: slot.diagnostics?.some((d) => d.severity === 'error') ?? false,
                    });
                }
            }
        });

        try {
            const submissions = [];
            for (const item of input.items) {
                submissions.push(
                    await conversation.submit(
                        {
                            type: 'input',
                            content: await withImages(item, images),
                            requestId: item.id,
                        },
                        ctx,
                    ),
                );
            }
            const settled = await Promise.all(submissions.map((s) => s.wait(ctx)));
            const last = settled[settled.length - 1]!;
            if (last.status !== 'done' || last.answer === undefined) throw new Error(failure(last));
            const answer = last.answer;
            const entry = await conversation.commit((tx) => tx.entry(AssistantEntry, answer), ctx);
            return (entry?.model ?? [])
                .flatMap((message) =>
                    message.role === 'assistant'
                        ? message.content.flatMap((part) =>
                              part.type === 'text' ? [part.text] : [],
                          )
                        : [],
                )
                .join('')
                .trim();
        } finally {
            await watch.stop();
            runs.delete(input.thread);
            active.delete(input.thread);
            if (input.onSpent) {
                const after = await spentSoFar(conversation).catch(() => before);
                const used = (key: keyof Spent) =>
                    Math.max(0, (after[key] ?? 0) - (before[key] ?? 0));
                input.onSpent({
                    tokens: used('tokens'),
                    cost: used('cost'),
                    cacheRead: used('cacheRead'),
                    cacheWrite: used('cacheWrite'),
                });
            }
        }
    };

    /** One cheap call: do these events need the agent? Without a model, they do. */
    const triageEvents = async (
        events: ReadonlyArray<TriageEvent>,
        override?: string,
    ): Promise<Triage> => {
        const model = await triageModel(
            options.models,
            await options.model(options.workspace),
            override,
            true,
        );
        if (!model) return { wake: true, reason: 'no model to triage with' };
        return unclear(
            'triage',
            await triage(options.models, model, events),
            `${model.provider}/${model.id}`,
        );
    };

    /** A few-word title for a conversation that starts with `text`, from a small model. */
    const titleFor = async (text: string, override?: string) => {
        const model = await triageModel(
            options.models,
            await options.model(options.workspace),
            override,
        );
        if (!model) return { title: fallbackTitle(text) };
        return title(options.models, model, text);
    };

    /** A sample event to test a workflow with, from your model (`override`, else the cheap one). */
    const sampleFor = async (about: string, override?: string) => {
        const model = await triageModel(
            options.models,
            await options.model(options.workspace),
            override,
        );
        if (!model) throw new Error('No model to write one with: sign in to one in Models.');
        return sampleEvent(options.models, model, about);
    };

    /** The models you're logged in to, as `provider/model` with their names. */
    const listModels = async () =>
        (await options.models.getAvailable()).map((model) => ({
            id: `${model.provider}/${model.id}`,
            name: model.name ?? model.id,
        }));

    const signIns = makeSignIns();

    return {
        run,
        models: listModels,
        /** The model providers pi knows, how to sign in to each, and whether you are. */
        providers: () => modelProviders(options.models),
        /** Signs in to a model provider through pi, the way its `/login` does. */
        signIn: (
            provider: string,
            type: AuthType,
            onStep: (step: SignInStep) => void,
            signal: AbortSignal,
        ) =>
            signIns.start(options.models, provider, type, onStep, {
                signal,
                deviceId: options.deviceId,
            }),
        answerSignIn: signIns.answer,
        cancelSignIn: signIns.cancel,
        /** Forgets your stored login or key for a provider. Keys from the environment stay. */
        signOut: async (provider: string) => {
            if (!options.models.getProvider(provider))
                throw new Error(`pi doesn't know a provider "${provider}".`);
            await options.models.logout(provider);
        },
        triage: triageEvents,
        title: titleFor,
        extensionPlan: (input: ExtensionBrief, signal: AbortSignal) =>
            planExtensionSetup(options.models, input, signal),
        sample: sampleFor,
        /** Auto mode's judge, for a chat's call: `model` (`provider/model`), or the cheap one. */
        judge: async (call: CallToJudge, override?: string): Promise<Verdict> => {
            const cheap = await triageModel(options.models, await options.model(options.workspace));
            const model = judgeModel(options.models, override, cheap);
            if (!model) return { verdict: 'ask', reason: 'no model to judge with' };
            return unclear(
                'judge',
                await judgeCall(options.models, model as never, call),
                `${model.provider}/${model.id}`,
            );
        },
        /** A workflow's Decide node: one of `answers`, with `model` or the judge's, then the cheap one. */
        decide: async (
            input: { question: string; answers: ReadonlyArray<string>; text: string },
            override?: string,
        ) => {
            const cheap = await triageModel(options.models, await options.model(options.workspace));
            const model = judgeModel(options.models, override, cheap);
            if (!model) return { answer: 'unsure', reason: 'no model to decide with', model: '' };
            return unclear(
                'decide',
                await decideAnswer(options.models, model as never, input),
                `${model.provider}/${model.id}`,
            );
        },
        /** Decision models you can use: they judge, triage and decide, never chat. */
        decisionModels: async () =>
            (await options.models.getAvailableOfType('classifier')).map((model) => ({
                id: `${model.provider}/${model.id}`,
                name: model.name ?? model.id,
            })),
        abort: async () => {
            await Promise.all([...active.values()].map((conversation) => conversation.abort(ctx)));
        },
        /** How each MCP server is doing, once they have connected. */
        mcp: async () => {
            await mcp;
            return mcpStates;
        },
        /**
         * Connects mcp.json's servers again (one was added or removed): the new set's tools replace
         * the old in place, and the old connections close.
         */
        mcpReload: async () => {
            const before = await mcp;
            mcp = connectMcp();
            await mcp;
            await before?.close().catch(() => undefined);
            return mcpStates;
        },
        /** Calls a tool of an MCP server in mcp.json, by name: for signals and kinds. */
        mcpCall: async (
            server: string,
            tool: string,
            args?: Record<string, unknown>,
            signal?: AbortSignal,
        ) => {
            const servers = await mcp;
            if (!servers) throw new Error('MCP servers are off, or mcp.json could not be read.');
            return servers.call(server, tool, args, signal);
        },
        /** Reads a resource of an MCP server in mcp.json, as text. */
        mcpRead: async (server: string, uri: string, signal?: AbortSignal) => {
            const servers = await mcp;
            if (!servers) throw new Error('MCP servers are off, or mcp.json could not be read.');
            return servers.read(server, uri, signal);
        },
        /** The tools an MCP server offers. */
        mcpTools: async (server: string) => {
            const servers = await mcp;
            if (!servers) throw new Error('MCP servers are off, or mcp.json could not be read.');
            return servers.tools(server);
        },
        close: async () => {
            await options.piExtensions?.close().catch(() => undefined);
            await (await mcp)?.close();
            await harness.close(ctx);
        },
    };
};

const failure = (record: SubmissionRecord) => {
    const { reason, detail } = record as { reason?: string; detail?: string };
    if (reason === 'aborted') return 'Stopped.';
    return detail ? `${reason ?? 'failed'}: ${detail}` : (reason ?? 'The run failed.');
};
