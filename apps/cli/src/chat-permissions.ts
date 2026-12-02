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
const CONFIRMS =
    'create_agent remove_agent set_model set_value sign_in sign_out connect update_signal ' +
    'disconnect install uninstall create_signal';
const NEVER_ASKS = new Set(`${LOOKS} ${CONFIRMS}`.split(' '));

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

const MODES: Record<string, ChatPolicy> = { ask: 'ask', free: 'allow' };
const WORDS: Record<ChatPolicy, string> = {
    ask: 'This chat asks you before it runs a command, changes a file or uses another tool.',
    allow: 'This chat runs tools without asking.',
};
const USAGE = 'Usage: /permissions [ask|free], or /permissions default ask|free for every chat';

/**
 * "Ask first" for the chat you're in: `/permissions` in the TUI, the composer's chip in the desktop
 * app. Runs nobody is watching have rules of their own in the daemon (host.ts).
 */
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
        const show = async (ctx: ExtensionContext) =>
            ctx.ui.setStatus(STATUS, (await choice()).mode === 'ask' ? 'asks first' : undefined);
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
            if (now.mode !== 'ask' || now.allowed.includes(covers)) return undefined;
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
                'Whether this chat asks before it runs tools: /permissions [ask|free]; /permissions default ask|free for every chat',
            getArgumentCompletions: (prefix) =>
                ['ask', 'free', 'default ask', 'default free']
                    .filter((value) => value.startsWith(prefix))
                    .map((value) => ({ value, label: value })),
            handler: async (args, ctx) => {
                const [word = '', rest = ''] = args.trim().split(/\s+/);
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
                        chat === 'ask'
                            ? 'Chats ask before they run tools, unless one is told otherwise.'
                            : 'Chats run tools without asking, unless one is told otherwise.',
                        'info',
                    );
                }
                let mode = MODES[word];
                if (!mode) {
                    if (word) return ctx.ui.notify(USAGE, 'warning');
                    if (!ctx.hasUI) return;
                    const options = { 'Ask first': 'ask', 'Run freely': 'allow' } as const;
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
    };
};
