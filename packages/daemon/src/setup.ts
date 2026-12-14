import { resolveFrom, type RunContext } from '@sedge-hq/agent';
import {
    type AgentEntry,
    describeApp,
    describeMcpServer,
    mcpProblems,
    type McpServerSpec,
    outlineOf,
    selfCommand,
} from '@sedge-hq/core';
import { AppRecords, type SecretNeed, WorkflowRuns } from '@sedge-hq/db';
import {
    describeChanges,
    describeConnection,
    describeKind,
    describeOptions,
    findPackages,
    installWords,
    type KindInfo,
    packageSpec,
    signalChanges,
} from '@sedge-hq/protocol';
import { Cause, Effect, Option } from 'effect';
import { AppChanges } from './app-changes';
import {
    checkApp,
    checkDashboard,
    deleteApp,
    deleteDashboard,
    writeApp,
    writeDashboard,
} from './app-files';
import { addMcpServer, mcpFile, mcpServers, removeMcpServer } from './mcp-config';
import { McpBridge } from './mcp-bridge';
import { mkdir } from 'node:fs/promises';
import { agentEntry, permissionsFor } from './agent-settings';
import { Agents, type AgentSettingsChange } from './agents';
import { Connections, type SignalChanges } from './connections';
import { LiveConfig } from './live-config';
import { appFilesOf, buildApp, removeAppFiles, saveAppFiles } from './app-build';
import { keepVersion } from './app-versions';
import { privateGuard } from './private';
import { Settings } from './settings';
import { agentOf, MAIN, subagentOf } from './threads';
import { checkWorkflow, removeWorkflow, saveWorkflow, workflowsUsing } from './workflows';
import { describePreview, findSkills, installFrom, previewSource, removeInstalled } from './skills';

/**
 * What an agent may set up. Every mode validates the plan. The host decides whether the
 * user reviews it or it runs directly, according to the agent's mode and any secret fields.
 * Channels aren't here: connecting one gives out a link that pairs an account with sedge, which is
 * for your screen.
 */
export const SETUP_TOOLS: ReadonlySet<string> = new Set([
    'create_agent',
    'remove_agent',
    'install',
    'uninstall',
    'connect',
    'update_signal',
    'disconnect',
    'save_workflow',
    'remove_workflow',
    'install_skill',
    'remove_skill',
    'save_app',
    'remove_app',
    'save_dashboard',
    'remove_dashboard',
    'add_mcp_server',
    'remove_mcp_server',
]);

/** A setup call, checked: what to ask the user, and how to do it once they say yes. */
export interface SetupPlan {
    /** What it does, in a line. */
    readonly title: string;
    /** All of it, for the user to read before they say yes. */
    readonly detail: string;
    readonly needs?: ReadonlyArray<SecretNeed>;
    readonly run: (secrets: Readonly<Record<string, string>>) => Effect.Effect<string, Error>;
}
type Planned = SetupPlan | { readonly refused: string };

/** A package on npm, with or without a version: never a folder, an address or an alias. */
const NPM_NAME = /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(@[\w.^~-]+)?$/i;
const INSTALL_TIMEOUT = 5 * 60_000;

/** What an agent keeps to itself, and so does one it makes: nobody gets past their own limits that way. */
const RESTRICTIONS = ['permissions', 'tools', 'mcp', 'limits'] as const;

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
const strings = (value: unknown) =>
    Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : undefined;

/** The secrets to ask for: not one an account, given in the settings, stands in for. */
const secretsOf = (
    kind: KindInfo,
    settings: Readonly<Record<string, unknown>>,
): ReadonlyArray<SecretNeed> =>
    kind.fields
        .filter((field) => field.secret)
        .flatMap((field) => {
            const standIn = kind.fields.find((f) => f.instead === field.name);
            if (standIn && settings[standIn.name]) return [];
            return [
                {
                    name: field.name,
                    description: field.description,
                    optional: field.optional && !standIn,
                },
            ];
        });

export const makeSetup = Effect.gen(function* () {
    const connections = yield* Connections;
    const agents = yield* Agents;
    const live = yield* LiveConfig;
    const { paths, workspace } = yield* Settings;
    const { isPrivate } = privateGuard(paths, workspace);
    const workflowRuns = yield* WorkflowRuns;
    const records = yield* AppRecords;
    const appChanges = yield* Effect.serviceOption(AppChanges);
    const mcpBridge = yield* Effect.serviceOption(McpBridge);
    const appChanged = (name: string) =>
        Option.isSome(appChanges) ? appChanges.value.changed(name) : Effect.void;
    /** The daemon's MCP servers again, after mcp.json changed; how the server named is doing. */
    const reconnect = (server: string) =>
        Effect.tryPromise({
            try: async () =>
                Option.isSome(mcpBridge)
                    ? ((await mcpBridge.value.reload()).find((s) => s.name === server)?.status ??
                      'not connected')
                    : 'the daemon connects it when it starts next',
            catch: (error) => (error instanceof Error ? error : new Error(String(error))),
        });

    /**
     * Whether a setting anywhere in `value` is the path of one of sedge's own files. A command's text
     * isn't judged, as elsewhere: the user reads it before they approve, and it runs in the sandbox.
     */
    const reachesOwn = (cwd: string, value: unknown): boolean =>
        typeof value === 'string'
            ? value !== '' && value.length < 1024 && isPrivate(resolveFrom(cwd, value))
            : value !== null && typeof value === 'object'
              ? Object.values(value).some((inner) => reachesOwn(cwd, inner))
              : false;
    const OWN = {
        refused:
            "Sedge's own files (its config, secrets, database and socket) are off limits, to signals too.",
    };

    const signal = (name: string) =>
        connections.list.pipe(
            Effect.map((all) => {
                const found = all.find((c) => c.name === name);
                if (!found) return { refused: `Nothing is connected as "${name}".` };
                return found.type === 'signal'
                    ? { found }
                    : {
                          refused: `"${name}" isn't a signal. Channels are the user's line to sedge: they change them in their own chat.`,
                      };
            }),
        );

    /** Runs `sedge install` or `uninstall`, as you would: a running daemon picks the change up. */
    const sedge = (command: 'install' | 'uninstall', name: string) =>
        Effect.tryPromise({
            try: async () => {
                await mkdir(paths.packages, { recursive: true });
                const proc = Bun.spawn(selfCommand(command, name), {
                    // Where no folder can pass for the package's name.
                    cwd: paths.packages,
                    env: { ...process.env, SEDGE_HOME: paths.home },
                    stdin: 'ignore',
                    stdout: 'pipe',
                    stderr: 'pipe',
                });
                const timer = setTimeout(() => proc.kill(), INSTALL_TIMEOUT);
                const [code, out, err] = await Promise.all([
                    proc.exited,
                    new Response(proc.stdout).text(),
                    new Response(proc.stderr).text(),
                ]).finally(() => clearTimeout(timer));
                if (code !== 0)
                    throw new Error((err || out).trim().slice(-2000) || `it ended with ${code}`);
                return out.trim();
            },
            catch: (error) => (error instanceof Error ? error : new Error(String(error))),
        });

    const plan = Effect.fn('Setup.plan')(function* (
        current: RunContext,
        tool: string,
        input: Readonly<Record<string, unknown>>,
    ): Effect.fn.Return<Planned> {
        // What someone else wrote never gets to set anything up, not even by asking you.
        if (current.untrusted)
            return {
                refused:
                    'Not in a run woken by outside content. Tell the user what you would set up, and let them ask for it.',
            };
        if (current.thread === 'dream') return { refused: 'Tidying memory sets nothing up.' };
        if (subagentOf(current.thread))
            return { refused: 'Subagents set nothing up; say what is needed in your answer.' };
        const me = agentOf(current.thread);
        const config = yield* live.current;
        const noShell = permissionsFor(config, me)?.bash === 'deny';
        const runsCode = (what: string) => ({
            refused: `${what} runs code, and ${me === MAIN ? 'background runs' : `the agent "${me}"`} may not use the shell (permissions.bash). The user can do it in their own chat.`,
        });
        const name = text(input.name);
        if (!name) return { refused: 'Give a name.' };

        switch (tool) {
            case 'create_agent': {
                const purpose = text(input.purpose);
                if (!purpose) return { refused: 'Say what the agent is for.' };
                if (name === MAIN)
                    return { refused: 'main is sedge itself; its purpose is fixed.' };
                const owned = strings(input.connections) ?? [];
                for (const connection of owned) {
                    const found = yield* signal(connection);
                    if ('refused' in found) return { refused: found.refused! };
                }
                const existing = yield* agents.get(name);
                const own: AgentEntry | undefined = existing ? undefined : agentEntry(config, me);
                const settings: AgentSettingsChange = Object.fromEntries(
                    RESTRICTIONS.flatMap((key) => (own?.[key] ? [[key, own[key]]] : [])),
                );
                const restricted = Object.entries(settings);
                return {
                    title: `${existing ? 'Change' : 'Create'} the agent "${name}"`,
                    detail: [
                        `What it's for: ${purpose}`,
                        ...(existing ? [`Until now: ${existing.purpose}`] : []),
                        ...(owned.length ? [`It handles: ${owned.join(', ')}.`] : []),
                        ...(existing
                            ? []
                            : restricted.length
                              ? [
                                    `It gets the limits of "${me}": ${restricted.map(([key, value]) => `${key} ${JSON.stringify(value)}`).join('; ')}.`,
                                ]
                              : ['It runs in the background with the same permissions as sedge.']),
                    ].join('\n'),
                    run: () =>
                        agents
                            .save({ name, purpose, connections: owned, settings })
                            .pipe(
                                Effect.map(
                                    (saved) =>
                                        `${existing ? 'Changed' : 'Created'} ${saved.name}. It handles: ${saved.connections.join(', ') || 'nothing yet'}. Give it work with tell.`,
                                ),
                            ),
                };
            }

            case 'remove_agent': {
                if (name === MAIN) return { refused: 'main is sedge itself.' };
                if (name === me) return { refused: "You can't remove yourself." };
                const existing = yield* agents.get(name);
                if (!existing) return { refused: `There is no agent "${name}".` };
                return {
                    title: `Remove the agent "${name}"`,
                    detail: `What it's for: ${existing.purpose}\nIts channels and signals (${existing.connections.join(', ') || 'none'}) go back to main and its timers stop. Its memory folder is kept.`,
                    run: () => agents.remove(name).pipe(Effect.as(`Removed ${name}.`)),
                };
            }

            case 'install': {
                if (!NPM_NAME.test(name))
                    return {
                        refused: `"${name}" isn't an npm package's name. Folders and addresses are for the user's own chat.`,
                    };
                if (noShell) return runsCode('A package');
                const spec = packageSpec(name);
                return {
                    title: `Install ${spec}`,
                    detail: installWords(spec),
                    run: () =>
                        sedge('install', spec).pipe(
                            Effect.map((out) => `${out}\nsignals shows what it can connect.`),
                            Effect.mapError((e) => new Error(`Not installed: ${e.message}`)),
                        ),
                };
            }

            case 'uninstall': {
                // Without a package's name, `sedge uninstall` removes sedge itself.
                if (!NPM_NAME.test(name))
                    return { refused: `"${name}" isn't an npm package's name.` };
                return {
                    title: `Uninstall ${packageSpec(name)}`,
                    detail: 'Its channels and signals can no longer be connected until it is installed again.',
                    run: () =>
                        sedge('uninstall', packageSpec(name)).pipe(
                            Effect.mapError((e) => new Error(`Not uninstalled: ${e.message}`)),
                        ),
                };
            }

            case 'connect': {
                const kinds = yield* connections.kinds;
                const kind = kinds.find((k) => k.name === input.kind);
                if (!kind)
                    return {
                        refused: `No kind "${String(input.kind)}" is installed (installed: ${kinds.map((k) => k.name).join(', ') || 'none'}). find_packages looks for more; install adds one.`,
                    };
                if (kind.type !== 'signal')
                    return {
                        refused: `${kind.name} is a channel: the user connects it in their own chat (the TUI or the app), where its pairing link is shown to them alone.`,
                    };
                if (noShell) return runsCode('A signal');
                if ((yield* connections.list).some((c) => c.name === name))
                    return { refused: `"${name}" is already connected.` };
                const {
                    name: _name,
                    kind: _kind,
                    settings: given,
                    instruction: told,
                    agent: to,
                    ...options
                } = input;
                const settings = (given ?? {}) as Readonly<Record<string, unknown>>;
                const secret = kind.fields.find((f) => f.secret && f.name in settings);
                if (secret)
                    return {
                        refused: `${secret.name} is a secret: leave it out. The user types it when they approve.`,
                    };
                if (reachesOwn(current.cwd, settings)) return OWN;
                const problem = yield* connections
                    .check(kind.name, settings)
                    .pipe(Effect.catch((error) => Effect.succeed(error.message)));
                if (problem) return { refused: `Not connected: ${problem}` };
                const agent = text(to) || me;
                if (!(yield* agents.get(agent)))
                    return { refused: `There is no agent "${agent}".` };
                const instruction = text(told) || null;
                const needs = secretsOf(kind, settings);
                return {
                    title: `Connect the signal "${name}" (${kind.name})`,
                    detail: [
                        kind.summary,
                        ...Object.entries(settings).map(([k, v]) => `· ${k}: ${JSON.stringify(v)}`),
                        `· handled by: ${agent}`,
                        ...(instruction ? [`· when it fires: ${instruction}`] : []),
                        ...describeOptions(options as Parameters<typeof describeOptions>[0]),
                    ].join('\n'),
                    ...(needs.length ? { needs } : {}),
                    run: (secrets) =>
                        connections
                            .connect({
                                ...(options as object),
                                name,
                                kind: kind.name,
                                settings,
                                secrets,
                                instruction,
                                agent,
                            } as Parameters<typeof connections.connect>[0])
                            .pipe(
                                Effect.as(`Connected; ${name} is running, handled by ${agent}.`),
                                Effect.mapError((e) => new Error(`Not connected: ${e.message}`)),
                            ),
                };
            }

            case 'update_signal': {
                const found = yield* signal(name);
                if ('refused' in found) return { refused: found.refused! };
                const { name: _name, ...changes } = input;
                const shown = describeChanges(changes);
                if (shown.length === 0) return { refused: 'Nothing to change.' };
                const reaction = changes.reaction as { run?: unknown } | undefined;
                if (noShell && reaction?.run) return runsCode('That reaction');
                const { agent, ...rest } = signalChanges(changes);
                if (agent !== undefined && !(yield* agents.get(text(agent))))
                    return { refused: `There is no agent "${text(agent)}".` };
                return {
                    title: `Change the signal "${name}"`,
                    detail: shown.join('\n'),
                    run: () =>
                        Effect.gen(function* () {
                            if (Object.keys(rest).length > 0)
                                yield* connections.update(name, rest as SignalChanges);
                            if (agent !== undefined) yield* connections.assign(name, text(agent));
                            return `Changed ${name}; it applies to the next event.`;
                        }).pipe(Effect.mapError((e) => new Error(`Not changed: ${e.message}`))),
                };
            }

            case 'disconnect': {
                const found = yield* signal(name);
                if ('refused' in found) return { refused: found.refused! };
                return {
                    title: `Disconnect the signal "${name}"`,
                    detail: `${describeConnection(found.found!)}\nThis removes its settings, secrets and event log. Turn it off instead to keep your place.`,
                    run: () =>
                        connections.disconnect(name).pipe(
                            Effect.as(`Disconnected ${name}.`),
                            Effect.mapError((e) => new Error(`Not disconnected: ${e.message}`)),
                        ),
                };
            }

            case 'save_workflow': {
                const checked = checkWorkflow(config, name, input.workflow);
                if ('problem' in checked) return { refused: checked.problem };
                const existing = config.workflows?.[name];
                return {
                    title: `${existing ? 'Change' : 'Create'} the workflow "${name}"`,
                    detail: `${checked.workflow.description ? `${checked.workflow.description}\n` : ''}${outlineOf(checked.workflow)}${checked.workflow.enabled === false ? '\n(Turned off.)' : ''}`,
                    run: () =>
                        saveWorkflow(paths, name, checked.workflow).pipe(
                            Effect.provideService(WorkflowRuns, workflowRuns),
                            Effect.as(`${existing ? 'Changed' : 'Created'} the workflow ${name}.`),
                        ),
                };
            }

            case 'install_skill': {
                // `name` is the source: owner/repo, owner/repo/skill, or a GitHub URL.
                const preview = yield* Effect.tryPromise({
                    try: () => previewSource(name),
                    catch: (e) => (e instanceof Error ? e.message : String(e)),
                }).pipe(Effect.result);
                if (preview._tag === 'Failure') return { refused: preview.failure };
                const wanted = strings(input.skills) ?? [];
                const chosen = wanted.length
                    ? preview.success.filter((s) => wanted.includes(s.name))
                    : preview.success;
                if (chosen.length === 0)
                    return { refused: `${name} has none of ${wanted.join(', ')}.` };
                return {
                    title: `Install ${chosen.length === 1 ? `the skill "${chosen[0]!.name}"` : `${chosen.length} skills`} from ${name}`,
                    detail: `Skills are instructions the agent follows when a task calls for them; their files can include scripts it may run.\n\n${describePreview(chosen)}`,
                    run: () =>
                        Effect.tryPromise({
                            try: () =>
                                installFrom(
                                    name,
                                    chosen.map((s) => s.name),
                                ),
                            catch: (e) => (e instanceof Error ? e : new Error(String(e))),
                        }).pipe(Effect.map((names) => `Installed ${names.join(', ')}.`)),
                };
            }

            case 'remove_skill': {
                return {
                    title: `Remove the skill "${name}"`,
                    detail: 'Its folder is deleted from your skills.',
                    run: () =>
                        Effect.tryPromise({
                            try: () => removeInstalled(name),
                            catch: (e) => (e instanceof Error ? e : new Error(String(e))),
                        }).pipe(Effect.as(`Removed ${name}.`)),
                };
            }

            case 'remove_workflow': {
                const existing = config.workflows?.[name];
                if (!existing) return { refused: `There's no workflow called ${name}.` };
                return {
                    title: `Remove the workflow "${name}"`,
                    detail: `${outlineOf(existing)}\nIts unfinished runs stop.`,
                    run: () =>
                        removeWorkflow(paths, name).pipe(
                            Effect.provideService(WorkflowRuns, workflowRuns),
                            Effect.as(`Removed the workflow ${name}.`),
                        ),
                };
            }

            case 'save_app': {
                // What uses it, so a renamed value (a status a workflow filters on) gets fixed too.
                const usedBy = (app: string) => {
                    const using = workflowsUsing(config, app);
                    return using.length
                        ? `\n\nWorkflows use it:\n${using.map((u) => `- ${u}`).join('\n')}\nIf the page now writes different values than these expect (a status renamed, a field moved), change the workflows too (save_workflow), and the records that have the old values.`
                        : '';
                };
                const files = appFilesOf(input.files);
                let html = typeof input.html === 'string' ? input.html : '';
                // Files are built first: one that doesn't build goes back before anyone is asked.
                if (files) {
                    const built = yield* Effect.promise(() => buildApp(paths, files)).pipe(
                        Effect.catchCause((cause) =>
                            Effect.succeed({
                                ok: false as const,
                                errors: [String(Cause.squash(cause))],
                            }),
                        ),
                    );
                    if (!built.ok)
                        return {
                            refused: `Not saved, and the user wasn't asked: it doesn't build.\n${built.errors.join('\n')}\nFix it and call save_app again with all its files.`,
                        };
                    html = built.html;
                }
                const checked = checkApp(config, name, input.entry, html, files !== undefined);
                if ('problem' in checked)
                    return {
                        refused: `Not saved, and the user wasn't asked: ${checked.problem} Fix it and call save_app again with the whole ${files ? 'set of files' : 'page'}.`,
                    };
                const existing = config.apps?.[name];
                return {
                    title: `${existing ? 'Change' : 'Make'} the app "${checked.entry.title}"`,
                    detail: describeApp(
                        name,
                        checked.entry,
                        files ? Object.values(files).join('\n') : html,
                    ),
                    run: () =>
                        Effect.tryPromise({
                            try: async () => {
                                await writeApp(paths, name, checked.entry, html);
                                await (files
                                    ? saveAppFiles(paths, name, files)
                                    : removeAppFiles(paths, name));
                                await keepVersion(paths, name, {
                                    by: me,
                                    note: existing ? 'Changed' : 'Made',
                                    entry: checked.entry,
                                    ...(files ? { files } : { html }),
                                });
                            },
                            catch: (e) => (e instanceof Error ? e : new Error(String(e))),
                        }).pipe(
                            Effect.andThen(appChanged(name)),
                            Effect.as(
                                `${existing ? 'Changed' : 'Made'} the app ${name}. It's under Apps in the desktop app${checked.entry.sidebar === false ? ' (not in the sidebar: put it on a dashboard with save_dashboard)' : ''}.${usedBy(name)}`,
                            ),
                        ),
                };
            }

            case 'remove_app': {
                const existing = config.apps?.[name];
                if (!existing) return { refused: `There's no app called ${name}.` };
                return {
                    title: `Remove the app "${existing.title}"`,
                    detail: `Its page and records are deleted, and it comes off every dashboard.`,
                    run: () =>
                        Effect.gen(function* () {
                            yield* Effect.promise(() => deleteApp(paths, name));
                            yield* records.removeAll(name);
                            yield* appChanged(name);
                            return `Removed the app ${name}.`;
                        }),
                };
            }

            case 'save_dashboard': {
                const checked = checkDashboard(config, name, input.dashboard);
                if ('problem' in checked) return { refused: checked.problem };
                const existing = config.dashboards?.[name];
                const background = checked.dashboard.background;
                // A picture is a file the user picks in the app: an agent keeps theirs, or none.
                if (background?.picture && background.picture !== existing?.background?.picture)
                    return {
                        refused:
                            "A dashboard's picture is chosen by the user in the desktop app (Background… in its menu). Set a fill or a pattern, or leave background out to keep theirs.",
                    };
                const fill = background?.fill;
                const look = [
                    background?.picture
                        ? 'their picture'
                        : typeof fill === 'object'
                          ? `a ${fill.kind} gradient of ${fill.stops.join(', ')}`
                          : fill,
                    background?.pattern,
                ]
                    .filter(Boolean)
                    .join(', ');
                return {
                    title: `${existing ? 'Change' : 'Make'} the dashboard "${checked.dashboard.title}"`,
                    detail: [
                        ...checked.dashboard.tiles.map(
                            (t) =>
                                `${config.apps?.[t.app]?.title ?? t.app}: ${t.w}×${t.h} at ${t.x},${t.y}`,
                        ),
                        `Background: ${look || 'plain'}.`,
                    ].join('\n'),
                    run: () =>
                        Effect.promise(() => writeDashboard(paths, name, checked.dashboard)).pipe(
                            Effect.as(`${existing ? 'Changed' : 'Made'} the dashboard ${name}.`),
                        ),
                };
            }

            case 'remove_dashboard': {
                const existing = config.dashboards?.[name];
                if (!existing) return { refused: `There's no dashboard called ${name}.` };
                return {
                    title: `Remove the dashboard "${existing.title}"`,
                    detail: 'Its apps stay; only the layout goes.',
                    run: () =>
                        Effect.promise(() => deleteDashboard(paths, name)).pipe(
                            Effect.as(`Removed the dashboard ${name}.`),
                        ),
                };
            }

            case 'add_mcp_server': {
                const spec = (input.server ?? {}) as McpServerSpec;
                const problems = mcpProblems(name, spec);
                if (problems.length > 0) return { refused: problems.join(' ') };
                if ((spec.command || spec.package) && noShell) return runsCode('An MCP server');
                const existing = (yield* Effect.promise(() => mcpServers()))[name];
                return {
                    title: `${existing ? 'Change' : 'Add'} the MCP server "${name}"`,
                    detail: describeMcpServer(name, spec, mcpFile()),
                    needs: (spec.secrets ?? []).map((secret) => ({
                        name: secret.key,
                        description: secret.help ?? `${secret.key} for ${name}`,
                        optional: false,
                    })),
                    run: (secrets) =>
                        Effect.gen(function* () {
                            yield* Effect.tryPromise({
                                try: () => addMcpServer(paths, name, spec, secrets),
                                catch: (e) => (e instanceof Error ? e : new Error(String(e))),
                            });
                            const status = yield* reconnect(name);
                            return `${existing ? 'Changed' : 'Added'} the MCP server ${name}: ${status}. Its tools are found with tool_search.`;
                        }),
                };
            }

            case 'remove_mcp_server': {
                const existing = (yield* Effect.promise(() => mcpServers()))[name];
                if (!existing)
                    return { refused: `There's no MCP server called ${name} in ${mcpFile()}.` };
                return {
                    title: `Remove the MCP server "${name}"`,
                    detail: `It comes out of ${mcpFile()} (sedge and pi both stop using it), and its secrets out of the keychain.`,
                    run: () =>
                        Effect.gen(function* () {
                            yield* Effect.promise(() => removeMcpServer(paths, name));
                            yield* reconnect(name).pipe(Effect.ignore);
                            return `Removed the MCP server ${name}.`;
                        }),
                };
            }
        }
        return { refused: `${tool} isn't something to set up.` };
    });

    /** Your workflows as outlines, with how their latest runs went. */
    const workflows = Effect.gen(function* () {
        const config = yield* live.current;
        const entries = Object.entries(config.workflows ?? {});
        if (entries.length === 0) return 'No workflows yet.';
        const parts: Array<string> = [];
        for (const [name, workflow] of entries) {
            const recent = yield* workflowRuns.recent(name, 3);
            const runs = recent
                .map(
                    (r) =>
                        `  ${new Date(r.createdAt).toLocaleString()}: ${r.status}${r.error ? ` (${r.error})` : ''}, ${r.steps.map((st) => `${st.node} ${st.outcome}`).join(' → ')}`,
                )
                .join('\n');
            parts.push(
                `${name}${workflow.enabled === false ? ' (off)' : ''}${workflow.description ? `: ${workflow.description}` : ''}\n${outlineOf(workflow)}${runs ? `\nLatest runs:\n${runs}` : ''}`,
            );
        }
        return parts.join('\n\n');
    });

    /** The signals connected, and the kinds that can be. */
    const signals = Effect.gen(function* () {
        const mine = (yield* connections.list).filter((c) => c.type !== 'channel');
        const kinds = (yield* connections.kinds).filter((k) => k.type === 'signal');
        return `Connected:\n${mine.map(describeConnection).join('\n') || '(none)'}\n\nKinds that can be connected:\n${kinds.map(describeKind).join('\n') || '(none installed; find_packages looks for some)'}`;
    });

    /** Packages on npm. The words searched for leave this machine, so outside content picks none. */
    const packages = (current: RunContext, query: string | undefined) =>
        current.untrusted
            ? Effect.succeed('Not in a run woken by outside content.')
            : Effect.promise(() => findPackages(query));

    /** Skills on skills.sh: the words leave this machine, so outside content searches none. */
    const skills = (current: RunContext, query: string) =>
        current.untrusted
            ? Effect.succeed('Not in a run woken by outside content.')
            : Effect.promise(async () => {
                  const found = await findSkills(query);
                  return found.length
                      ? found
                            .slice(0, 20)
                            .map((s) => `- ${s.id}: ${s.name} (${s.installs} installs)`)
                            .join('\n')
                      : `Nothing on skills.sh for "${query}".`;
              });

    return { plan, signals, packages, workflows, skills };
});
