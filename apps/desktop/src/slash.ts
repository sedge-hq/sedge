// The composer's slash commands: pi's built-in ones (handled by the TUI itself, so here each is
// mapped to the RPC command that does the same, or marked as missing from RPC mode), plus what
// `get_commands` lists (sedge's /sedge and /goal, prompt templates, skills), sent as prompts.
import fs from 'fs/promises';
import { Clipboard, signal } from 'nsh';
import { projectName, sh } from './projects';
import type { PiCommand, PiSession } from './pi';
import { key, words } from './prefs';
import { sedgeCommand } from './sedge-command';

export type Suggestion = {
    name: string;
    hint: string;
    source: 'built-in' | 'extension' | 'prompt' | 'skill' | 'missing';
    args?: string;
    group?: string;
};

/** Arguments a prompt template or skill declares (`argument-hint:` in its frontmatter), by file. */
const declaredArgs = signal<Record<string, string>>({});
const reading = new Set<string>();
function argsOf(path: string | undefined): string | undefined {
    if (!path) return undefined;
    if (!reading.has(path)) {
        reading.add(path);
        void sh(['sed', '-n', '1,15p', path]).then(
            (r) => {
                const hint = /^argument-hint:\s*(.+)$/m
                    .exec(r.stdout)?.[1]
                    ?.trim()
                    .replace(/^["']|["']$/g, '');
                if (hint) declaredArgs.set({ ...declaredArgs(), [path]: hint });
            },
            () => undefined,
        );
    }
    return declaredArgs()[path];
}

/** Each command's arguments, as its help writes them. */
const ARGS: Record<string, string> = {
    model: '[provider/model]',
    thinking: '[off|low|medium|high|max]',
    resume: '[chat]',
    name: '<name>',
    compact: '[instructions]',
    fork: '[message]',
    export: '[path]',
    sedge: '[status|inbox|runs|bg <task>|tell <agent> <task>|stop]',
    goal: '[rounds] <what done looks like> | stop',
};

type Builtin = {
    name: string;
    hint: string;
    run?: (pi: PiSession, arg: string, ui: SlashUi) => Promise<void>;
};

/** What a command needs from the screen: the pickers it opens. */
export type SlashUi = { pickModel: () => void; pickThinking: () => void; sessionsDir: string };

const THINKING = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

const builtins: Builtin[] = [
    {
        name: 'sedge',
        hint: "sedge's pages, status, and tasks for it and its agents (run, tell, approve, deny, stop)",
        // Handled here, not by pi: its dashboard needs a terminal; the app has pages for it.
        run: async (_pi, arg) => sedgeCommand(arg),
    },
    {
        name: 'model',
        hint: 'Select a model: /model [provider/model]',
        run: async (pi, arg, ui) => {
            if (!arg) return ui.pickModel();
            const [provider, ...rest] = arg.split('/');
            await pi.setModel(provider!, rest.join('/'));
            pi.note(`model: ${arg}`);
        },
    },
    {
        name: 'thinking',
        hint: 'Set the thinking level: /thinking [level]',
        run: async (pi, arg, ui) => {
            if (!arg) return ui.pickThinking();
            await pi.setThinking(arg);
            pi.note(`thinking: ${arg}`);
        },
    },
    { name: 'new', hint: 'Start a new session', run: (pi) => pi.newSession() },
    {
        name: 'resume',
        hint: "Resume another session (from this app's session folder)",
        run: async (pi, arg, ui) => {
            const files = ((await fs.readdir(ui.sessionsDir)) as string[])
                .filter((f) => f.endsWith('.jsonl'))
                .sort();
            if (!arg) {
                pi.note(
                    files.length
                        ? `sessions:\n${files.slice(-10).join('\n')}\n/resume <file> switches`
                        : 'no sessions yet',
                );
                return;
            }
            await pi.request('switch_session', { sessionPath: `${ui.sessionsDir}/${arg}` });
            await pi.reload();
        },
    },
    {
        name: 'name',
        hint: "Set the session's name",
        run: async (pi, arg) => {
            await pi.request('set_session_name', { name: arg });
            pi.note(`session name: ${arg}`);
        },
    },
    {
        name: 'session',
        hint: 'Session information and statistics',
        run: async (pi) => pi.note(JSON.stringify(await pi.request('get_session_stats'), null, 2)),
    },
    {
        name: 'compact',
        hint: 'Compact the context: /compact [instructions]',
        run: async (pi, arg) => {
            pi.note('compacting…');
            await pi.request('compact', arg ? { customInstructions: arg } : {});
            pi.note('compacted');
        },
    },
    {
        name: 'fork',
        hint: 'New session from an earlier user message: /fork [entryId]',
        run: async (pi, arg) => {
            if (!arg) {
                const { messages } = (await pi.request('get_fork_messages')) as {
                    messages: Array<{ entryId: string; text: string }>;
                };
                pi.note(
                    messages.map((m) => `${m.entryId}  ${m.text.slice(0, 60)}`).join('\n') ||
                        'nothing to fork from',
                );
                return;
            }
            await pi.forkAt(arg);
        },
    },
    {
        name: 'clone',
        hint: 'Duplicate the session here',
        run: async (pi) => {
            await pi.request('clone');
            await pi.reload();
            pi.note('cloned');
        },
    },
    {
        name: 'tree',
        hint: 'The session tree',
        run: async (pi) => pi.note(JSON.stringify(await pi.request('get_tree')).slice(0, 1500)),
    },
    {
        name: 'copy',
        hint: 'Copy the last answer',
        run: async (pi) => {
            const { text } = (await pi.request('get_last_assistant_text')) as {
                text: string | null;
            };
            await Clipboard.writeText(text ?? '');
            pi.note('copied');
        },
    },
    {
        name: 'export',
        hint: 'Export the session as HTML',
        run: async (pi, arg) =>
            pi.note(
                `exported: ${JSON.stringify(await pi.request('export_html', arg ? { outputPath: arg } : {}))}`,
            ),
    },
    // Built-ins only the terminal UI has; RPC mode has no command for them.
    { name: 'login', hint: 'Sign in from the terminal: run sedge, then /login' },
    { name: 'logout', hint: 'Not in the app yet' },
    { name: 'settings', hint: `Open Settings (${key('mod+,')})` },
    { name: 'scoped-models', hint: 'Not in the app yet' },
    { name: 'mcp', hint: 'Not in the app yet' },
    { name: 'reload', hint: 'Not in the app yet: start a new chat' },
    { name: 'share', hint: 'Not in the app yet' },
    { name: 'import', hint: 'Not in the app yet' },
    { name: 'trust', hint: 'Not in the app yet' },
    { name: 'hotkeys', hint: 'Not in the app yet' },
    { name: 'changelog', hint: 'Not in the app yet' },
    { name: 'bug', hint: 'Not in the app yet' },
    { name: 'llama', hint: 'Not in the app yet' },
    { name: 'quit', hint: `Quit: close the window (the app stays in ${words.tray})` },
];

/** sedge's /sedge argument completions: RPC mode doesn't expose `getArgumentCompletions`. */
const SEDGE_ARGS = [
    'agents',
    'inbox',
    'runs',
    'outbox',
    'timers',
    'memory',
    'logs',
    'status',
    'bg',
    'tell',
    'stop',
];

export function suggest(pi: PiSession, draft: string): Suggestion[] {
    if (!draft.startsWith('/')) return [];
    const [head = '', ...rest] = draft.slice(1).split(' ');
    if (rest.length > 0) {
        // Arguments: models, thinking levels, /sedge's subcommands.
        const arg = rest.join(' ');
        const pool =
            head === 'model'
                ? pi.models().map((m) => `${m.provider}/${m.id}`)
                : head === 'thinking'
                  ? THINKING
                  : head === 'sedge'
                    ? SEDGE_ARGS
                    : [];
        return pool
            .filter((v) => v.startsWith(arg))
            .slice(0, 8)
            .map((v) => ({ name: `${head} ${v}`, hint: '', source: 'built-in' as const }));
    }
    // The folder's own skills and prompt templates (its .pi) come first, under the project's name.
    const fromPi = (c: PiCommand, group: string): Suggestion => ({
        name: c.name,
        args: ARGS[c.name] ?? argsOf(c.sourceInfo?.path),
        hint: (c.description ?? '').split(':')[0]!.split(';')[0]!,
        source: c.source as Suggestion['source'],
        group,
    });
    const own = pi.commands().filter((c) => c.sourceInfo?.scope === 'project');
    const listed: Suggestion[] = [
        ...own.map((c) => fromPi(c, `In ${projectName(pi.cwd)}`)),
        ...builtins.map((b) => ({
            name: b.name,
            args: ARGS[b.name],
            hint: b.hint.replace(/: \/\w+.*$/, ''),
            source: (b.run ? 'built-in' : 'missing') as Suggestion['source'],
            group: 'Commands',
        })),
        ...pi
            .commands()
            .filter((c) => c.sourceInfo?.scope !== 'project')
            .map((c) => fromPi(c, 'Commands')),
    ];
    const q = head.toLowerCase();
    return listed
        .filter(
            (s) =>
                s.name.toLowerCase().startsWith(q) ||
                s.name
                    .toLowerCase()
                    .replace(/^skill:/, '')
                    .startsWith(q),
        )
        .slice(0, 12);
}

/** Runs what the composer holds: a built-in, an extension command, `!shell`, or a prompt. */
export async function submit(
    pi: PiSession,
    text: string,
    ui: SlashUi,
    whileBusy: 'followUp' | 'steer' = 'followUp',
) {
    if (text.startsWith('!')) return pi.bash(text.slice(1).trim());
    if (text.startsWith('/')) {
        const [name = '', ...rest] = text.slice(1).split(' ');
        const builtin = builtins.find((b) => b.name === name);
        if (builtin) {
            if (!builtin.run) return pi.note(`/${name}: ${builtin.hint}`);
            try {
                await builtin.run(pi, rest.join(' ').trim(), ui);
            } catch (error) {
                pi.note(`/${name}: ${String(error)}`);
            }
            return;
        }
        // Extension commands, templates and skills run through `prompt`.
    }
    pi.prompt(text, whileBusy);
}
