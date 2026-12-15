import { registerAppTools } from './app-tools';
import type {
    ExtensionAPI,
    ExtensionContext,
    InlineExtension,
    Theme,
} from '@earendil-works/pi-coding-agent';
import { Text, truncateToWidth } from '@earendil-works/pi-tui';
import {
    builtinSkills,
    formatSedgeHelp,
    loadConfig,
    LOGO,
    type SedgePaths,
    VERSION,
} from '@sedge-hq/core';
import {
    bytes,
    canSuggestLocal,
    choiceOf,
    recommendedLocal,
    type Notice,
} from '@sedge-hq/protocol';
import { Effect, Fiber, Layer, ManagedRuntime, Schedule, Stream } from 'effect';
import { Daemon, DaemonLive, waitUntil } from './client';
import { sedgeGuide } from './guide';
import { registerAccountTools } from './account-tools';
import { registerAgentTools } from './agent-tools';
import { registerAppCommands } from './app-commands';
import { chatPermissions } from './chat-permissions';
import { registerGoal } from './goal';
import { registerEndpoints } from './endpoints';
import { runSetup, starterMenu, type SetupActions } from './first-run';
import { growth } from './growth';
import { registerExtensions } from './extensions';
import { registerLocalModels } from './local-models';
import { registerConnectionTools } from './connection-tools';
import { registerWorkflowTools } from './workflow-tools';
import { registerSkillTools } from './skill-tools';
import { registerManualTool } from './manual-tool';
import { askSecret } from './secret-dialog';
import { openDashboard, type Tab, TABS } from './dashboard';
import { terminalNotification, wantsTerminal } from './terminal-notify';
import { registerTheme } from './theme';
import { registerUserShell } from './user-shell';

/** A tuft of sedge, three rows tall, beside the name and the keys worth knowing. */
type Welcome = 'start' | 'resume' | 'command';
const headerLines = (theme: Theme, setup?: Welcome, local?: string) => {
    const leaf = (text: string) => theme.fg('success', text);
    const hint = (key: string, label: string) =>
        `${theme.fg('muted', key)} ${theme.fg('dim', label)}`;
    return [
        '',
        ...[
            `${theme.bold('sedge')} ${theme.fg('dim', `v${VERSION}`)}`,
            setup
                ? [
                      hint(
                          setup === 'command' ? '/sedge setup' : 'Enter',
                          setup === 'resume' ? 'finish setup' : 'get started',
                      ),
                      hint(
                          setup === 'resume' ? '/model' : '/login',
                          setup === 'resume' ? 'change model' : 'sign in',
                      ),
                      hint('/sedge', 'explore'),
                  ].join(theme.fg('dim', '  ·  '))
                : [
                      hint('/model', 'change model'),
                      hint('/sedge', 'agents & tasks'),
                      hint('/', 'commands'),
                  ].join(theme.fg('dim', '  ·  ')),
            setup
                ? theme.fg(
                      'dim',
                      setup === 'resume'
                          ? 'Your model is ready. Finish setup or write a message.'
                          : 'Choose a model, set approvals and try your first chat.',
                  )
                : [hint('/sedge starters', 'ideas to try'), hint('/extensions', 'add tools')].join(
                      theme.fg('dim', '  ·  '),
                  ),
        ].map((text, row) => ` ${leaf((LOGO[row] ?? '').padEnd(6))}  ${text}`),
        ...(local ? [`         ${hint('/local-models', local)}`] : []),
        '',
    ];
};

/** The header component, in the shape pi's `setHeader` takes. */
const header = (setup?: Welcome, local?: string) => (_tui: unknown, theme: Theme) => ({
    render: (width: number) =>
        headerLines(theme, setup, local).map((line) => truncateToWidth(line, width)),
    invalidate: () => {},
});
export const sedgeHeader = header();

interface CompletionDetails {
    readonly source: string;
    readonly prompt: string;
    readonly ok: boolean;
    readonly text: string;
}

/** A notice that isn't finished work, as the chat shows it (the agent here doesn't read it). */
type NoticeEntry = Pick<
    Notice,
    'kind' | 'title' | 'body' | 'text' | 'approvalId' | 'delivered' | 'untrusted' | 'verdict'
>;

const COLLAPSED_LINES = 6;

const errorText = (error: unknown) =>
    error && typeof error === 'object' && 'message' in error
        ? String(error.message)
        : String(error);

// The help is shared with the desktop app, which draws it as a table (packages/core sedge-help.ts).
const HELP = formatSedgeHelp();

/**
 * Sedge inside pi: the TUI is pi itself, and this extension is the bridge to the daemon. It shows
 * the daemon in the footer, adds `/sedge`, and posts a note into the chat whenever background work
 * (a timer, a `/sedge bg` task) finishes, so you see what happened while you were away.
 */
export const sedgeExtension = (
    paths: SedgePaths,
    actions: SetupActions = {},
    registerPermissions = chatPermissions(paths),
): InlineExtension => ({
    name: 'sedge',
    hidden: true,
    factory: (pi: ExtensionAPI) => {
        // `sedge` starts the daemon without waiting for it, so the first connection waits here,
        // off pi's startup path, for the socket to come up. autostart stays off: a second spawn
        // while the first is still booting would only lose the lock race.
        // ManagedRuntime builds (and caches) its layer before running the first effect.
        // Waiting inside the notice watcher misses that race and caches "offline" on a cold start.
        const runtime = ManagedRuntime.make(
            Layer.unwrap(
                Effect.as(waitUntil(paths, true), DaemonLive(paths, { autostart: false })),
            ),
        );
        let watcher: Fiber.Fiber<unknown, unknown> | undefined;
        // Notices from when this TUI opened on; a reconnect asks for those after the last one.
        let since = Date.now();
        const shown = new Set<string>();

        const withDaemon = async <A, E>(
            use: (daemon: Daemon['Service']) => Effect.Effect<A, E>,
        ) => {
            return runtime.runPromise(
                Effect.gen(function* () {
                    return yield* use(yield* Daemon);
                }),
            );
        };

        registerConnectionTools(pi, withDaemon);
        registerWorkflowTools(pi, withDaemon);
        registerSkillTools(pi, withDaemon);
        registerAppTools(pi, withDaemon);
        registerAgentTools(pi, withDaemon);
        registerAccountTools(pi, withDaemon);
        registerManualTool(pi, withDaemon);
        registerGoal(pi, withDaemon);
        registerExtensions(pi, withDaemon);
        const openLocal = registerLocalModels(pi, paths, withDaemon);
        registerEndpoints(pi, withDaemon);
        const refresh = registerPermissions(pi, withDaemon);
        registerAppCommands(pi);
        registerUserShell(pi);
        registerTheme(pi, paths);
        // Sedge's own skills (apps, ui-sdk, the browser): for its chats, never written into pi's.
        pi.on('resources_discover', async () => ({ skillPaths: [builtinSkills()] }));

        // The agent here knows pi; this is what it needs to know about sedge.
        const guide = sedgeGuide(paths);
        pi.on('before_agent_start', (event) => ({
            systemPrompt: `${event.systemPrompt}\n\n${guide}`,
        }));

        const showStatus = async (ctx: ExtensionContext) => {
            try {
                const status = await withDaemon(({ client }) => client.Status());
                // Only news reaches the footer: background work, or an update waiting to apply.
                const news = [
                    status.running.length > 0
                        ? 'daemon working'
                        : status.pending > 0
                          ? `${status.pending} queued`
                          : '',
                    status.update ? `sedge ${status.update} on restart` : '',
                ].filter(Boolean);
                ctx.ui.setStatus('sedge', news.length > 0 ? news.join(' · ') : undefined);
                return status;
            } catch {
                ctx.ui.setStatus('sedge', 'daemon offline');
                return undefined;
            }
        };

        let welcome = 0;
        let local: string | undefined;
        let pending: Welcome | undefined;
        let guiding = false;
        const showSetup = async (ctx: ExtensionContext, resume = false) => {
            if (guiding) return;
            guiding = true;
            try {
                const result = await runSetup(
                    ctx,
                    paths,
                    withDaemon,
                    refresh,
                    openLocal,
                    actions,
                    () => local,
                    resume,
                );
                if (pending === 'resume' && result === 'finished') {
                    pending = undefined;
                    ctx.ui.setHeader(sedgeHeader);
                }
            } catch (error) {
                ctx.ui.notify(`Setup could not finish. ${errorText(error)}`, 'error');
            } finally {
                guiding = false;
            }
        };
        const firstModel = async (ctx: ExtensionContext, revision: number) => {
            try {
                const info = await withDaemon(({ client }) => client.LocalModels());
                if (revision !== welcome) return;
                if (info.models.length || info.downloads.length) {
                    local = info.models.length
                        ? 'Choose a downloaded model'
                        : 'Check your downloads';
                } else if (
                    !/^(1|true|yes)$/i.test(process.env.PI_OFFLINE ?? '') &&
                    canSuggestLocal(info)
                ) {
                    const hits = await withDaemon(({ client }) => client.SearchLocalModels({}));
                    const fit = recommendedLocal(info, hits);
                    if (revision !== welcome || !fit) return;
                    local = `Best fit here · ${fit.name} · ${bytes(choiceOf(fit).size + info.extra)}`;
                }
                if (local) ctx.ui.setHeader(header(pending, local));
            } catch {
                // Login and chat don't depend on the catalogue, even on a first run offline.
            }
        };
        pi.on('model_select', (_, ctx) => {
            welcome++;
            if (ctx.mode !== 'tui' || !pending) return;
            if (pending !== 'resume') ctx.ui.setFooter(undefined);
            pending = actions.open ? 'resume' : undefined;
            ctx.ui.setHeader(header(pending));
        });
        pi.on('session_start', async (_event, ctx) => {
            // Print mode (`sedge -p`) runs one prompt and exits; it has nothing to show.
            if (ctx.mode !== 'tui') return;
            const revision = ++welcome;
            local = undefined;
            const setup = !ctx.model || ctx.model.id === 'unknown';
            pending = setup ? (actions.open ? 'start' : 'command') : undefined;
            ctx.ui.setHeader(header(pending));
            if (setup) {
                // pi's usual footer would say "0.0%/0" and "unknown" before sign-in.
                ctx.ui.setFooter((_tui, theme, data) => ({
                    render(width) {
                        const statuses = [...data.getExtensionStatuses().values()];
                        return [
                            truncateToWidth(
                                theme.fg(
                                    'muted',
                                    ['Choose a model to start', ...statuses].join('  ·  '),
                                ),
                                width,
                            ),
                        ];
                    },
                    invalidate() {},
                }));
                void firstModel(ctx, revision);
            }
            actions.submit = (text) => {
                if (!pending || !ctx.isIdle() || /^[!/]/.test(text.trimStart())) return false;
                if (text.trim()) {
                    if (pending === 'resume') {
                        pending = undefined;
                        ctx.ui.setHeader(sedgeHeader);
                        return false;
                    }
                    // The editor clears itself on submit. Keep this text as a draft through login.
                    ctx.ui.setEditorText(text);
                }
                void showSetup(ctx, pending === 'resume');
                return true;
            };
            ctx.ui.setWorkingIndicator(growth(ctx.ui.theme));
            // Never hold up pi's startup: status and the watcher fill in once the daemon answers.
            void showStatus(ctx);
            watcher ??= runtime.runFork(
                Effect.gen(function* () {
                    const { client } = yield* Daemon;
                    yield* client.WatchNotices({ surface: 'tui', since }).pipe(
                        Stream.runForEach((notice) =>
                            Effect.promise(async () => {
                                since = Math.max(since, notice.createdAt);
                                if (shown.has(notice.id)) return;
                                shown.add(notice.id);
                                await showNotice(notice, ctx);
                            }),
                        ),
                    );
                }).pipe(
                    // Reconnect after a daemon restart (an update, `sedge stop && sedge start`).
                    Effect.retry({ schedule: Schedule.spaced('2 seconds'), times: 30 }),
                    Effect.ignore,
                ),
            );
        });

        /**
         * A notice in the chat: finished work as a message the agent reads on its next turn (it
         * may want to act on it), the rest as notes for you. When nothing else pops it up (no OS
         * notification, no desktop app), it also goes to the terminal as a notification.
         */
        const showNotice = async (notice: Notice, ctx: ExtensionContext) => {
            if (notice.kind === 'finished') {
                const done = {
                    source: notice.source ?? 'cli',
                    prompt: notice.prompt ?? notice.body,
                    ok: notice.ok ?? true,
                    text: notice.text ?? notice.body,
                };
                const label = done.source === 'timer' ? 'Timer' : 'Background task';
                pi.sendMessage<CompletionDetails>({
                    customType: 'sedge',
                    display: true,
                    // The content is what the agent reads on its next turn.
                    content: `${label} ${done.ok ? 'finished' : 'failed'}: ${done.prompt}\n\n${done.text}`,
                    details: done,
                });
                await showStatus(ctx);
            } else {
                pi.appendEntry<NoticeEntry>('sedge-notice', {
                    kind: notice.kind,
                    title: notice.title,
                    body: notice.body,
                    ...(notice.text === undefined ? {} : { text: notice.text }),
                    ...(notice.approvalId === undefined ? {} : { approvalId: notice.approvalId }),
                    ...(notice.delivered === undefined ? {} : { delivered: notice.delivered }),
                    ...(notice.untrusted === undefined ? {} : { untrusted: notice.untrusted }),
                    ...(notice.verdict === undefined ? {} : { verdict: notice.verdict }),
                });
            }
            if (notice.alert && notice.popup === 'none' && process.stdout.isTTY) {
                const settings = await loadConfig(paths).catch(() => undefined);
                if (wantsTerminal(notice, settings?.notifications))
                    process.stdout.write(terminalNotification(notice));
            }
        };

        // Background results read as part of the conversation, not as pi's boxed custom message.
        pi.registerMessageRenderer<CompletionDetails>(
            'sedge',
            (message, { expanded, outputPad }, theme) => {
                const details = message.details;
                if (!details) return undefined;
                const mark = details.ok ? theme.fg('success', '✓') : theme.fg('error', '✗');
                const label = details.source === 'timer' ? 'timer' : 'background';
                const lines = details.text.trim().split('\n');
                const shown = expanded ? lines : lines.slice(0, COLLAPSED_LINES);
                return new Text(
                    [
                        `${mark} ${theme.fg('muted', `sedge ${label}`)} ${theme.fg('dim', details.prompt)}`,
                        ...shown.map((line) => `  ${line}`),
                        ...(shown.length < lines.length
                            ? [theme.fg('dim', `  … ${lines.length - shown.length} more lines`)]
                            : []),
                    ].join('\n'),
                    outputPad,
                    1,
                );
            },
        );

        // Everything else the daemon tells you, as notes in the chat that the agent doesn't read.
        pi.registerEntryRenderer<NoticeEntry>('sedge-notice', (entry, { expanded }, theme) => {
            const notice = entry.data;
            if (!notice) return undefined;
            const mark =
                notice.kind === 'problem' ||
                notice.verdict === 'blocked' ||
                (notice.kind === 'message' && notice.delivered === false)
                    ? theme.fg('error', '!')
                    : notice.kind === 'approval'
                      ? theme.fg('warning', '?')
                      : theme.fg('success', '•');
            const lines = (notice.text ?? notice.body).trim().split('\n');
            // What you're asked to approve is shown whole, so nothing is agreed to unread.
            const visible =
                expanded || notice.kind === 'approval' ? lines : lines.slice(0, COLLAPSED_LINES);
            return new Text(
                [
                    `${mark} ${theme.fg('muted', `sedge · ${notice.title}`)}`,
                    ...visible.map((line) => `  ${line}`),
                    ...(visible.length < lines.length
                        ? [theme.fg('dim', `  … ${lines.length - visible.length} more lines`)]
                        : []),
                    ...(notice.kind === 'approval' && notice.approvalId
                        ? [
                              ...(notice.untrusted
                                  ? [
                                        theme.fg(
                                            'warning',
                                            '  Asked by a run woken by outside content: read it with care.',
                                        ),
                                    ]
                                  : []),
                              theme.fg(
                                  'dim',
                                  `  /sedge approve ${notice.approvalId}  ·  /sedge deny ${notice.approvalId}`,
                              ),
                          ]
                        : []),
                ].join('\n'),
                1,
                0,
            );
        });

        pi.on('session_shutdown', async () => {
            welcome++;
            delete actions.submit;
            for (const fiber of [watcher]) {
                if (fiber) await Effect.runPromise(Fiber.interrupt(fiber));
            }
            await runtime.dispose();
        });

        pi.registerCommand('sedge', {
            description:
                'sedge: its dashboard, status, and tasks for it and its agents (run, tell, approve, deny, stop)',
            getArgumentCompletions: (prefix) =>
                [...TABS, 'status', 'setup', 'starters', 'run', 'tell', 'approve', 'deny', 'stop']
                    .filter((value) => value.startsWith(prefix))
                    .map((value) => ({ value, label: value })),
            handler: async (args, ctx) => {
                const [sub = '', ...rest] = args.trim().split(/\s+/);
                if (sub === '' || (TABS as ReadonlyArray<string>).includes(sub)) {
                    // The dashboard draws in the terminal; elsewhere (an app's chat) say where it is.
                    if (ctx.mode !== 'tui')
                        return ctx.ui.notify(
                            `The dashboard needs a terminal: run \`sedge dash${sub ? ` ${sub}` : ''}${rest[0] ? ` ${rest[0]}` : ''}\`. In the desktop app it's the Activity page.`,
                            'info',
                        );
                    return openDashboard(ctx, withDaemon, (sub || 'agents') as Tab, rest[0]);
                }
                if (sub === 'setup' && ctx.mode === 'tui') return showSetup(ctx);
                if (sub === 'starters' && ctx.mode === 'tui') {
                    const prompt = await starterMenu(ctx);
                    if (prompt) ctx.ui.setEditorText(prompt);
                    return;
                }
                if (sub === 'status') {
                    const status = await showStatus(ctx);
                    if (!status)
                        return ctx.ui.notify('The Sedge daemon is not reachable.', 'error');
                    return ctx.ui.notify(
                        `daemon ${status.info.version} (pid ${status.info.pid}) · running: ${status.running.join(', ') || 'nothing'} · queued: ${status.pending} · timers: ${status.timers}` +
                            (status.update
                                ? ` · ${status.update} installed, applies on restart`
                                : ''),
                        'info',
                    );
                }
                // `bg` is the old name of `run`, kept so it still works.
                if (sub === 'run' || sub === 'bg' || sub === 'tell') {
                    if (sub === 'tell' && !rest.length && ctx.hasUI) {
                        try {
                            const agents = await withDaemon(({ client }) => client.Agents());
                            const labels = agents.map((a) =>
                                [a.name === 'main' ? 'sedge' : a.name, a.purpose]
                                    .filter(Boolean)
                                    .join(' · '),
                            );
                            const picked = await ctx.ui.select(
                                'Choose an agent, then type a task',
                                labels,
                            );
                            const agent = agents[labels.indexOf(picked ?? '')];
                            if (agent) ctx.ui.setEditorText(`/sedge tell ${agent.name} `);
                        } catch (e) {
                            ctx.ui.notify(errorText(e), 'error');
                        }
                        return;
                    }
                    const agent = sub === 'tell' ? rest.shift() : undefined;
                    const task = rest.join(' ');
                    if (!task || (sub === 'tell' && !agent)) {
                        return ctx.ui.notify(
                            sub === 'tell'
                                ? 'Usage: /sedge tell <agent> <task>'
                                : 'Usage: /sedge run <task>',
                            'warning',
                        );
                    }
                    // The first event acknowledges the inbox entry. Keep the editor free while
                    // connecting and never say a task was handed off if it was not accepted.
                    void withDaemon(({ client }) =>
                        client
                            .Prompt({
                                text: task,
                                cwd: ctx.cwd,
                                ...(agent ? { agent } : {}),
                            })
                            .pipe(Stream.runHead),
                    ).then(
                        (result) => {
                            if (result._tag === 'Some' && result.value._tag === 'Queued')
                                ctx.ui.notify(
                                    agent ? `Handed to ${agent}.` : 'Handed to the daemon.',
                                    'info',
                                );
                            else
                                ctx.ui.notify(
                                    'No confirmation. Check /sedge inbox before trying again.',
                                    'warning',
                                );
                        },
                        (error) =>
                            ctx.ui.notify(
                                `Couldn’t confirm that task. ${errorText(error)} Check /sedge inbox.`,
                                'error',
                            ),
                    );
                    return;
                }
                if (sub === 'approve' || sub === 'deny') {
                    const id = rest[0]?.replace(/^#/, '');
                    if (!id) return ctx.ui.notify(`Usage: /sedge ${sub} <id>`, 'warning');
                    try {
                        const secrets: Record<string, string> = {};
                        const held =
                            sub === 'approve'
                                ? (await withDaemon(({ client }) => client.Approvals())).find(
                                      (entry) => entry.id === id,
                                  )
                                : undefined;
                        // Typed here and handed to the daemon: no agent's conversation has them.
                        for (const need of ctx.mode === 'tui' ? (held?.needs ?? []) : []) {
                            const value = await askSecret(
                                ctx,
                                `${held!.summary}: ${need.name}`,
                                `${need.description}${need.optional ? ' (optional)' : ''}`,
                                need.optional,
                            );
                            if (value !== undefined) secrets[need.name] = value;
                            else if (!need.optional)
                                return ctx.ui.notify(
                                    `Not approved: ${need.name} is needed. #${id} still waits for your answer.`,
                                    'warning',
                                );
                        }
                        await withDaemon(({ client }) =>
                            client.Decide({ id, approve: sub === 'approve', secrets }),
                        );
                    } catch (error) {
                        return ctx.ui.notify(errorText(error), 'error');
                    }
                    return ctx.ui.notify(
                        sub === 'approve'
                            ? `Approved #${id}: the agent makes that call now.`
                            : `Denied #${id}: the agent finds another way.`,
                        'info',
                    );
                }
                if (sub === 'stop') {
                    await withDaemon(({ client }) => client.Shutdown({ restart: false }));
                    ctx.ui.setStatus('sedge', 'daemon stopped');
                    return ctx.ui.notify('The daemon stops after its current run.', 'info');
                }
                if (sub === 'help') return ctx.ui.notify(HELP, 'info');
                ctx.ui.notify(
                    `There's no /sedge command or tab called "${sub}".\n\n${HELP}`,
                    'warning',
                );
            },
        });
    },
});
