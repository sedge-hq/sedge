import type {
    ExtensionAPI,
    ExtensionContext,
    ToolCallEventResult,
} from '@earendil-works/pi-coding-agent';
import { type ChatPolicy, describeCall, loadConfig, type SedgePaths } from '@sedge-hq/core';
import type { Effect } from 'effect';
import type { Daemon } from './client';

type WithDaemon = <A, E>(use: (daemon: Daemon['Service']) => Effect.Effect<A, E>) => Promise<A>;

/** What a chat was told: how it runs tools, and what you said it needn't ask about again. */
interface Choice {
    readonly mode: ChatPolicy;
    readonly allowed: ReadonlyArray<string>;
}

/** The session entry that keeps it, so a chat you come back to still asks. */
const ENTRY = 'sedge-permissions';
/** The footer's status; the desktop app reads it for its chip. */
export const STATUS = 'sedge-permissions';

/**
 * Tools an ask-first chat runs without asking: the ones that only look, and sedge's own that ask
 * by themselves before they do anything. Everything else asks, so a tool nobody thought of does too
 * (`tell_agent` and `invite` act at once: they aren't here).
 */
const LOOKS =
    'read grep find ls tool_search manual agents accounts channels signals signal_events ' +
    'test_signal find_packages inbox outbox timers models state';
// These tools show a specific preview after validating the input. Never put the generic
// "Use this tool?" dialog in front of the same question.
const CONFIRMS =
    'create_agent remove_agent set_model set_value sign_in sign_out connect update_signal ' +
    'disconnect install uninstall create_signal save_app remove_app save_dashboard ' +
    'add_mcp_server remove_mcp_server save_workflow remove_workflow add_workflow import_workflow ' +
    'install_skill remove_skill';
const NEVER_ASKS = new Set(`${LOOKS} ${CONFIRMS}`.split(' '));

/** What you last asked in this chat: the task the judge weighs a call against. */
const lastAsked = (ctx: ExtensionContext) => {
    const message = ctx.sessionManager
        .getEntries()
        .findLast(
            (e) =>
                e.type === 'message' &&
                (e as { message?: { role?: string } }).message?.role === 'user',
        ) as { message?: { content?: unknown } } | undefined;
    const content = message?.message?.content;
    const text =
        typeof content === 'string'
            ? content
            : Array.isArray(content)
              ? content.map((part: { text?: string }) => part.text ?? '').join('')
              : '';
    return text.slice(0, 2_000) || undefined;
};

/** The question for a call, and what "don't ask again" would cover: every command, every edit, or the tool. */
const question = (toolName: string, input: Record<string, unknown>) => {
    if (toolName === 'bash' || toolName === 'powershell')
        return { title: 'Run this command?', covers: 'bash', words: 'commands' };
    if (toolName === 'write' || toolName === 'edit')
        return { title: 'Change this file?', covers: 'write', words: 'file changes' };
    // What you hand over runs as work you started: with nobody asking (host.ts).
    if (toolName === 'tell_agent')
        return {
            title: `Hand this to ${String(input.agent)}? It runs its tools without asking you.`,
            covers: toolName,
            words: 'handing over tasks',
        };
    return { title: `Use ${toolName}?`, covers: toolName, words: toolName };
};

const MODES: Record<string, ChatPolicy> = { ask: 'ask', auto: 'auto', free: 'allow' };
const WORDS: Record<ChatPolicy, string> = {
    ask: 'This chat asks you before it runs a command, changes a file or uses another tool.',
    auto: "This chat has sedge's judge decide on each command, file change or tool, and asks you when it isn't sure.",
    allow: 'This chat runs tools without asking.',
};
const USAGE =
    'Usage: /permissions [ask|auto|free] for this chat; /permissions default ask|auto|free for every chat; /permissions sedge ask|auto|yolo for what sedge does unwatched; /permissions judge <provider/model> for the judge';

/** What sedge does unwatched, in words. */
const SEDGE_MODES: Record<string, string> = {
    ask: 'sedge asks you before the steps set to ask first.',
    auto: "sedge's judge decides those steps, and asks you when it isn't sure. Runs woken by outside content still ask you.",
    yolo: 'sedge asks nobody: everything set to ask first runs. What you set to never happen still does not.',
};

// Keep the decision with the extension that registered the tool, including after a reload.
// A missing permission handler must never silently authorize a change.
const modes = new WeakMap<ExtensionAPI, () => Promise<Choice>>();

/** A setup tool's own preview. This only replaces permission prompts, never requests for input. */
export async function confirmChange(
    pi: ExtensionAPI,
    ctx: ExtensionContext,
    title: string,
    detail: string,
): Promise<boolean> {
    if ((await modes.get(pi)?.())?.mode === 'allow') return true;
    return ctx.hasUI !== false && ctx.ui.confirm(title, detail);
}

export const chatPermissions = (paths: SedgePaths) => {
    // Outlives a session: a fork starts from an earlier point of the old one, which may be from
    // before you told it to ask, and must not go back to running freely.
    let current: Choice | undefined;

    return (pi: ExtensionAPI, withDaemon: WithDaemon) => {
        const saved = (ctx: ExtensionContext): Choice | undefined => {
            const entry = ctx.sessionManager
                .getEntries()
                .findLast((e) => e.type === 'custom' && e.customType === ENTRY);
            return entry?.type === 'custom' ? (entry.data as Choice) : undefined;
        };
        const choice = async (): Promise<Choice> => {
            if (current) return current;
            // A config that can't be read might have said to ask.
            const mode = await loadConfig(paths).then(
                (config) => config.permissions?.chat ?? 'allow',
                () => 'ask' as const,
            );
            return { mode, allowed: [] };
        };
        modes.set(pi, choice);
        const show = async (ctx: ExtensionContext) => {
            // The desktop keeps an explicit choice across moves and default changes.
            if (ctx.mode === 'rpc') ctx.ui.setStatus('sedge-permissions-override', current?.mode);
            ctx.ui.setStatus(
                STATUS,
                { ask: 'asks first', auto: 'judge decides', allow: undefined }[
                    (await choice()).mode
                ],
            );
        };
        const choose = async (next: Choice, ctx: ExtensionContext) => {
            current = next;
            pi.appendEntry<Choice>(ENTRY, next);
            await show(ctx);
        };

        pi.on('session_start', async (event, ctx) => {
            const before = current;
            current = saved(ctx);
            if (event.reason === 'fork' && before) await choose(before, ctx);
            else await show(ctx);
        });
        // The default may have changed since (`/permissions default`, the app's Settings).
        pi.on('before_agent_start', (_event, ctx) => show(ctx));

        // Calls made at once are asked about one at a time, so "don't ask again" counts for the next.
        let asking: Promise<unknown> = Promise.resolve();
        const ask = async (
            toolName: string,
            input: Record<string, unknown>,
            ctx: ExtensionContext,
        ): Promise<ToolCallEventResult | undefined> => {
            const now = await choice();
            const { title, covers, words } = question(toolName, input);
            if (now.mode === 'allow' || now.allowed.includes(covers)) return undefined;
            // Auto: the judge first. It runs it, refuses it, or leaves it to you as before.
            if (now.mode === 'auto') {
                const verdict = await withDaemon(({ client }) =>
                    client.JudgeCall({
                        tool: toolName,
                        call: describeCall(toolName, input),
                        ...(lastAsked(ctx) ? { task: lastAsked(ctx) } : {}),
                        cwd: ctx.cwd,
                    }),
                ).catch(() => undefined);
                if (verdict?.verdict === 'allow') return undefined;
                if (verdict?.verdict === 'deny')
                    return {
                        block: true,
                        reason: `Not run: sedge's judge (${verdict.model ?? 'its model'}) refused it: ${verdict.reason}. Don't get the same done another way: tell the user what you wanted to do and why.`,
                    };
            }
            if (!ctx.hasUI)
                return {
                    block: true,
                    reason: `Not run: chats ask first here (permissions.chat), and there is nobody to ask. The user can allow it with /permissions default free.`,
                };
            const always = `Allow ${words} in this chat`;
            const answer = await ctx.ui.select(
                `${title}\n\n${describeCall(toolName, input)}`,
                ['Allow', always, 'Deny'],
                { blockedKind: 'permission', ...(ctx.signal ? { signal: ctx.signal } : {}) },
            );
            if (answer === 'Allow') return undefined;
            if (answer === always) {
                // Read again: the mode can change while the question is up.
                const then = await choice();
                await choose({ ...then, allowed: [...then.allowed, covers] }, ctx);
                return undefined;
            }
            return {
                block: true,
                reason: "The user said no to this call, and it didn't run. Don't get the same done another way: ask them what they'd like instead.",
            };
        };
        pi.on('tool_call', (event, ctx) => {
            if (NEVER_ASKS.has(event.toolName)) return undefined;
            const answer = asking.then(() => ask(event.toolName, event.input, ctx));
            asking = answer.catch(() => undefined);
            return answer;
        });

        pi.registerCommand('permissions', {
            description:
                'Whether this chat asks before it runs tools: /permissions [ask|auto|free]; default ask|auto|free; sedge ask|auto|yolo; judge <provider/model>',
            getArgumentCompletions: (prefix) =>
                [
                    'ask',
                    'auto',
                    'free',
                    'default ask',
                    'default auto',
                    'default free',
                    'sedge ask',
                    'sedge auto',
                    'sedge yolo',
                    'judge ',
                ]
                    .filter((value) => value.startsWith(prefix))
                    .map((value) => ({ value, label: value })),
            handler: async (args, ctx) => {
                const [word = '', rest = ''] = args.trim().split(/\s+/);
                // The whole of sedge, unwatched, and its judge: settings of the daemon's.
                if (word === 'sedge' || word === 'judge') {
                    if (word === 'sedge' && !SEDGE_MODES[rest])
                        return ctx.ui.notify(USAGE, 'warning');
                    const changes =
                        word === 'sedge'
                            ? { permissions: { mode: rest } }
                            : { judgeModel: rest || null };
                    try {
                        await withDaemon(({ client }) => client.UpdateConfig({ changes }));
                    } catch (error) {
                        return ctx.ui.notify(`Not changed: ${String(error)}`, 'error');
                    }
                    return ctx.ui.notify(
                        word === 'sedge'
                            ? SEDGE_MODES[rest]!
                            : rest
                              ? `${rest} judges from now on, in auto mode.`
                              : 'The cheap model sedge triages with judges from now on.',
                        'info',
                    );
                }
                if (word === 'default') {
                    const chat = MODES[rest];
                    if (!chat) return ctx.ui.notify(USAGE, 'warning');
                    try {
                        await withDaemon(({ client }) =>
                            client.UpdateConfig({ changes: { permissions: { chat } } }),
                        );
                    } catch (error) {
                        return ctx.ui.notify(`Not changed: ${String(error)}`, 'error');
                    }
                    await show(ctx);
                    return ctx.ui.notify(
                        {
                            ask: 'Chats ask before they run tools, unless one is told otherwise.',
                            auto: "Chats have sedge's judge decide, and ask you when it isn't sure, unless one is told otherwise.",
                            allow: 'Chats run tools without asking, unless one is told otherwise.',
                        }[chat],
                        'info',
                    );
                }
                let mode = MODES[word];
                if (!mode) {
                    if (word) return ctx.ui.notify(USAGE, 'warning');
                    if (!ctx.hasUI) return;
                    const options = {
                        'Ask first': 'ask',
                        'Auto: a judge decides, and asks you when unsure': 'auto',
                        'Run freely': 'allow',
                    } as const;
                    const now = (await choice()).mode;
                    const picked = await ctx.ui.select(
                        `${WORDS[now]}\nFrom now on:`,
                        Object.keys(options),
                    );
                    if (!picked) return;
                    mode = options[picked as keyof typeof options];
                }
                // Asked to ask: about everything, whatever was waved through before.
                await choose({ mode, allowed: [] }, ctx);
                ctx.ui.notify(WORDS[mode], 'info');
            },
        });
        return show;
    };
};
