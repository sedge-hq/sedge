import type {
    BashOperations,
    ExtensionAPI,
    ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { shellInputStatus, shellInputTitle } from '@sedge-hq/core';
import { delimiter, join } from 'node:path';
import { loadPi } from './load-pi';
import { askHidden } from './secret-dialog';
import { hasTerminals, runInTerminal, type Waiting } from './terminal-run';

/** How a command's questions reach you, and your answers it. Gives what ends it. */
type Asker = (
    ctx: ExtensionContext,
    command: string,
    type: (text: string) => void,
) => { waiting: (waiting: Waiting) => void; end: () => void };

/**
 * The terminal: a dialog when the command asks something. It closes by itself when the command goes
 * on without an answer. Esc closes it and leaves the command waiting (Esc again stops that, as pi
 * does), and it opens again at the next question.
 */
const inTerminal: Asker = (ctx, command, type) => {
    let open: { prompt: string; hidden: boolean; close: AbortController } | undefined;
    const ask = async (waiting: Waiting) => {
        const close = new AbortController();
        const mine = { prompt: waiting.prompt, hidden: waiting.hidden, close };
        open = mine;
        const title = waiting.prompt || 'The command is waiting for input';
        const answer = waiting.hidden
            ? await askHidden(ctx, title, {
                  detail: `!${command}`,
                  keys: 'enter send · esc leave it waiting · hidden, and never sent to the model',
                  empty: true,
                  signal: close.signal,
              })
            : await ctx.ui.input(title, undefined, { signal: close.signal });
        if (close.signal.aborted) return;
        if (answer !== undefined) type(`${answer}\r`);
        // Left unanswered, it stays `open`, so the same question doesn't come back by itself.
        if (open === mine && answer !== undefined) open = undefined;
    };
    return {
        waiting: (waiting) => {
            if (!waiting.asking) {
                open?.close.abort();
                open = undefined;
            } else if (open?.prompt !== waiting.prompt || open.hidden !== waiting.hidden) {
                open?.close.abort();
                void ask(waiting);
            }
        },
        end: () => open?.close.abort(),
    };
};

/**
 * The desktop app: its command block has a line to type in for as long as the command runs. It is an
 * input dialog that the app answers with what to type and gets again at once; a status says whether to
 * hide it.
 */
const inApp: Asker = (ctx, command, type) => {
    const over = new AbortController();
    const run = crypto.randomUUID();
    const key = shellInputStatus(run);
    void (async () => {
        while (!over.signal.aborted) {
            const text = await ctx.ui.input(shellInputTitle(run, command), undefined, {
                signal: over.signal,
            });
            if (text === undefined) break;
            type(text);
        }
    })();
    return {
        waiting: (waiting) => ctx.ui.setStatus(key, JSON.stringify(waiting)),
        end: () => {
            over.abort();
            ctx.ui.setStatus(key, undefined);
        },
    };
};

/**
 * `!` and `!!` commands get a terminal to read from, so one that asks you something (sudo's password,
 * ssh, `npm init`) can. Only these: the agent's own commands go through its bash tool, which has none.
 */
export const registerUserShell = (pi: ExtensionAPI) => {
    const running = new Set<AbortController>();
    pi.on('user_bash', async (event, ctx) => {
        const asker =
            ctx.mode === 'tui'
                ? inTerminal
                : // Set by the desktop app. Another program driving sedge couldn't answer.
                  ctx.mode === 'rpc' && process.env.SEDGE_SHELL_INPUT
                  ? inApp
                  : undefined;
        if (!asker || !hasTerminals) return undefined;
        const { getAgentDir, getShellConfig, SettingsManager, SHELL_COMMAND_ENV_VAR } =
            await loadPi();
        const settings = SettingsManager.create(event.cwd, getAgentDir(), {
            projectTrusted: ctx.isProjectTrusted(),
        });
        const { shell, args, commandTransport } = getShellConfig(settings.getShellPath());
        // A shell that reads its command from its input has none left for you to type into.
        if (commandTransport === 'stdin') return undefined;
        // pi's own tools (fd, rg) are on the PATH of the commands it runs.
        const bin = join(getAgentDir(), 'bin');
        const path = process.env.PATH ?? '';
        const env = {
            ...process.env,
            PATH: path.split(delimiter).includes(bin)
                ? path
                : [bin, path].filter(Boolean).join(delimiter),
        };
        const operations: BashOperations = {
            exec: async (command, cwd, { onData, signal }) => {
                const quit = new AbortController();
                running.add(quit);
                let asking: ReturnType<Asker> | undefined;
                try {
                    // Git Bash on Windows takes it in an environment variable: an argument can't carry
                    // every command whole there.
                    const viaEnv = commandTransport === 'env';
                    return await runInTerminal({
                        argv: viaEnv ? [shell, ...args] : [shell, ...args, command],
                        cwd,
                        env: viaEnv ? { ...env, [SHELL_COMMAND_ENV_VAR]: command } : env,
                        signal: signal ? AbortSignal.any([signal, quit.signal]) : quit.signal,
                        onData,
                        onStart: (type) => (asking = asker(ctx, event.command, type)),
                        onWaiting: (waiting) => asking?.waiting(waiting),
                    });
                } finally {
                    running.delete(quit);
                    asking?.end();
                }
            },
        };
        return { operations };
    });
    pi.on('session_shutdown', () => {
        for (const quit of running) quit.abort();
    });
};
