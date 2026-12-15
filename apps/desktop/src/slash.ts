// The composer's slash commands: pi's built-in ones (handled by the TUI itself, so here each is
// mapped to the RPC command that does the same, or marked as missing from RPC mode), plus what
// `get_commands` lists (sedge's /sedge and /goal, prompt templates, skills), sent as prompts.
import fs from 'fs/promises';
import { Clipboard, signal } from 'nsh';
import { Window } from 'nsh/desktop';
import { treeRows, type TreeNode } from './chat-tree';
import { config } from './config';
import { fuzzyFilter } from './fuzzy';
import { modelRows } from './model-order';
import { chooseModels, chooseOption } from './modelpicker';
import type { PiCommand, PiSession } from './pi';
import { key, words } from './prefs';
import { chooseFile, openIn, project, projectName, sh } from './projects';
import { openExternal } from './run';
import { settingsSection } from './screens/settings';
import { openEndpoint } from './screens/endpoints';
import { openFinder } from './screens/local-models';
import { sedgeCommand } from './sedge-command';
import { searchFor } from './screens/extensions';
import { connectorsTab, findConnector } from './screens/connectors';
import { shellCommand } from './command-output';
import { screen } from './shell';
import { appVersion } from './updates';

export type Suggestion = {
    name: string;
    hint: string;
    /** Where a command comes from; an argument has none. */
    source?: 'built-in' | 'extension' | 'prompt' | 'skill' | 'missing';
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
    name: '<name>',
    compact: '[instructions]',
    export: '[path]',
    permissions: '[ask|auto|free]',
    connectors: '[service or task]',
    mcp: '[login|logout|reconnect] [server]',
    import: '[file]',
    bug: '[what happened]',
    sedge: '[status|inbox|runs|run <task>|tell <agent> <task>|stop]',
    goal: '[rounds] <what done looks like> | stop',
};

type Builtin = {
    name: string;
    hint: string;
    run?: (pi: PiSession, arg: string, ui: SlashUi) => void | Promise<void>;
};

/** What a command needs from the screen: the pickers it opens. */
export type SlashUi = {
    pickModel: () => void;
    pickThinking: () => void;
    /** Ask first or run freely, for this chat. */
    pickPermissions: () => void;
    /** Your earlier messages, to go back to before one. */
    rewind: () => void;
    /** The chats, to find one by name. */
    findChat: () => void;
    setDraft: (text: string) => void;
};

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
    { name: 'new', hint: 'Start a new session', run: () => openIn(project()) },
    {
        name: 'permissions',
        hint: 'Set approvals for this chat, new chats or background agents',
        run: async (pi, arg, ui) => {
            if (!arg) return ui.pickPermissions();
            await pi.command(`/permissions ${arg}`);
        },
    },
    {
        name: 'resume',
        hint: 'Open another chat',
        run: async (_pi, _arg, ui) => ui.findChat(),
    },
    {
        name: 'name',
        hint: "Set the session's name",
        run: async (pi, arg) => {
            if (!arg)
                return pi.note(
                    pi.sessionName() ? `session name: ${pi.sessionName()}` : 'Usage: /name <name>',
                );
            await pi.request('set_session_name', { name: arg });
            pi.note(`session name: ${arg}`);
        },
    },
    {
        name: 'session',
        hint: 'Session information and statistics',
        run: async (pi) => {
            const s = (await pi.request('get_session_stats')) as {
                sessionFile?: string;
                userMessages: number;
                assistantMessages: number;
                toolCalls: number;
                tokens: { input: number; output: number; cacheRead: number; total: number };
                cost: number;
                contextUsage?: { percent?: number | null; contextWindow?: number };
            };
            const n = (x: number) => x.toLocaleString('en-US');
            const used = s.contextUsage?.percent;
            pi.note(
                [
                    ['Messages', `${s.userMessages} yours, ${s.assistantMessages} answers`],
                    ['Tool calls', n(s.toolCalls)],
                    [
                        'Tokens',
                        `${n(s.tokens.total)} (${n(s.tokens.input)} in, ${n(s.tokens.output)} out, ${n(s.tokens.cacheRead)} from cache)`,
                    ],
                    ['Cost', `$${s.cost.toFixed(3)} at the model's prices`],
                    ...(typeof used === 'number' ? [['Context', `${Math.round(used)}% used`]] : []),
                    ...(s.sessionFile ? [['File', s.sessionFile]] : []),
                ]
                    .map(([label, value]) => `${label!.padEnd(12)}${value}`)
                    .join('\n'),
            );
        },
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
        hint: 'New chat from one of your earlier messages',
        run: async (pi, arg, ui) => {
            if (!arg) return ui.rewind();
            ui.setDraft(await pi.forkAt(arg));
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
        hint: 'Go to another point of this chat, on any branch',
        run: async (pi, _arg, ui) => {
            const { tree, leafId } = (await pi.request('get_tree')) as {
                tree: TreeNode[];
                leafId: string | null;
            };
            const rows = treeRows(tree, leafId);
            if (!rows.length) return pi.note('Nothing in this chat yet.');
            const last = rows.findLast((r) => r.current);
            chooseOption(
                'Go to… (yours come back to edit; nothing is lost)',
                rows.map((r) => ({
                    value: r.id,
                    label: `${'    '.repeat(r.depth)}${r.from === 'you' ? 'You' : 'sedge'}: ${r.text}`,
                    dim: !r.current,
                })),
                last?.id ?? null,
                (id) =>
                    void (async () => {
                        const row = rows.find((r) => r.id === id);
                        await pi.command(`/tree ${id}`);
                        await pi.reload();
                        if (row?.from === 'you') {
                            const found = userText(tree, id);
                            ui.setDraft(found ?? row.text);
                        }
                    })().catch((e) => pi.fail('go there', e)),
            );
        },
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
        hint: 'Save the chat as a web page, or as .jsonl to import elsewhere',
        run: async (pi, arg) => {
            if (arg.endsWith('.jsonl')) return pi.command(`/export ${arg}`);
            const { path } = (await pi.request('export_html', arg ? { outputPath: arg } : {})) as {
                path: string;
            };
            pi.note(`Saved to ${path}`);
        },
    },
    {
        name: 'import',
        hint: 'Open a chat saved as .jsonl',
        run: async (pi, arg) => {
            const from = arg || (await chooseFile(config.home, 'Open a chat (.jsonl)'));
            if (!from)
                return arg || config.os === 'macos'
                    ? undefined
                    : pi.note('Usage: /import <file.jsonl>');
            await pi.command(`/import ${from}`);
            await pi.reload();
        },
    },
    {
        name: 'share',
        hint: 'Put the chat on a secret GitHub gist (with the gh command)',
        run: async (pi) => {
            const ready = await sh(['gh', 'auth', 'status']).catch(() => null);
            if (!ready)
                return pi.note(
                    'Sharing uses the GitHub CLI: install it from https://cli.github.com',
                );
            if (ready.code !== 0)
                return pi.note('The GitHub CLI is signed out: run `gh auth login` in a terminal.');
            chooseOption(
                'Share this chat?',
                [
                    {
                        value: 'yes',
                        label: 'Share',
                        detail: 'Uploads all of it, tool output included, to a secret gist on your GitHub. Anyone with the link can read it.',
                    },
                    { value: 'no', label: 'Cancel', detail: 'Nothing leaves this computer.' },
                ],
                'no',
                (answer) =>
                    answer === 'yes' && void share(pi).catch((e) => pi.fail('share the chat', e)),
            );
        },
    },
    {
        name: 'reload',
        hint: 'Read your extensions, skills, MCP servers and settings again',
        run: async (pi) => {
            await pi.restart();
            pi.note('Reloaded extensions, skills, prompts, MCP servers and settings.');
        },
    },
    {
        name: 'trust',
        hint: "Whether to use this folder's own skills, extensions and settings",
        run: (pi) => pi.command('/trust'),
    },
    {
        name: 'mcp',
        hint: 'MCP servers: the list, or sign in, sign out and reconnect',
        run: async (pi, arg) => {
            if (!arg) return (connectorsTab.set('MCP servers'), screen.set('connectors'));
            await pi.command(`/mcp ${arg}`);
        },
    },
    {
        name: 'scoped-models',
        hint: 'Pick the models listed first',
        run: async (pi) =>
            chooseModels(
                pi.models().map((m) => ({
                    id: `${m.provider}/${m.id}`,
                    name: m.name,
                    provider: m.provider,
                })),
                pi.firstModels,
                (ids) =>
                    void pi
                        .command(`/scoped-models ${ids.join(' ')}`.trim())
                        .catch((e) => pi.fail('save those models', e)),
            ),
    },
    { name: 'settings', hint: 'Open Settings', run: () => screen.set('settings') },
    { name: 'login', hint: 'Sign in to an AI model provider', run: () => openAccounts() },
    {
        name: 'connectors',
        hint: 'Find a channel or signal by name or task',
        run: (_pi, arg) => findConnector(arg.trim()),
    },
    {
        name: 'extensions',
        hint: 'Browse chat extensions or find one by name',
        run: (_pi, arg) => openChatExtensions(arg.trim()),
    },
    {
        name: 'local-models',
        hint: 'Models that run on this computer: find, download, delete',
        run: (_pi, arg) => {
            screen.set('models');
            openFinder(arg.trim());
        },
    },
    {
        name: 'endpoints',
        hint: "Servers of your own that speak OpenAI's API: add, remove",
        run: () => {
            screen.set('models');
            openEndpoint();
        },
    },
    { name: 'logout', hint: 'Sign out of an AI model provider', run: () => openAccounts() },
    { name: 'hotkeys', hint: 'The keyboard shortcuts', run: (pi) => pi.note(hotkeys()) },
    {
        name: 'changelog',
        hint: "What's new in sedge, in your browser",
        run: async () => {
            await openExternal(`${GITHUB}/releases`);
        },
    },
    {
        name: 'bug',
        hint: 'Report a bug in sedge, in your browser',
        // One parameter: Windows' `start` cuts an address at `&`.
        run: async (_pi, arg) => {
            const body = `${arg || 'What happened, and what you expected:'}\n\n---\nsedge desktop ${appVersion() ?? '(development)'} on ${config.os}`;
            await openExternal(`${GITHUB}/issues/new?body=${encodeURIComponent(body)}`);
        },
    },
    {
        name: 'quit',
        hint: `Close the window (the app stays in ${words.tray})`,
        run: () => Window.get('main')?.close(),
    },
    // pi draws a terminal screen of its own for it, with nothing an app can show instead.
    { name: 'llama', hint: 'Manage llama.cpp models: run `sedge` in a terminal, then /llama' },
];

const GITHUB = 'https://github.com/sedge-hq/sedge';

const openAccounts = () => {
    settingsSection.set('Accounts');
    screen.set('settings');
};

/** The text of your message `id`, as you wrote it. */
function userText(tree: TreeNode[], id: string): string | null {
    const all = [...tree];
    for (let node = all.pop(); node; node = all.pop()) {
        if (node.entry.id === id) {
            const content = node.entry.message?.content;
            if (typeof content === 'string') return content;
            return Array.isArray(content)
                ? content.map((c: { text?: string }) => c.text ?? '').join('')
                : null;
        }
        all.push(...node.children);
    }
    return null;
}

/** As pi's /share does it without a Radius account: a page in a secret gist, with a viewer's link. */
async function share(pi: PiSession) {
    const { path } = (await pi.request('export_html', {
        outputPath: config.join(config.appData, 'session.html'),
    })) as { path: string };
    try {
        const made = await sh(['gh', 'gist', 'create', '--public=false', path], undefined, 60_000);
        const url = made.stdout.trim();
        if (made.code !== 0 || !url) throw new Error(made.stderr.trim() || 'gh made no gist');
        const link = `https://pi.dev/session/#${url.split('/').pop()}`;
        await Clipboard.writeText(link);
        pi.note(`Shared, and the link is copied: ${link}\nThe gist, to delete it: ${url}`);
    } finally {
        await fs.unlink(path).catch(() => undefined);
    }
}

const hotkeys = () =>
    [
        [words.enter, 'Send (while sedge works: queue or steer, as Settings says)'],
        [key('mod+enter'), 'While sedge works, the other of queue and steer'],
        [key('escape'), 'Stop; twice on an empty box, go back to an earlier message'],
        ['/', 'Commands'],
        ['@', 'Mention a file'],
        ['!', 'Run a shell command; sedge sees it with your next message'],
        ['!!', 'Run one sedge doesn’t see'],
        [key('mod+n'), 'New chat'],
        [key('mod+shift+n'), 'New chat in this project'],
        [key('mod+k'), 'Find a chat'],
        [key('mod+['), 'Previous conversation'],
        [key('mod+]'), 'Next conversation'],
        [key('mod+\\'), 'Show or hide the sidebar'],
        [key('mod+,'), 'Settings'],
        [key('mod+t'), 'New chat in a tab'],
        [key('mod+w'), 'Close the tab'],
        [key('mod+shift+t'), 'Open the last closed tab'],
        [`${key('mod+1')} to ${key('mod+9')}`, 'Go to a tab by its place'],
        [key('mod+shift+w'), 'Close the window'],
    ]
        .map(([k, what]) => `${k!.padEnd(16)}${what}`)
        .join('\n');

/** sedge's /sedge argument completions: RPC mode doesn't expose `getArgumentCompletions`. */
const SEDGE_ARGS = [
    'agents',
    'inbox',
    'runs',
    'outbox',
    'timers',
    'memory',
    'logs',
    'setup',
    'starters',
    'status',
    'run',
    'tell',
    'approve',
    'deny',
    'stop',
    'help',
];

/** What can follow a command, where it's one of a few words. */
const CHOICES: Record<string, string[]> = {
    thinking: THINKING,
    permissions: [
        'ask',
        'auto',
        'free',
        'default ask',
        'default auto',
        'default free',
        'sedge ask',
        'sedge auto',
        'sedge yolo',
        'judge',
    ],
    mcp: ['login', 'logout', 'reconnect'],
    sedge: SEDGE_ARGS,
};

export function openChatExtensions(query = 'setup') {
    connectorsTab.set('Extensions');
    screen.set('connectors');
    searchFor(query);
}

export function suggest(pi: PiSession, draft: string): Suggestion[] {
    if (!draft.startsWith('/')) return [];
    const [head = '', ...rest] = draft.slice(1).split(' ');
    if (rest.length > 0) {
        const arg = rest.join(' ');
        if (head === 'model')
            return modelRows(
                pi.models().map((m) => ({
                    id: `${m.provider}/${m.id}`,
                    name: m.name,
                    provider: m.provider,
                })),
                { query: arg },
            ).flatMap((r) =>
                r.kind === 'model'
                    ? [
                          {
                              name: `model ${r.option.id}`,
                              hint: r.option.name,
                              group: r.option.provider,
                          },
                      ]
                    : [],
            );
        return fuzzyFilter(CHOICES[head] ?? [], arg, (v) => [v]).map((v) => ({
            name: `${head} ${v}`,
            hint: '',
        }));
    }
    // The folder's own skills and prompt templates (its .pi) come first, under the project's name.
    const fromPi = (c: PiCommand, group: string): Suggestion => ({
        name: c.name,
        args: ARGS[c.name] ?? argsOf(c.sourceInfo?.path),
        hint: (c.description ?? '').split(':')[0]!.split(';')[0]!,
        source: c.source as Suggestion['source'],
        group,
    });
    // The app's own answer to a name wins over an extension's (/mcp, and the helpers of /tree…).
    const others = pi.commands().filter((c) => !builtins.some((b) => b.name === c.name));
    const own = others.filter((c) => c.sourceInfo?.scope === 'project');
    const listed: Suggestion[] = [
        ...own.map((c) => fromPi(c, `In ${projectName(pi.cwd)}`)),
        ...builtins.map((b) => ({
            name: b.name,
            args: ARGS[b.name],
            hint: b.hint.replace(/: \/\w+.*$/, ''),
            source: (b.run ? 'built-in' : 'missing') as Suggestion['source'],
            group: 'Commands',
        })),
        ...others
            .filter((c) => c.sourceInfo?.scope !== 'project')
            .map((c) => fromPi(c, 'Commands')),
    ];
    if (!head) return listed;
    // Best match first, so the groups can come apart: no titles then.
    return fuzzyFilter(listed, head, (c) => [c.name, c.name.replace(/^skill:/, '')]).map((c) => ({
        ...c,
        group: undefined,
    }));
}

/** Runs what the composer holds: a built-in, an extension command, `!shell`, or a prompt. */
export async function submit(
    pi: PiSession,
    text: string,
    ui: SlashUi,
    whileBusy: 'followUp' | 'steer' = 'followUp',
) {
    const shell = shellCommand(text);
    if (shell) return shell.command ? pi.bash(shell.command, shell.unseen) : undefined;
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
