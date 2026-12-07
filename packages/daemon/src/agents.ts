import {
    type AgentEntry,
    loadConfig,
    lookProblems,
    SedgeConfig,
    updateConfig,
} from '@sedge-hq/core';
import { Inbox, Timers } from '@sedge-hq/db';
import { Cause, Context, Effect, Exit, Layer, Schema } from 'effect';
import { checkAgentSettings, workspaceFor } from './agent-settings';
import { Connections } from './connections';
import { ensureMemory } from './memory';
import { WorkerWake } from './runtime';
import { Settings } from './settings';
import { agentOf, MAIN, memoryOf, signalOf, threadOf } from './threads';

export { agentOf, MAIN, memoryOf, threadOf } from './threads';

const NAME = /^[a-z][a-z0-9-]{0,31}$/;

/** An agent's own settings, besides its purpose; each falls back to sedge's when unset. */
export type AgentSettings = Omit<AgentEntry, 'purpose'>;

/** A change to an agent's settings: a value sets one, `null` clears it, leaving it out keeps it. */
export type AgentSettingsChange = {
    readonly [K in keyof AgentSettings]?: AgentSettings[K] | null | undefined;
};

export interface AgentView {
    readonly name: string;
    readonly purpose: string;
    /** Where its runs that don't come from a terminal work: its own workspace, else sedge's. */
    readonly workspace: string;
    readonly memory: string;
    /** The channels and signals it handles. */
    readonly connections: ReadonlyArray<string>;
    /** Its own settings, as config.json has them (none for `main`). */
    readonly settings: AgentSettings;
}

const decodeConfig = Schema.decodeUnknownExit(SedgeConfig, { onExcessProperty: 'error' });

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Agents: named workers besides `main`, each with its own durable conversation, memory folder and
 * purpose, handling the channels and signals given to it. They talk to each other through the
 * inbox: `tell` puts a message in the other's queue, and the answer comes back the same way.
 */
export class Agents extends Context.Service<
    Agents,
    {
        readonly list: Effect.Effect<ReadonlyArray<AgentView>>;
        readonly get: (name: string) => Effect.Effect<AgentView | undefined>;
        /**
         * Creates an agent, or changes one; `connections` are given to it (others keep theirs), and
         * `settings` change its own settings (the rest stay as they are).
         */
        readonly save: (input: {
            readonly name: string;
            readonly purpose: string;
            readonly connections?: ReadonlyArray<string> | undefined;
            readonly settings?: AgentSettingsChange | undefined;
        }) => Effect.Effect<AgentView, Error>;
        /** Removes an agent: its channels and signals go back to `main`, its timers stop. */
        readonly remove: (name: string) => Effect.Effect<void, Error>;
        /** A message from one agent (by thread) into another's inbox. */
        /** `untrusted`: the telling run was woken by outside content, so the message is too. */
        readonly tell: (
            fromThread: string,
            to: string,
            message: string,
            untrusted?: boolean,
        ) => Effect.Effect<string>;
    }
>()('sedge/daemon/Agents') {
    static readonly layer = Layer.effect(
        Agents,
        Effect.gen(function* () {
            const { paths, workspace } = yield* Settings;
            const connections = yield* Connections;
            const inbox = yield* Inbox;
            const timers = yield* Timers;
            const worker = yield* WorkerWake;

            const config = Effect.promise(() => loadConfig(paths));

            const view = (
                name: string,
                entry: AgentEntry,
                owned: Readonly<Record<string, { readonly agent?: string | undefined }>>,
                current: SedgeConfig,
            ): AgentView => {
                const { purpose, ...settings } = entry;
                return {
                    name,
                    purpose,
                    workspace: workspaceFor(current, name, paths, workspace),
                    memory: memoryOf(paths, name),
                    connections: Object.entries(owned)
                        .filter(([, c]) => (c.agent ?? MAIN) === name)
                        .map(([connection]) => connection),
                    settings,
                };
            };

            const all = Effect.gen(function* () {
                const current = yield* config;
                const owned = current.connections ?? {};
                const main: AgentEntry = {
                    purpose:
                        'sedge itself: talks with the user, and handles whatever no other agent does.',
                    ...current.look,
                };
                return [
                    view(MAIN, main, owned, current),
                    ...Object.entries(current.agents ?? {}).map(([name, entry]) =>
                        view(name, entry, owned, current),
                    ),
                ];
            });

            // Every agent's memory folder exists, so it can read and write it from its first run.
            for (const agent of yield* all) {
                yield* Effect.promise(() => ensureMemory(agent.memory));
            }

            const get = (name: string) =>
                all.pipe(Effect.map((agents) => agents.find((agent) => agent.name === name)));

            const save = Effect.fn('Agents.save')(function* (input: {
                readonly name: string;
                readonly purpose: string;
                readonly connections?: ReadonlyArray<string> | undefined;
                readonly settings?: AgentSettingsChange | undefined;
            }) {
                const lookProblem = lookProblems({
                    icon: input.settings?.icon ?? undefined,
                    color: input.settings?.color ?? undefined,
                })[0];
                if (lookProblem) return yield* Effect.fail(new Error(lookProblem));
                if (input.name === MAIN) {
                    // sedge's own: only its emoji and colour change; its purpose is fixed.
                    const keys = Object.entries(input.settings ?? {})
                        .filter(([, v]) => v !== undefined)
                        .map(([k]) => k);
                    if (!keys.length || keys.some((k) => k !== 'icon' && k !== 'color'))
                        return yield* Effect.fail(
                            new Error('main is sedge itself; its purpose is fixed.'),
                        );
                    yield* Effect.tryPromise({
                        try: () =>
                            updateConfig(paths, (latest) => {
                                const look: Record<string, string | undefined> = {
                                    ...latest.look,
                                };
                                for (const key of ['icon', 'color'] as const) {
                                    const value = input.settings?.[key];
                                    if (value === null) delete look[key];
                                    else if (value !== undefined) look[key] = value;
                                }
                                return { ...latest, look };
                            }),
                        catch: (error) => new Error(describe(error)),
                    });
                    return (yield* get(MAIN))!;
                }
                if (!NAME.test(input.name)) {
                    return yield* Effect.fail(
                        new Error(
                            'Names are lowercase letters, digits and dashes, starting with a letter.',
                        ),
                    );
                }
                if (!input.purpose.trim()) {
                    return yield* Effect.fail(new Error('Say what the agent is for.'));
                }
                const current = yield* config;
                for (const connection of input.connections ?? []) {
                    if (!current.connections?.[connection]) {
                        return yield* Effect.fail(
                            new Error(`Nothing is connected as "${connection}".`),
                        );
                    }
                }
                // Its other settings stay as they are; a change sets one, or clears it with null.
                const entry: Record<string, unknown> = {
                    ...current.agents?.[input.name],
                    purpose: input.purpose.trim(),
                };
                for (const [key, value] of Object.entries(input.settings ?? {})) {
                    if (key === 'purpose' || value === undefined) continue;
                    if (value === null) delete entry[key];
                    else entry[key] = value;
                }
                // Only this agent's entry is checked: the rest of the config is as it was.
                const decoded = decodeConfig({ agents: { [input.name]: entry } });
                if (Exit.isFailure(decoded)) {
                    const why = Cause.pretty(decoded.cause)
                        .split('\n')
                        .filter((line) => line.trim() !== '');
                    return yield* Effect.fail(
                        new Error(
                            `Those settings don't fit an agent: ${why.slice(0, 3).join(' ').trim()}`,
                        ),
                    );
                }
                const saved = decoded.value.agents![input.name]!;
                const problem = checkAgentSettings(input.name, saved, paths, workspace);
                if (problem) return yield* Effect.fail(new Error(problem));
                yield* Effect.tryPromise({
                    try: () =>
                        updateConfig(paths, (latest) => ({
                            ...latest,
                            agents: { ...latest.agents, [input.name]: saved },
                        })),
                    catch: (error) => new Error(describe(error)),
                });
                for (const connection of input.connections ?? []) {
                    yield* connections.assign(connection, input.name);
                }
                yield* Effect.promise(() => ensureMemory(memoryOf(paths, input.name)));
                return (yield* get(input.name))!;
            });

            const remove = Effect.fn('Agents.remove')(function* (name: string) {
                if (name === MAIN) return yield* Effect.fail(new Error('main is sedge itself.'));
                const current = yield* config;
                if (!current.agents?.[name]) {
                    return yield* Effect.fail(new Error(`There is no agent "${name}".`));
                }
                yield* Effect.tryPromise({
                    try: () =>
                        updateConfig(paths, (latest) => {
                            const { [name]: _gone, ...others } = latest.agents ?? {};
                            return { ...latest, agents: others };
                        }),
                    catch: (error) => new Error(describe(error)),
                });
                for (const [connection, entry] of Object.entries(current.connections ?? {})) {
                    if (entry.agent === name) yield* connections.assign(connection, MAIN);
                }
                for (const timer of yield* timers.list(threadOf(name)))
                    yield* timers.cancel(timer.id);
            });

            const tell = Effect.fn('Agents.tell')(function* (
                fromThread: string,
                to: string,
                message: string,
                untrusted = false,
            ) {
                const from = agentOf(fromThread);
                const target = yield* get(to);
                if (!target) {
                    const names = (yield* all).map((agent) => agent.name).join(', ');
                    return `There is no agent "${to}". The agents are: ${names}.`;
                }
                // A signal's own conversation may pass news to its agent's main one.
                if (target.name === from && !signalOf(fromThread)) return 'That is you.';
                yield* inbox.enqueue({
                    source: `agent:${from}`,
                    thread: threadOf(target.name),
                    prompt: `Message from the agent "${from}" (answer with tell, agent "${from}"):\n\n${message}`,
                    cwd: target.workspace,
                    untrusted,
                });
                yield* worker.wake;
                return `Sent to ${target.name}. Its answer arrives as a new event; end your turn unless you have more to do now.`;
            });

            return Agents.of({ list: all, get, save, remove, tell });
        }),
    );
}
