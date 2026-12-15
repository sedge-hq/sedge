import { confirmChange } from './chat-permissions';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { selfCommand } from '@sedge-hq/core';
import {
    describeChanges,
    describeConnection,
    describeKind,
    describeOptions,
    findPackages,
    installWords,
    OPTION_HELP,
    packageSpec,
    signalChanges,
} from '@sedge-hq/protocol';
import { Effect } from 'effect';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Type } from 'typebox';
import type { Daemon } from './client';
import { askSecret } from './secret-dialog';

export type WithDaemon = <A, E>(
    use: (daemon: Daemon['Service']) => Effect.Effect<A, E>,
) => Promise<A>;

const text = (value: string) => ({
    content: [{ type: 'text' as const, text: value }],
    details: undefined,
});

type Update = ((partial: ReturnType<typeof text>) => void) | undefined;

/**
 * Runs a sedge subcommand for a tool (install, uninstall) and streams what it's doing through the
 * tool's updates, so the TUI and the app show it live under the confirmed call: the headline, then
 * the last few lines of its output, trimmed. Never waits on a prompt (no stdin) and gives up after
 * `timeoutMs` with a message instead of hanging.
 */
export async function runWithProgress(
    args: ReadonlyArray<string>,
    headline: string,
    onUpdate: Update,
    timeoutMs = 300_000,
): Promise<{ code: number | null; out: string; err: string; timedOut: boolean }> {
    const started = Date.now();
    const lines: string[] = [];
    let last = 0;
    const show = (force = false) => {
        if (!onUpdate || (!force && Date.now() - last < 250)) return;
        last = Date.now();
        const seconds = Math.round((Date.now() - started) / 1000);
        onUpdate(text([`${headline} (${seconds}s)`, ...lines.slice(-6)].join('\n')));
    };
    show(true);
    const proc = Bun.spawn([...args], { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
    let timedOut = false;
    const timer = setTimeout(() => {
        timedOut = true;
        proc.kill();
    }, timeoutMs);
    const ticker = setInterval(() => show(true), 1000);
    const read = async (stream: ReadableStream<Uint8Array>) => {
        let all = '';
        let partial = '';
        const decoder = new TextDecoder();
        for await (const chunk of stream) {
            const piece = decoder.decode(chunk, { stream: true });
            all += piece;
            partial += piece;
            const split = partial.split(/\r?\n|\r/);
            partial = split.pop() ?? '';
            for (const line of split) {
                const trimmed = line.trim().slice(0, 160);
                if (trimmed) lines.push(trimmed);
            }
            show();
        }
        return all;
    };
    const [code, out, err] = await Promise.all([proc.exited, read(proc.stdout), read(proc.stderr)]);
    clearTimeout(timer);
    clearInterval(ticker);
    return { code, out, err, timedOut };
}

const EVENT_OPTIONS = {
    match: Type.Optional(
        Type.String({
            description: OPTION_HELP.match,
        }),
    ),
    ignore: Type.Optional(
        Type.String({
            description: OPTION_HELP.ignore,
        }),
    ),
    when: Type.Optional(
        Type.String({
            description: OPTION_HELP.when,
        }),
    ),
    throttle: Type.Optional(
        Type.String({
            description: OPTION_HELP.throttle,
        }),
    ),
    batch: Type.Optional(
        Type.String({
            description: OPTION_HELP.batch,
        }),
    ),
    debounce: Type.Optional(
        Type.String({
            description: OPTION_HELP.debounce,
        }),
    ),
    keep: Type.Optional(
        Type.Union([Type.Literal('last'), Type.Literal('all')], {
            description: OPTION_HELP.keep,
        }),
    ),
    per: Type.Optional(
        Type.String({
            description: OPTION_HELP.per,
        }),
    ),
    changes: Type.Optional(
        Type.String({
            description: OPTION_HELP.changes,
        }),
    ),
    triage: Type.Optional(
        Type.Boolean({
            description: OPTION_HELP.triage,
        }),
    ),
    labels: Type.Optional(
        Type.Array(Type.String(), {
            description: OPTION_HELP.labels,
        }),
    ),
    remember: Type.Optional(
        Type.String({
            description: OPTION_HELP.remember,
        }),
    ),
    wakeOn: Type.Optional(
        Type.Array(Type.String(), {
            description: OPTION_HELP.wakeOn,
        }),
    ),
    once: Type.Optional(
        Type.Boolean({
            description: OPTION_HELP.once,
        }),
    ),
    until: Type.Optional(
        Type.String({
            description: OPTION_HELP.until,
        }),
    ),
    thread: Type.Optional(
        Type.Union([Type.Literal('own'), Type.Literal('each')], {
            description: OPTION_HELP.thread,
        }),
    ),
    reaction: Type.Optional(
        Type.Object(
            {
                send: Type.Optional(
                    Type.String({ description: 'A message to the user, as written.' }),
                ),
                set: Type.Optional(
                    Type.Record(Type.String(), Type.Unknown(), {
                        description: 'Named values to set, as written, like { "door": "open" }.',
                    }),
                ),
                run: Type.Optional(
                    Type.String({
                        description:
                            'A shell command, as written, run in the workspace (in the sandbox when it is on). The event reaches it only in the environment: SEDGE_EVENT and SEDGE_EVENT_DETAILS.',
                    }),
                ),
                wake: Type.Optional(
                    Type.Boolean({ description: 'Also wake the agent. Without it, nobody wakes.' }),
                ),
            },
            {
                description: OPTION_HELP.reaction,
            },
        ),
    ),
};

/** The nearest package.json above `dir` that declares sedge channels or signals, if any. */
export const kitPackage = async (
    dir: string,
): Promise<{ name: string; dir: string } | undefined> => {
    for (let current = dir; ; current = dirname(current)) {
        const pkg = await readFile(join(current, 'package.json'), 'utf8')
            .then((t) => JSON.parse(t) as { name?: string; sedge?: { plugins?: unknown } })
            .catch(() => undefined);
        if (pkg)
            return pkg.sedge?.plugins ? { name: pkg.name ?? current, dir: current } : undefined;
        if (dirname(current) === current) return undefined;
    }
};

/** Bundles a module with everything it imports, using this binary as Bun. */
export const bundleModule = async (
    file: string,
    temporaryParent = tmpdir(),
): Promise<{ code: string } | { error: string }> => {
    const dir = await mkdtemp(join(temporaryParent, 'sedge-kind-'));
    try {
        const out = join(dir, 'module.js');
        const proc = Bun.spawn(
            [process.execPath, 'build', file, '--target=bun', '--format=esm', `--outfile=${out}`],
            { env: { ...process.env, BUN_BE_BUN: '1' }, stdout: 'ignore', stderr: 'pipe' },
        );
        const [code, stderr] = await Promise.all([proc.exited, new Response(proc.stderr).text()]);
        if (code !== 0) return { error: stderr.trim() };
        return { code: await readFile(out, 'utf8') };
    } finally {
        await rm(dir, { recursive: true, maxRetries: 3 });
    }
};

const message = (error: unknown) =>
    error && typeof error === 'object' && 'message' in error
        ? String(error.message)
        : String(error);

/**
 * Channels and signals in the TUI. The agent connects them when you ask ("set up telegram", "tell
 * me when my CI fails") and chat permissions govern each change. Secrets are typed into a hidden field that goes
 * straight to the daemon and on to the keychain; they never pass through the conversation.
 */
export const registerConnectionTools = (pi: ExtensionAPI, withDaemon: WithDaemon) => {
    const overview = async (type: 'channel' | 'signal') => {
        const [connections, kinds] = await Promise.all([
            withDaemon(({ client }) => client.Connections()),
            withDaemon(({ client }) => client.Kinds()),
        ]);
        const mine = connections.filter((c) => c.type === type || c.type === 'unknown');
        const available = kinds.filter((k) => k.type === type);
        return { mine, available };
    };

    pi.registerTool({
        name: 'channels',
        label: 'Channels',
        description:
            'List the channels sedge talks to the user on (Telegram, for example), how each is doing, and the channel kinds that are installed, with their settings.',
        promptSnippet: 'See how sedge reaches the user, and what can be connected',
        parameters: Type.Object({}),
        execute: async () => {
            const { mine, available } = await overview('channel');
            return text(
                `Connected:\n${mine.map(describeConnection).join('\n') || '(none)'}\n\nKinds that can be connected:\n${available.map(describeKind).join('\n') || '(none installed; `install` adds them, e.g. "telegram")'}`,
            );
        },
    });

    pi.registerTool({
        name: 'signals',
        label: 'Signals',
        description:
            'List the signals that wake sedge when something happens elsewhere, what it does for each, and the signal kinds that are installed, with their settings.',
        promptSnippet: 'See what wakes sedge up, and what can be connected',
        parameters: Type.Object({}),
        execute: async () => {
            const { mine, available } = await overview('signal');
            return text(
                `Connected:\n${mine.map(describeConnection).join('\n') || '(none)'}\n\nKinds that can be connected:\n${available.map(describeKind).join('\n') || '(none installed)'}\n\nTry find_packages by task before writing a custom signal.`,
            );
        },
    });

    pi.registerTool({
        name: 'connect',
        label: 'Connect',
        description:
            "Connect a channel or signal of an installed kind. Pass its settings except secrets: the user is asked for each secret in a hidden field. For a signal, `instruction` says what to do when it fires, in the user's words; `match`, `ignore` and `when` filter its events before they wake the agent, `throttle` quiets a repeating one, `batch` gathers a noisy one's events into one run, and `triage` has a cheap model decide which events need the agent. A channel returns an invite link that pairs the user's account.",
        promptSnippet: 'Connect a channel (Telegram …) or a signal (CI, a feed …)',
        promptGuidelines: [
            'Never ask the user to paste a token or password into the chat: connect asks for secrets in a hidden field.',
        ],
        parameters: Type.Object({
            name: Type.String({ description: 'Lowercase name, e.g. "telegram" or "ci".' }),
            kind: Type.String({ description: 'An installed kind (see channels / signals).' }),
            settings: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
            instruction: Type.Optional(
                Type.String({ description: 'For a signal: what to do when it fires.' }),
            ),
            ...EVENT_OPTIONS,
            agent: Type.Optional(
                Type.String({
                    description:
                        'The agent what it brings goes to (see agents); main when left out.',
                }),
            ),
        }),
        execute: async (_id, params, _signal, _update, ctx) => {
            const kinds = await withDaemon(({ client }) => client.Kinds());
            const kind = kinds.find((k) => k.name === params.kind);
            if (!kind) {
                return text(
                    `No kind "${params.kind}" is installed (installed: ${kinds.map((k) => k.name).join(', ') || 'none'}). Install it with the install tool.`,
                );
            }
            const settings = params.settings ?? {};
            const problem = await withDaemon(({ client }) =>
                client.CheckSettings({ kind: params.kind, settings }).pipe(Effect.result),
            );
            if (problem._tag === 'Failure')
                return text(`Not connected: ${message(problem.failure)}`);
            if (problem.success) return text(`Not connected: ${problem.success}`);

            const shown = Object.entries(settings).map(([k, v]) => `· ${k}: ${JSON.stringify(v)}`);
            const ok = await confirmChange(
                pi,
                ctx,
                `Connect the ${kind.type} "${params.name}" (${kind.name})?`,
                [
                    kind.summary,
                    ...shown,
                    ...(params.instruction ? [`· when it fires: ${params.instruction}`] : []),
                    ...describeOptions(params),
                    ...(kind.fields.some((f) => f.secret)
                        ? ['Secrets are asked for next and kept in your keychain.']
                        : []),
                ].join('\n'),
            );
            if (!ok) return text('The user declined; nothing was connected.');

            const secrets: Record<string, string> = {};
            for (const field of kind.fields.filter((f) => f.secret)) {
                // A secret an account stands in for: not asked when the account is given, and
                // needed when it isn't.
                const standIn = kind.fields.find((f) => f.instead === field.name);
                const accountGiven =
                    standIn !== undefined &&
                    settings[standIn.name] !== undefined &&
                    settings[standIn.name] !== '';
                if (accountGiven) continue;
                const value = await askSecret(
                    ctx,
                    `${params.name}: ${field.name}`,
                    field.description,
                    field.optional && !standIn,
                );
                if (value === undefined) {
                    if (!field.optional || standIn) {
                        return text(
                            `The user cancelled; ${field.name} is needed${standIn ? ` (or an account in ${standIn.name})` : ''}, so nothing was connected.`,
                        );
                    }
                    continue;
                }
                secrets[field.name] = value;
            }

            const connected = await withDaemon(({ client }) =>
                client
                    .Connect({
                        name: params.name,
                        kind: params.kind,
                        settings,
                        secrets,
                        instruction: params.instruction ?? null,
                        ...(params.match ? { match: params.match } : {}),
                        ...(params.ignore ? { ignore: params.ignore } : {}),
                        ...(params.batch ? { batch: params.batch } : {}),
                        ...(params.when ? { when: params.when } : {}),
                        ...(params.throttle ? { throttle: params.throttle } : {}),
                        ...(params.debounce ? { debounce: params.debounce } : {}),
                        ...(params.keep ? { keep: params.keep } : {}),
                        ...(params.per ? { per: params.per } : {}),
                        ...(params.changes ? { changes: params.changes } : {}),
                        ...(params.triage ? { triage: true } : {}),
                        ...(params.labels?.length ? { labels: params.labels } : {}),
                        ...(params.wakeOn?.length ? { wakeOn: params.wakeOn } : {}),
                        ...(params.remember ? { remember: params.remember } : {}),
                        ...(params.once ? { once: true } : {}),
                        ...(params.agent ? { agent: params.agent } : {}),
                        ...(params.until ? { until: params.until } : {}),
                        ...(params.thread ? { thread: params.thread } : {}),
                        ...(params.reaction ? { reaction: params.reaction } : {}),
                    })
                    .pipe(Effect.result),
            );
            if (connected._tag === 'Failure')
                return text(`Not connected: ${message(connected.failure)}`);
            return text(
                connected.success.invite
                    ? `Connected. To pair their account, give the user this, exactly: ${connected.success.invite}\nIt pairs whoever uses it, works once and expires in 30 minutes; until then the channel answers no one.`
                    : `Connected; ${params.name} is running.`,
            );
        },
    });

    pi.registerTool({
        name: 'invite',
        label: 'Invite',
        description:
            'A new one-time invite link for a connected channel: to pair another account, or when the last link expired.',
        parameters: Type.Object({ name: Type.String() }),
        execute: async (_id, params) => {
            const link = await withDaemon(({ client }) =>
                client.Invite({ name: params.name }).pipe(Effect.result),
            );
            return text(
                link._tag === 'Failure'
                    ? `No invite: ${message(link.failure)}`
                    : `Invite link (one use, 30 minutes): ${link.success}`,
            );
        },
    });

    pi.registerTool({
        name: 'update_signal',
        label: 'Update signal',
        description:
            'Change what a connected signal does when it fires, or which agent it goes to (`agent`): its `instruction`, the `match`, `ignore` and `when` filters, the `throttle` and `batch` windows, `triage`, its `labels` and `wakeOn`, `remember`, `reaction`, `thread`, `once` and `until`; or turn it off and on with `enabled` (on again after `once` or `until` ended it). Leave out what stays; pass an empty string, an empty list or false to clear one.',
        parameters: Type.Object({
            name: Type.String(),
            instruction: Type.Optional(Type.String()),
            ...EVENT_OPTIONS,
            enabled: Type.Optional(
                Type.Boolean({ description: 'Turn the signal off (false) or back on (true).' }),
            ),
            agent: Type.Optional(
                Type.String({
                    description: 'Give it to another agent; "main" gives it back to main.',
                }),
            ),
        }),
        execute: async (_id, params, _signal, _update, ctx) => {
            const { name, ...changes } = params;
            const shown = describeChanges(changes);
            if (shown.length === 0) return text('Nothing to change.');
            const ok = await confirmChange(
                pi,
                ctx,
                `Change the signal "${name}"?`,
                shown.join('\n'),
            );
            if (!ok) return text('The user declined; nothing changed.');
            const payload = signalChanges(changes);
            const updated = await withDaemon(({ client }) =>
                client
                    .UpdateSignal({ name, ...payload } as Parameters<typeof client.UpdateSignal>[0])
                    .pipe(Effect.result),
            );
            return text(
                updated._tag === 'Failure'
                    ? `Not changed: ${message(updated.failure)}`
                    : `Changed ${name}; it applies to the next event.`,
            );
        },
    });

    pi.registerTool({
        name: 'mcp_servers',
        label: 'MCP servers',
        description:
            "The MCP servers sedge's daemon connected from mcp.json, and how each is doing; with `server`, that server's tools. Use it to set up an `mcp` signal (which asks a server's tool or resource on a schedule) with the right server and tool names.",
        parameters: Type.Object({ server: Type.Optional(Type.String()) }),
        execute: async (_id, params) => {
            if (params.server) {
                const tools = await withDaemon(({ client }) =>
                    client.McpTools({ server: params.server! }).pipe(Effect.result),
                );
                if (tools._tag === 'Failure') return text(`Can't tell: ${message(tools.failure)}`);
                if (tools.success.length === 0) return text(`${params.server} offers no tools.`);
                return text(
                    tools.success
                        .map(
                            (t) =>
                                `- ${t.name}${t.description ? `: ${t.description.split('\n')[0]}` : ''}`,
                        )
                        .join('\n'),
                );
            }
            const servers = await withDaemon(({ client }) =>
                client.McpServers().pipe(Effect.result),
            );
            if (servers._tag === 'Failure') return text(`Can't tell: ${message(servers.failure)}`);
            if (servers.success.length === 0)
                return text(
                    'The daemon has no MCP servers: add them to ~/.pi/agent/mcp.json (or /mcp), then sedge stop && sedge start.',
                );
            return text(servers.success.map((s) => `- ${s.name}: ${s.status}`).join('\n'));
        },
    });

    pi.registerTool({
        name: 'signal_events',
        label: 'Signal events',
        description:
            "What became of a signal's last events, newest first: which filter stopped each, whether it was throttled, remembered or handled by its `reaction`, and for those that woke the agent, how that went (triage's call, the run's answer). Use it when the user asks why sedge did or didn't react to something.",
        parameters: Type.Object({ name: Type.String() }),
        execute: async (_id, params) => {
            const events = await withDaemon(({ client }) =>
                client.SignalEvents({ name: params.name }).pipe(Effect.result),
            );
            if (events._tag === 'Failure') return text(`Can't tell: ${message(events.failure)}`);
            if (events.success.length === 0)
                return text(
                    `${params.name} hasn't reported anything since sedge started keeping track.`,
                );
            return text(
                events.success
                    .map(
                        (e) =>
                            `- ${new Date(e.at).toLocaleString()}: ${e.outcome}${e.result ? `\n  result: ${e.result.slice(0, 300)}` : ''}\n  event: ${e.text.replaceAll('\n', ' ').slice(0, 200)}`,
                    )
                    .join('\n'),
            );
        },
    });

    pi.registerTool({
        name: 'test_signal',
        label: 'Test signal',
        description:
            "Try an event against a signal without doing anything: shows, step by step, which filter would stop it, whether the throttle would, and what would happen next (remember, reaction, triage, which agent wakes). For checking a signal's setup, or why a real event didn't get through. `text` is the event's text; `details` its structured data, as the signal reports it (what `when` reads).",
        parameters: Type.Object({
            name: Type.String(),
            text: Type.String(),
            details: Type.Optional(Type.Unknown()),
        }),
        execute: async (_id, params) => {
            const steps = await withDaemon(({ client }) =>
                client
                    .TestSignal({
                        name: params.name,
                        text: params.text,
                        ...(params.details === undefined ? {} : { details: params.details }),
                    })
                    .pipe(Effect.result),
            );
            return text(
                steps._tag === 'Failure'
                    ? `Can't test: ${message(steps.failure)}`
                    : steps.success.map((step) => `· ${step}`).join('\n'),
            );
        },
    });

    pi.registerTool({
        name: 'disconnect',
        label: 'Disconnect',
        description: 'Stop a channel or signal and forget it, with its secrets.',
        parameters: Type.Object({ name: Type.String() }),
        execute: async (_id, params, _signal, onUpdate, ctx) => {
            const ok = await confirmChange(
                pi,
                ctx,
                `Disconnect "${params.name}"?`,
                'This removes its settings, secrets, pairings and recent events. You’ll need to pair a channel again.',
            );
            if (!ok) return text('The user declined.');
            onUpdate?.(text(`Disconnecting ${params.name}…`));
            const removed = await withDaemon(({ client }) =>
                client.Disconnect({ name: params.name }).pipe(Effect.result),
            );
            return text(
                removed._tag === 'Failure'
                    ? `Not disconnected: ${message(removed.failure)}`
                    : `Disconnected ${params.name}.`,
            );
        },
    });

    pi.registerTool({
        name: 'install',
        label: 'Install',
        description:
            'Install a package of channels and signals: any official connector name from find_packages (like matrix, weather or github-release), any npm package name, or the path of a package folder (one whose package.json lists "sedge": { "plugins": … }). Its code runs inside the sedge daemon with the user\'s rights.',
        parameters: Type.Object({
            name: Type.String({ description: 'e.g. "telegram", an npm name, or a folder path.' }),
        }),
        execute: async (_id, params, _signal, onUpdate, ctx) => {
            const spec = packageSpec(params.name);
            const ok = await confirmChange(pi, ctx, `Install ${spec}?`, installWords(spec));
            if (!ok) return text('The user declined; nothing was installed.');
            const run = await runWithProgress(
                selfCommand('install', spec),
                `Installing ${spec}…`,
                onUpdate,
            );
            if (run.timedOut)
                return text(
                    `Installing ${spec} gave up after 5 minutes (the network, or the registry, didn't answer). Try again.`,
                );
            if (run.code !== 0)
                return text(
                    `Installing ${spec} failed:\n${(run.err || run.out).trim() || `it exited with ${run.code}`}`,
                );
            return text(`${run.out.trim()}\nNow connect one with the connect tool.`);
        },
    });

    pi.registerTool({
        name: 'uninstall',
        label: 'Uninstall',
        description:
            'Uninstall a package of channels and signals that install added: "telegram" or its full npm name. Its kinds must not be connected: disconnect those first.',
        parameters: Type.Object({
            name: Type.String({ description: 'e.g. "telegram" or an npm name.' }),
        }),
        execute: async (_id, params, _signal, onUpdate, ctx) => {
            const ok = await confirmChange(
                pi,
                ctx,
                `Uninstall ${packageSpec(params.name)}?`,
                'Its channels and signals can no longer be connected until you install it again.',
            );
            if (!ok) return text('The user declined; nothing was uninstalled.');
            const run = await runWithProgress(
                selfCommand('uninstall', params.name),
                `Uninstalling ${packageSpec(params.name)}…`,
                onUpdate,
            );
            if (run.timedOut) return text('Uninstalling gave up after 5 minutes. Try again.');
            if (run.code !== 0)
                return text(
                    `Uninstalling failed:\n${(run.err || run.out).trim() || `it exited with ${run.code}`}`,
                );
            return text(run.out.trim());
        },
    });

    pi.registerTool({
        name: 'set_icon',
        label: 'Set icon',
        description:
            "Give a connector an emoji, shown on its card in the desktop app: a channel or signal kind (a new one you made, say), an MCP server, an account or a pi extension. Pick one that says what it's for (🐦 for X, 📬 for mail). An empty icon takes it away.",
        promptSnippet: 'Give a channel, signal, MCP server or account an icon',
        parameters: Type.Object({
            type: Type.Union(
                [
                    Type.Literal('kind'),
                    Type.Literal('mcp'),
                    Type.Literal('account'),
                    Type.Literal('extension'),
                ],
                { description: 'kind for a channel or signal kind; else what it is.' },
            ),
            name: Type.String({
                description: "Its name: the kind's, the server's, the account's or the package's.",
            }),
            icon: Type.String({ description: 'One emoji, or empty to take it away.' }),
        }),
        execute: async (_id, params) => {
            if (params.type === 'kind') {
                const kinds = await withDaemon(({ client }) => client.Kinds());
                if (!kinds.some((k) => k.name === params.name))
                    return text(
                        `No kind is called "${params.name}". Kinds: ${kinds.map((k) => k.name).join(', ') || 'none'}.`,
                    );
            }
            if (params.type === 'account') {
                const accounts = await withDaemon(({ client }) => client.Accounts());
                if (!accounts.some((a) => a.name === params.name))
                    return text(
                        `No account is called "${params.name}". Accounts: ${accounts.map((a) => a.name).join(', ') || 'none'}.`,
                    );
            }
            const icon = params.icon.trim();
            const done = await withDaemon(({ client }) =>
                client
                    .UpdateConfig({
                        changes: { icons: { [`${params.type}:${params.name}`]: icon || null } },
                    })
                    .pipe(Effect.result),
            );
            if (done._tag === 'Failure') return text(`No icon set: ${message(done.failure)}`);
            return text(
                icon
                    ? `${params.name} shows ${icon} on its card in the desktop app.`
                    : `${params.name} shows its own mark again.`,
            );
        },
    });

    pi.registerTool({
        name: 'find_packages',
        label: 'Find packages',
        description:
            'Find official channels and signals locally by task or service. Prefix a query with npm: only for a public community search. Use install to add a package.',
        promptSnippet: 'Find channels and signals by task or service',
        parameters: Type.Object({
            query: Type.Optional(Type.String({ description: 'Words to look for, e.g. "slack".' })),
        }),
        execute: async (_id, params) => text(await findPackages(params.query)),
    });

    pi.registerTool({
        name: 'create_signal',
        label: 'Create signal',
        description:
            'Register a signal (or channel) module you wrote: a .ts file whose default export is defineSignal(...) or defineChannel(...) from @sedge-hq/kit. It is bundled with what it imports and runs inside the sedge daemon with their rights. For a package folder, use install instead.',
        parameters: Type.Object({
            name: Type.String({ description: 'The file name it is kept under, lowercase.' }),
            path: Type.String({ description: 'Path of the module file.' }),
        }),
        execute: async (_id, params, _signal, _update, ctx) => {
            const file = resolve(ctx.cwd, params.path);
            const code = await readFile(file, 'utf8').catch(() => undefined);
            if (code === undefined) return text(`Cannot read ${file}.`);
            const owner = await kitPackage(dirname(file));
            if (owner) {
                return text(
                    `${file} belongs to the package ${owner.name} (${owner.dir}). Install the package instead: install with name "${owner.dir}".`,
                );
            }
            // Bundled here, where its relative files and dependencies resolve; the daemon gets one
            // self-contained file.
            const bundled = await bundleModule(file);
            if ('error' in bundled) return text(`Could not bundle ${file}:\n${bundled.error}`);
            const imports = [...code.matchAll(/^\s*import[^'"]*['"]([^'"]+)['"]/gm)].map(
                (m) => m[1],
            );
            const ok = await confirmChange(
                pi,
                ctx,
                `Register ${params.name}?`,
                `${file} (${code.length} characters; imports ${imports.join(', ') || 'nothing'}, bundled in) becomes a program that runs inside the sedge daemon with your rights, outside any sandbox. Read the file before you say yes; what you approve is copied and that copy is what runs.`,
            );
            if (!ok) return text('The user declined; nothing was registered.');
            const added = await withDaemon(({ client }) =>
                client.AddKind({ name: params.name, code: bundled.code }).pipe(Effect.result),
            );
            return text(
                added._tag === 'Failure'
                    ? `Not registered: ${message(added.failure)}`
                    : `Registered the ${added.success.type} kind ${added.success.name}: ${added.success.summary}. Connect it with the connect tool.`,
            );
        },
    });
};
