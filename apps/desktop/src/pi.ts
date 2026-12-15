// A real pi session, as the TUI runs it: sedge's CLI (pi's main() with the Sedge extension) in
// pi's RPC mode, JSONL over the child's stdin/stdout. NSH's `process.spawn` does the piping.
//
// pi RPC commands used: prompt (with streamingBehavior followUp / steer while a run goes), abort,
// clear_queue, get_state, get_commands, get_available_models, set_model, set_thinking_level,
// new_session, get_messages (rebuilds the transcript), get_fork_messages (user entry ids), fork,
// clone, bash, and the extension UI responses. Events: message_*, tool_execution_*, queue_update,
// agent_start / agent_settled, bash_execution_update, extension_ui_request.
import {
    commandsForExtension,
    isSetupCommand,
    readExtensionTools,
    type ExtensionTool,
} from '../../../packages/core/src/extension-setup';
import { madeBy, type Made } from './made';
import { signal } from 'nsh';
import {
    readShellInputStatus,
    readShellInputTitle,
    type ShellWaiting,
} from '../../../packages/core/src/shell-input';
import { readSecretInputTitle } from '../../../packages/core/src/secret-input';
import { type McpProblem, readAnswer, readProblems } from './mcp-words';
import { splitSent } from './attachments';
import { Child } from './run';
import { modelError } from './model-error';
import type { Stage } from './turn';

export type Item =
    /** `entryId`: the session entry pi forks from (get_fork_messages), once known. */
    /** `images` and `files`: what went with it (files are the `<file name>` blocks, split out of the text). */
    | {
          kind: 'user';
          id: string;
          text: string;
          at: number;
          entryId?: string;
          midTurn?: boolean;
          images?: Image[];
          files?: string[];
      }
    | {
          kind: 'assistant';
          id: string;
          text: string;
          thinking: string;
          done: boolean;
          at: number;
          stop?: string;
          /** The provider turned the request down: what it said (a usage limit, a bad key). */
          error?: string;
          thinkStart?: number;
          thinkMs?: number;
      }
    | {
          kind: 'tool';
          id: string;
          name: string;
          args: string;
          output: string;
          state: 'running' | 'ok' | 'error';
          at: number;
          /** A `!` command's: how it ended, and whether the model doesn't see it (`!!`). */
          exitCode?: number;
          stopped?: boolean;
          unseen?: boolean;
          /** While it runs: it reads what you type, and whether it asks for something. */
          input?: ShellWaiting & { run: string };
      }
    | { kind: 'notice'; id: string; text: string; at: number; level?: string }
    /** `/sedge help`: the commands as a table (packages/core sedge-help.ts). */
    | { kind: 'help'; id: string; lead?: string; at: number }
    | {
          kind: 'dialog';
          id: string;
          method: string;
          title: string;
          /** The question's detail, under its title. */
          detail?: string;
          options: string[];
          answered?: string;
          /** The tool call that asked (a confirm-then-run tool): its live status shows here. */
          toolId?: string;
          /** `secret`: saving it empty is an answer. */
          optional?: boolean;
          /** `text`: the field's placeholder, and what it starts with (an `editor`'s prefill). */
          placeholder?: string;
          prefill?: string;
          at: number;
      };

/** `sourceInfo.scope` "project": it comes from the folder's .pi (skills, prompts, extensions). */
export type Image = { type: 'image'; data: string; mimeType: string };

/** A user message as the transcript shows it: typed text, attached files' names, images. */
function userItem(
    content: string | Block[] | undefined,
    at: number,
    extra: Record<string, unknown> = {},
): Item {
    const { text, files } = splitSent(textOf(content));
    const images = Array.isArray(content)
        ? (content.filter((c) => c.type === 'image') as unknown as Image[])
        : [];
    return {
        kind: 'user',
        id: nextId(),
        text,
        at,
        ...(files.length ? { files } : {}),
        ...(images.length ? { images } : {}),
        ...extra,
    } as Item;
}

export type PiCommand = {
    name: string;
    description?: string;
    source: string;
    sourceInfo?: {
        path?: string;
        scope?: 'user' | 'project' | 'temporary';
        source?: string;
        origin?: string;
    };
};
export type PiModel = {
    id: string;
    provider: string;
    name: string;
    reasoning?: boolean;
    contextWindow?: number;
    input?: string[];
};
export type PiConfig = { command: string; args: string[]; cwd: string };

type Block = {
    type: string;
    text?: string;
    thinking?: string;
    id?: string;
    name?: string;
    arguments?: unknown;
};
type Message = {
    role: string;
    content?: string | Block[];
    timestamp?: number;
    toolCallId?: string;
    toolName?: string;
    isError?: boolean;
    stopReason?: string;
    /** Why a reply ended in an error: the provider's response, as pi kept it. */
    errorMessage?: string;
    /** A `!` command's (role `bashExecution`). */
    command?: string;
    output?: string;
    exitCode?: number;
    cancelled?: boolean;
    excludeFromContext?: boolean;
};
type PiRecord = {
    type: string;
    id?: string;
    command?: string;
    success?: boolean;
    error?: string;
    data?: { model?: PiModel } & Record<string, unknown>;
    message?: Message | string;
    assistantMessageEvent?: { type: string; delta?: string; toolName?: string };
    attempt?: number;
    maxAttempts?: number;
    toolCallId?: string;
    toolName?: string;
    args?: unknown;
    partialResult?: { content?: Block[] };
    result?: { content?: Block[] };
    isError?: boolean;
    method?: string;
    /** A `notify`'s kind: info, warning or error. */
    notifyType?: string;
    title?: string;
    options?: string[];
    /** An `input`'s placeholder; an `editor`'s starting text. */
    placeholder?: string;
    prefill?: string;
    statusKey?: string;
    statusText?: string;
    delta?: string;
    steering?: string[];
    followUp?: string[];
};

const textOf = (content?: string | Block[]) =>
    typeof content === 'string'
        ? content
        : (content ?? [])
              .filter((c) => c.type === 'text')
              .map((c) => c.text ?? '')
              .join('');

let seq = 0;
const nextId = () => `i${++seq}`;

let sessions = 0;

/** Bumped when a chat added or removed an MCP server: Connectors › MCP reads its list again. */
export const mcpServersChanged = signal(0);

export class PiSession {
    /** An MCP server was added or removed this turn: reload once it ends. */
    private mcpChanged = false;
    readonly id = ++sessions;
    /** The project it's in: the folder it runs in; null for sedge's workspace (projects.ts). */
    readonly folder = signal<string | null>(null);
    readonly items = signal<Item[]>([]);
    /** The app open beside this chat (one it made, or one you opened from its card). */
    readonly beside = signal<Made | null>(null);
    /**
     * An app this chat just saved, to look at once its page is up (BesideApp): what's wrong with
     * its layout goes back to the chat to fix. `rounds` counts the looks in a row that found
     * something, so it doesn't go on forever.
     */
    readonly checking = signal<{ name: string; rounds: number } | null>(null);
    readonly busy = signal(false);
    readonly startedAt = signal(0);
    readonly stage = signal<Stage | undefined>(undefined);
    /** What's queued while a run goes (queue_update): steering first, then follow-ups. */
    readonly queue = signal<{ steering: string[]; followUp: string[] }>({
        steering: [],
        followUp: [],
    });
    readonly model = signal('…');
    readonly thinking = signal('off');
    /** Whether this chat asks before it runs tools (`/permissions`, apps/cli chat-permissions.ts). */
    readonly asksFirst = signal(false);
    /** How this chat decides on a tool: asks you, has the judge decide (`auto`), or runs it (`free`). */
    readonly chatMode = signal<'free' | 'ask' | 'auto' | 'loading'>('loading');
    private permissionOverride = false;

    setChatDefault(mode: string) {
        if (this.permissionOverride) return;
        this.asksFirst.set(mode !== 'allow');
        this.chatMode.set(mode === 'allow' ? 'free' : mode === 'auto' ? 'auto' : 'ask');
    }
    /** The models picked with `/scoped-models`, as `provider/model`: listed first. */
    readonly firstModels = signal<string[]>([]);
    /** The MCP servers this chat couldn't connect to (mcp-problems.tsx). */
    readonly mcpProblems = signal<McpProblem[]>([]);
    /** pi's question that stays open while you sign in to one, in the browser. */
    private mcpSignIn: string | null = null;
    /** When the one being connected was started. */
    private mcpSince = 0;
    /** `new`: not started yet. `asleep`: ended on purpose while it's in the background (sleep). */
    readonly state = signal<'new' | 'starting' | 'ready' | 'exited' | 'asleep'>('new');
    /** A saved chat is opening: nothing shows yet, and it isn't a new one. */
    readonly opening = signal(false);
    readonly commands = signal<PiCommand[]>([]);
    readonly loadingExtensions = signal(false);
    readonly extensionTools = signal<ExtensionTool[]>([]);
    readonly setupStep = signal<{
        source: string;
        command: string;
        start: number;
        end?: number;
        stage: 'running' | 'returned' | 'cancelled' | 'error';
    } | null>(null);
    readonly models = signal<PiModel[]>([]);
    readonly stderr = signal('');
    /** The session file pi writes (get_state), and its name. */
    readonly sessionFile = signal<string | null>(null);
    readonly sessionName = signal<string | null>(null);
    /** Bumped when a run settles or the session changes, for lists of sessions to reload. */
    readonly sessionsChanged = signal(0);
    private child: Child | null = null;
    private current: string | null = null;
    /** The user message this app just sent and already shows (so its message_start isn't doubled). */
    private shownUser: string | null = null;
    private requests = 0;
    private waiting = new Map<
        string,
        { resolve: (data: unknown) => void; reject: (e: Error) => void }
    >();

    constructor(
        private config: PiConfig,
        private readonly env: Record<string, string>,
    ) {}

    /** Done once the process answers and its transcript shows. */
    private loaded: Promise<void> = Promise.resolve();
    private stopping = false;
    private restarts = 0;
    private idleCheck: ReturnType<typeof setInterval> | undefined;

    /**
     * Busy follows pi's run: set by agent_start, cleared by agent_settled. As a safety net, while
     * busy, ask pi every few seconds (get_state) and clear it when pi says nothing streams.
     */
    private setBusy(on: boolean) {
        if (on && !this.busy()) this.startedAt.set(Date.now());
        if (!on) this.stage.set(undefined);
        this.busy.set(on);
        clearInterval(this.idleCheck);
        if (!on) return;
        this.idleCheck = setInterval(() => {
            void this.request('get_state')
                .then((data) => {
                    const state = data as {
                        isStreaming?: boolean;
                        isCompacting?: boolean;
                        pendingMessageCount?: number;
                    };
                    if (
                        !state.isStreaming &&
                        !state.isCompacting &&
                        !state.pendingMessageCount &&
                        this.stage()?.kind !== 'retry' &&
                        this.setupStep()?.stage !== 'running' &&
                        !this.items().some(
                            (item) => item.kind === 'dialog' && item.answered === undefined,
                        ) &&
                        this.busy()
                    ) {
                        console.warn('chat: pi is idle but the app thought it was busy; cleared');
                        this.setBusy(false);
                        this.current = null;
                        this.shownUser = null;
                    }
                })
                .catch(() => undefined);
        }, 3000);
    }

    /** The model's friendly name ("Claude Haiku 5.5"), or its id. */
    modelName() {
        const id = this.model();
        if (/(^|\/)unknown$/.test(id)) return 'No model yet';
        return (
            this.models().find((m) => `${m.provider}/${m.id}` === id)?.name ??
            id.split('/').pop() ??
            id
        );
    }

    /** Starts the session process; with `resume`, on that session file (after it went away). */
    start(resume?: string) {
        // Started through the native module: in any folder, with the build's environment (a dev
        // build's throwaway sedge home and agent folder; nothing extra in a release).
        const args = [...this.config.args, ...(resume ? ['--session', resume] : [])];
        const child = Child.spawn(this.config.command, args, {
            cwd: this.config.cwd,
            env: this.env,
        });
        this.child = child;
        this.setupStep.set(null);
        this.extensionTools.set([]);
        // Don't display a grant before this session has reported its real mode.
        this.chatMode.set('loading');
        this.asksFirst.set(false);
        this.stopping = false;
        this.state.set('starting');
        // What it showed before it slept stays on screen until it's read again.
        this.opening.set(!!resume && this.items().length === 0);
        child.on('stdout', (line) => {
            if (this.child === child) this.onLine(line);
        });
        child.on('stderr', (line) => this.stderr.set((this.stderr() + line + '\n').slice(-4000)));
        child.on('exit', (result) => {
            if (this.child !== child) return;
            for (const request of this.waiting.values())
                request.reject(new Error('The chat closed.'));
            this.waiting.clear();
            this.setBusy(false);
            // The details go to the log, never into the conversation.
            console.warn(
                `chat session process ended: ${JSON.stringify(result)}; stderr tail: ${this.stderr().slice(-400)}`,
            );
            if (this.stopping) return;
            // It went away on its own: start it again on the same session, quietly.
            const file = this.sessionFile();
            if (this.restarts++ < 3) {
                this.state.set('starting');
                setTimeout(() => this.start(file ?? undefined), 500 * this.restarts);
            } else {
                this.state.set('exited');
                this.note("The chat stopped and couldn't start again. Start a new chat to go on.");
            }
        });
        this.loaded = this.refreshMeta()
            .then(async () => {
                if (resume) await this.reload();
                // A session that stayed up a minute counts as healthy again.
                setTimeout(() => this.child === child && (this.restarts = 0), 60_000);
            })
            .catch((e) => console.warn(`chat session: ${String(e)}`))
            .finally(() => this.child === child && this.opening.set(false));
    }

    stop() {
        this.stopping = true;
        this.child?.end();
    }

    /**
     * Ends the process of a chat nobody is looking at, keeping what it shows: each takes memory.
     * `start` with its file brings it back.
     */
    sleep() {
        if (this.busy() || this.state() !== 'ready') return;
        const old = this.child;
        this.child = null;
        this.state.set('asleep');
        old?.end();
    }

    /** The folder the session runs in. */
    get cwd() {
        return this.config.cwd;
    }

    /**
     * Starts the session process again in another folder, with its sessions in `sessionDir`: on
     * `session` if given, else a new session. pi fixes a session's folder at start, so this is how
     * a chat moves between projects.
     */
    async relaunch(cwd: string, sessionDir: string, session?: string) {
        // Keep a choice the user made for this draft. An untouched draft follows the default.
        const said = this.items().some((i) => i.kind === 'user');
        const permission = !session && this.permissionOverride && !said ? this.chatMode() : null;
        const args = [...this.config.args];
        const at = args.indexOf('--session-dir');
        if (at >= 0) args[at + 1] = sessionDir;
        else args.push('--session-dir', sessionDir);
        this.config = { ...this.config, cwd, args };
        const old = this.child;
        this.child = null;
        for (const w of this.waiting.values())
            w.reject(new Error('the chat moved to another folder'));
        this.waiting.clear();
        old?.end();
        this.setBusy(false);
        this.current = null;
        this.shownUser = null;
        this.items.set([]);
        this.commands.set([]);
        this.extensionTools.set([]);
        this.mcpProblems.set([]);
        this.queue.set({ steering: [], followUp: [] });
        this.sessionFile.set(null);
        this.state.set('starting');
        this.restarts = 0;
        this.start(session);
        if (session) return;
        await new Promise<void>((resolve) => {
            const check = setInterval(
                () => this.state() !== 'starting' && (clearInterval(check), resolve()),
                100,
            );
        });
        if (permission && permission !== 'loading')
            await this.command(`/permissions ${permission}`);
    }

    /**
     * Starts the process again in the same chat, so it reads your extensions, skills, MCP servers
     * and settings afresh (pi's `/reload`).
     */
    async restart() {
        if (this.busy()) throw new Error('wait for the current answer to finish');
        const dir = this.config.args[this.config.args.indexOf('--session-dir') + 1]!;
        const started = this.items().some((i) => i.kind === 'user');
        await this.relaunch(this.config.cwd, dir, (started && this.sessionFile()) || undefined);
        await this.loaded;
    }

    /** Installing an extension shouldn't change the chat's model or reasoning,
     * including a choice made before its first message. */
    async loadExtensions() {
        if (this.loadingExtensions()) return;
        this.loadingExtensions.set(true);
        try {
            await this.keepChoices(() => this.restart());
        } finally {
            this.loadingExtensions.set(false);
        }
    }

    /**
     * After signing in to a provider: a chat started without one has no model and knows of none. An
     * idle one starts again, on the same chat; a busy one only reads the models.
     */
    async signedIn() {
        try {
            if (this.busy() || !this.child) await this.refreshMeta();
            else await this.restart();
        } catch (error) {
            console.warn(`the chat didn't take the new sign-in: ${String(error)}`);
        }
    }

    /** Runs a command of sedge's or an extension's without showing it as a message of yours. */
    async command(text: string) {
        await this.request('prompt', { message: text });
    }

    /** Only call the package's registered command. Running an unknown slash
     * command through pi can otherwise send it as a normal model message. */
    async runSetupStep(source: string, command: string) {
        const named = commandsForExtension(this.commands(), source);
        const root = command.split(' ')[0];
        if (
            !isSetupCommand(command) ||
            !named.some((c) => '/' + c.name === root) ||
            this.state() !== 'ready' ||
            !this.child
        )
            throw new Error('Reload this chat to use the extension.');
        if (
            this.busy() ||
            this.items().some((i) => i.kind === 'dialog' && i.answered === undefined)
        )
            throw new Error('Finish the current request first.');
        const step = { source, command, start: this.items().length, stage: 'running' as const };
        this.setupStep.set(step);
        this.setBusy(true);
        try {
            await this.command(command);
            const replies = this.items().slice(step.start);
            const cancelled = replies.some(
                (item) =>
                    item.kind === 'dialog' &&
                    (item.answered === 'cancelled' ||
                        (item.method === 'confirm' && item.answered === 'No')),
            );
            const failed = replies.some(
                (item) =>
                    item.kind === 'notice' && (item.level === 'error' || item.level === 'warning'),
            );
            if (this.setupStep() === step)
                this.setupStep.set({
                    ...step,
                    end: this.items().length,
                    stage: cancelled ? 'cancelled' : failed ? 'error' : 'returned',
                });
        } catch (error) {
            if (this.setupStep() === step)
                this.setupStep.set({ ...step, end: this.items().length, stage: 'error' });
            throw error;
        } finally {
            if (this.setupStep()?.command === command && !this.current) this.setBusy(false);
        }
    }

    /**
     * Connects an MCP server again in this chat (`/mcp reconnect`), or signs in to it (`/mcp login`:
     * pi opens the browser). One at a time: pi's answers don't all say which server they're about.
     */
    connectMcp(name: string, signIn = false) {
        if (this.mcpBusy()) return;
        this.mcpSince = Date.now();
        this.updateMcp(name, { state: signIn ? 'signing-in' : 'connecting' });
        this.command(`/mcp ${signIn ? 'login' : 'reconnect'} ${name}`).catch((e) =>
            this.updateMcp(name, { state: 'failed', detail: String(e) }),
        );
    }

    /** The server being connected or signed in to. */
    mcpBusy() {
        return this.mcpProblems().find((p) => p.state === 'connecting' || p.state === 'signing-in');
    }

    cancelMcpSignIn() {
        if (this.mcpSignIn) this.decline(this.mcpSignIn);
        this.mcpSignIn = null;
    }

    private updateMcp(name: string, change: Partial<McpProblem>) {
        this.mcpProblems.set(
            this.mcpProblems().map((p) => (p.name === name ? { ...p, ...change } : p)),
        );
        if (change.state !== 'connected') return;
        setTimeout(
            () =>
                this.mcpProblems.set(
                    this.mcpProblems().filter((p) => p.name !== name || p.state !== 'connected'),
                ),
            2500,
        );
    }

    /** Whether a `notify` was about an MCP server the app shows itself, rather than a note. */
    private mcpSaid(text: string, error: boolean) {
        const found = readProblems(text);
        if (found) {
            const names = new Set(found.map((p) => p.name));
            this.mcpProblems.set([
                ...this.mcpProblems().filter((p) => !names.has(p.name)),
                ...found,
            ]);
            return true;
        }
        const name = this.mcpBusy()?.name;
        const answer = name ? readAnswer(name, text, error) : null;
        if (!name || !answer) return false;
        if (!answer.state) return true;
        this.mcpSignIn = null;
        // An answer that comes at once would look like nothing was tried.
        const wait = Math.max(0, this.mcpSince + 600 - Date.now());
        setTimeout(() => this.updateMcp(name, answer), wait);
        return true;
    }

    private decline(id: string) {
        this.child?.write(
            `${JSON.stringify({ type: 'extension_ui_response', id, cancelled: true })}`,
        );
    }

    /** The model, thinking level, commands and models pi offers now. */
    async refreshMeta() {
        await this.refreshSession();
        this.state.set('ready');
        this.commands.set(
            ((await this.request('get_commands')) as { commands: PiCommand[] }).commands,
        );
        this.models.set(
            ((await this.request('get_available_models')) as { models: PiModel[] }).models,
        );
    }

    /** The model, thinking level and session file now (get_state). */
    async refreshSession() {
        const state = (await this.request('get_state')) as {
            model?: PiModel;
            thinkingLevel?: string;
            sessionFile?: string;
            sessionName?: string;
        };
        if (state.model) this.model.set(`${state.model.provider}/${state.model.id}`);
        if (state.thinkingLevel) this.thinking.set(state.thinkingLevel);
        this.sessionFile.set(state.sessionFile ?? null);
        this.sessionName.set(state.sessionName ?? null);
        this.sessionsChanged.set(this.sessionsChanged() + 1);
    }

    /** Opens a saved session (switch_session) and shows its transcript. */
    async openSession(path: string) {
        await this.request('switch_session', { sessionPath: path });
        await this.reload();
    }

    /** One RPC command: its `data`, or a rejection with pi's error. */
    request(type: string, fields: Record<string, unknown> = {}): Promise<unknown> {
        const id = this.send({ type, ...fields });
        return new Promise((resolve, reject) => this.waiting.set(id, { resolve, reject }));
    }

    private send(command: Record<string, unknown>) {
        const id = `r${++this.requests}`;
        this.child?.write(`${JSON.stringify({ id, ...command })}`);
        return id;
    }

    /** A short line for the user; what went wrong in detail goes to the log. */
    fail(what: string, error: unknown) {
        console.warn(`${what}: ${String(error)}`);
        this.note(`Couldn't ${what}.`);
    }

    note(text: string, level?: string) {
        this.push({ kind: 'notice', id: nextId(), text, at: Date.now(), level });
    }

    /** `/sedge`'s commands, as a table in the chat; `lead` says why first (an unknown word). */
    help(lead?: string) {
        this.push({ kind: 'help', id: nextId(), lead, at: Date.now() });
    }

    /**
     * Sends `text`. Idle, it starts a run and shows at once; while a run goes it is queued, as a
     * follow-up (after the run) or a steer (after the current tool calls), and shows when pi takes it.
     */
    prompt(text: string, whileBusy: 'followUp' | 'steer' = 'followUp', images: Image[] = []) {
        if (this.starting) {
            void this.starting.then(() => this.prompt(text, whileBusy, images));
            return;
        }
        const withImages = images.length ? { images } : {};
        if (this.busy()) {
            if (whileBusy === 'steer') this.steered.add(text);
            void this.request('prompt', {
                message: text,
                streamingBehavior: whileBusy,
                ...withImages,
            }).catch((e) => this.fail('queue that message', e));
            return;
        }
        this.push(
            userItem(
                images.length ? [{ type: 'text', text }, ...(images as unknown as Block[])] : text,
                Date.now(),
            ),
        );
        this.shownUser = text;
        this.setBusy(true);
        this.request('prompt', { message: text, ...withImages })
            .then((data) => {
                // An extension command (/sedge, /goal) is handled without a run.
                if ((data as { disposition?: string } | null)?.disposition === 'handled')
                    (this.setBusy(false), (this.shownUser = null));
            })
            .catch((e) => (this.setBusy(false), this.fail('send that message', e)));
    }

    abort() {
        // A question a stopped run was waiting on has nobody left to answer.
        for (const i of this.items()) if (i.kind === 'dialog' && !i.answered) this.answer(i, null);
        void this.request('abort');
    }

    /** Drops what's queued; pi gives the texts back. */
    async clearQueue() {
        await this.request('clear_queue');
    }

    /** Messages sent to steer the current turn: shown "sent mid-turn" when pi takes them. */
    readonly steered = new Set<string>();

    /**
     * Takes one queued message back out (to remove it, or to edit it in the composer): pi has no
     * per-message removal, so it clears the queue and queues the others again, in order.
     */
    async unqueue(mode: 'steer' | 'followUp', text: string) {
        const q = this.queue();
        await this.request('clear_queue');
        let taken = false;
        for (const [m, list] of [
            ['steer', q.steering],
            ['followUp', q.followUp],
        ] as const)
            for (const t of list) {
                if (!taken && m === mode && t === text) taken = true;
                else this.prompt(t, m);
            }
        if (mode === 'steer') this.steered.delete(text);
    }

    async setModel(provider: string, modelId: string) {
        const model = (await this.request('set_model', { provider, modelId })) as PiModel;
        this.model.set(`${model.provider}/${model.id}`);
    }

    async setThinking(level: string) {
        await this.request('set_thinking_level', { level });
        this.thinking.set(level);
    }

    /** Set while pi starts a new chat: what you send meanwhile waits for it. */
    private starting: Promise<unknown> | null = null;

    /** A new chat, empty at once: the one that was open doesn't show while pi starts it. */
    async newSession() {
        const before = this.items();
        this.items.set([]);
        this.mcpProblems.set([]);
        const started = this.request('new_session');
        const settled = started.catch(() => undefined);
        this.starting = settled;
        try {
            await started;
            // Whatever the old chat still said on its way out.
            this.items.set([]);
        } catch (error) {
            this.items.set(before);
            throw error;
        } finally {
            if (this.starting === settled) this.starting = null;
        }
        await this.refreshSession();
    }

    /** The transcript again from pi (get_messages), with the user messages' entry ids. */
    async reload() {
        const { messages } = (await this.request('get_messages')) as { messages: Message[] };
        const items: Item[] = [];
        for (const m of messages) {
            const at = m.timestamp ?? Date.now();
            if (m.role === 'user') items.push(userItem(m.content, at));
            if (m.role === 'bashExecution')
                items.push({
                    kind: 'tool',
                    id: nextId(),
                    name: '!',
                    args: m.command ?? '',
                    output: m.output ?? '',
                    state: m.exitCode || m.cancelled ? 'error' : 'ok',
                    at,
                    exitCode: m.exitCode,
                    stopped: m.cancelled,
                    unseen: m.excludeFromContext,
                });
            if (m.role === 'assistant' && Array.isArray(m.content)) {
                const thinking = m.content
                    .filter((c) => c.type === 'thinking')
                    .map((c) => c.thinking ?? '')
                    .join('');
                const text = textOf(m.content);
                const error = m.stopReason === 'error' ? modelError(m.errorMessage) : undefined;
                if (text || thinking || error)
                    items.push({
                        kind: 'assistant',
                        id: nextId(),
                        text,
                        thinking,
                        done: true,
                        at,
                        stop: m.stopReason,
                        ...(error ? { error } : {}),
                    });
                for (const call of m.content.filter((c) => c.type === 'toolCall'))
                    items.push({
                        kind: 'tool',
                        id: call.id!,
                        name: call.name ?? 'tool',
                        args: JSON.stringify(call.arguments ?? {}),
                        output: '',
                        state: 'running',
                        at,
                    });
            }
            if (m.role === 'toolResult')
                for (const [i, item] of items.entries())
                    if (item.id === m.toolCallId)
                        items[i] = {
                            ...item,
                            output: textOf(m.content),
                            state: m.isError ? 'error' : 'ok',
                        } as Item;
        }
        this.items.set(items);
        await this.syncEntryIds();
        await this.refreshSession();
    }

    /** The user messages on the active branch get the entry ids pi forks from, in order. */
    async syncEntryIds() {
        const { messages } = (await this.request('get_fork_messages')) as {
            messages: Array<{ entryId: string; text: string }>;
        };
        let at = 0;
        this.items.set(
            this.items().map((item) => {
                if (item.kind !== 'user') return item;
                const match = messages[at];
                if (!match) return item;
                at++;
                return { ...item, entryId: match.entryId };
            }),
        );
    }

    /**
     * Forks a new session at a user message: pi keeps the history before it, and the old session
     * stays as it was (resume it from /resume). The transcript reloads.
     */
    async forkAt(entryId: string) {
        const result = (await this.request('fork', { entryId })) as {
            text?: string;
            cancelled?: boolean;
        };
        if (result.cancelled) throw new Error('an extension cancelled the fork');
        await this.keepChoices(() => this.reload());
        return result.text ?? '';
    }

    /**
     * pi starts a forked or cloned session on the model and thinking level its history last
     * recorded, so one picked since (say, after the first model refused) would be lost: put back
     * what was chosen before.
     */
    private async keepChoices(replace: () => Promise<void>) {
        const model = this.model();
        const thinking = this.thinking();
        await replace();
        const at = model.indexOf('/');
        if (at > 0 && !model.endsWith('/unknown') && this.model() !== model)
            await this.setModel(model.slice(0, at), model.slice(at + 1));
        if (this.thinking() !== thinking) await this.setThinking(thinking);
    }

    /** The user message an item answers, or follows. */
    private userBefore(id: string) {
        const list = this.items();
        const at = list.findIndex((i) => i.id === id);
        for (let i = at; i >= 0; i--)
            if (list[i]!.kind === 'user') return list[i] as Extract<Item, { kind: 'user' }>;
        return undefined;
    }

    private userAfter(id: string) {
        const list = this.items();
        const at = list.findIndex((i) => i.id === id);
        return list.slice(at + 1).find((i) => i.kind === 'user') as
            | Extract<Item, { kind: 'user' }>
            | undefined;
    }

    /** Retry an answer: fork before the message it answers and send that message again. */
    async retry(itemId: string) {
        const user = this.userBefore(itemId);
        if (!user?.entryId) throw new Error('no message to retry from yet');
        const text = await this.forkAt(user.entryId);
        this.prompt(text || user.text);
    }

    /** Edit & resend a message of yours: fork before it and send the new text. */
    async editAndResend(itemId: string, text: string) {
        const user = this.items().find((i) => i.id === itemId) as
            | Extract<Item, { kind: 'user' }>
            | undefined;
        if (!user?.entryId) throw new Error('that message has no entry id yet');
        await this.forkAt(user.entryId);
        this.prompt(text);
    }

    /**
     * Branch from here: a new session holding the conversation up to and with this item. pi forks
     * only before a user message, so: before the next one, or `clone` when this is the last turn.
     * Returns the text of a user message branched at, for the composer.
     */
    async branchFrom(itemId: string): Promise<string | null> {
        const item = this.items().find((i) => i.id === itemId);
        if (item?.kind === 'user' && item.entryId) return this.forkAt(item.entryId);
        const next = this.userAfter(itemId);
        if (next?.entryId) {
            await this.forkAt(next.entryId);
            return null;
        }
        const result = (await this.request('clone')) as { cancelled?: boolean };
        if (result.cancelled) throw new Error('an extension cancelled the clone');
        await this.keepChoices(() => this.reload());
        return null;
    }

    answer(item: Extract<Item, { kind: 'dialog' }>, value: string | null) {
        const response =
            value === null
                ? { cancelled: true }
                : item.method === 'confirm'
                  ? { confirmed: value === 'Yes' }
                  : { value };
        this.child?.write(
            `${JSON.stringify({ type: 'extension_ui_response', id: item.id, ...response })}`,
        );
        // A secret is kept nowhere here: the card only says it was given.
        const answered = value === null ? 'cancelled' : item.method === 'secret' ? 'saved' : value;
        this.update(item.id, (i) => ({ ...i, answered }) as Item);
    }

    private push(item: Item) {
        this.items.set([...this.items(), item]);
    }

    private update(id: string, f: (item: Item) => Item) {
        this.items.set(this.items().map((i) => (i.id === id ? f(i) : i)));
    }

    private onLine(line: string) {
        let r: PiRecord;
        try {
            r = JSON.parse(line) as PiRecord;
        } catch {
            return;
        }
        switch (r.type) {
            case 'response': {
                const waiter = r.id ? this.waiting.get(r.id) : undefined;
                if (waiter && r.id) {
                    this.waiting.delete(r.id);
                    if (r.success === false) waiter.reject(new Error(`${r.command}: ${r.error}`));
                    else waiter.resolve(r.data ?? null);
                }
                if (r.command === 'cycle_model' && r.data?.model)
                    this.model.set(`${r.data.model.provider}/${r.data.model.id}`);
                return;
            }
            case 'auto_retry_start':
                this.stage.set({
                    kind: 'retry',
                    attempt: r.attempt ?? 1,
                    total: r.maxAttempts ?? 1,
                });
                return;
            case 'compaction_start':
                this.stage.set({ kind: 'compact' });
                return;
            case 'auto_retry_end':
            case 'compaction_end':
                this.stage.set(undefined);
                return;
            case 'agent_start':
                this.setBusy(true);
                return;
            case 'message_start': {
                const m = typeof r.message === 'object' ? r.message : undefined;
                if (m?.role === 'user') {
                    // A queued message pi took now; the one this app just sent already shows.
                    const text = textOf(m.content);
                    // pi may add notes to it (an image it scaled down), so the start is what matches.
                    if (this.shownUser !== null && text.startsWith(this.shownUser))
                        this.shownUser = null;
                    else
                        this.push(
                            userItem(m.content, m.timestamp ?? Date.now(), {
                                midTurn: this.steered.delete(text),
                            }),
                        );
                }
                if (m?.role === 'assistant') {
                    this.stage.set(undefined);
                    this.current = nextId();
                    this.push({
                        kind: 'assistant',
                        id: this.current,
                        text: '',
                        thinking: '',
                        done: false,
                        at: Date.now(),
                    });
                }
                return;
            }
            case 'message_update': {
                const e = r.assistantMessageEvent;
                const at = this.current;
                if (!e || !at) return;
                const now = Date.now();
                if (e.type === 'toolcall_start')
                    this.stage.set({ kind: 'preparing', tool: e.toolName });
                if (e.type === 'thinking_start') this.stage.set({ kind: 'thinking' });
                if (e.type === 'text_start') this.stage.set({ kind: 'writing' });
                // How long it thought: from its first thinking to its first text.
                const thought = (i: Extract<Item, { kind: 'assistant' }>) =>
                    i.thinkStart && !i.thinkMs ? { thinkMs: now - i.thinkStart } : {};
                if (e.type === 'text_delta')
                    this.update(
                        at,
                        (i) =>
                            ({
                                ...i,
                                ...thought(i as Extract<Item, { kind: 'assistant' }>),
                                text: (i as { text: string }).text + (e.delta ?? ''),
                            }) as Item,
                    );
                if (e.type === 'thinking_delta')
                    this.update(
                        at,
                        (i) =>
                            ({
                                ...i,
                                thinkStart: (i as { thinkStart?: number }).thinkStart ?? now,
                                thinking: (i as { thinking: string }).thinking + (e.delta ?? ''),
                            }) as Item,
                    );
                return;
            }
            case 'message_end': {
                this.stage.set(undefined);
                const m = typeof r.message === 'object' ? r.message : undefined;
                if (this.current && m?.role === 'assistant')
                    this.update(this.current, (i) => {
                        const a = i as Extract<Item, { kind: 'assistant' }>;
                        const error =
                            m.stopReason === 'error' ? modelError(m.errorMessage) : undefined;
                        return {
                            ...a,
                            done: true,
                            stop: m.stopReason,
                            ...(error ? { error } : {}),
                            ...(a.thinkStart && !a.thinkMs
                                ? { thinkMs: Date.now() - a.thinkStart }
                                : {}),
                        };
                    });
                return;
            }
            case 'tool_execution_start':
                this.stage.set(undefined);
                this.push({
                    kind: 'tool',
                    id: r.toolCallId!,
                    name: r.toolName ?? 'tool',
                    args: JSON.stringify(r.args ?? {}),
                    output: '',
                    state: 'running',
                    at: Date.now(),
                });
                return;
            case 'tool_execution_update':
                this.update(
                    r.toolCallId!,
                    (i) => ({ ...i, output: textOf(r.partialResult?.content) }) as Item,
                );
                return;
            case 'tool_execution_end':
                this.update(
                    r.toolCallId!,
                    (i) =>
                        ({
                            ...i,
                            output: textOf(r.result?.content),
                            state: r.isError ? 'error' : 'ok',
                        }) as Item,
                );
                {
                    // An app sedge just saved here opens beside the chat, as it's made and changed.
                    const call = this.items().find((i) => i.id === r.toolCallId);
                    const made = call?.kind === 'tool' ? madeBy(call) : null;
                    if (made?.kind === 'app') {
                        this.beside.set(made);
                        const was = this.checking();
                        this.checking.set({
                            name: made.name,
                            rounds: was?.name === made.name ? was.rounds : 0,
                        });
                    }
                    // An MCP server added or removed here: this chat reads mcp.json again once
                    // the turn ends, so /mcp (and its sign-in) knows it.
                    if (
                        call?.kind === 'tool' &&
                        !r.isError &&
                        /^(add|remove)_mcp_server$/.test(call.name) &&
                        /^(Added|Removed) /.test(textOf(r.result?.content))
                    )
                        this.mcpChanged = true;
                }
                return;
            case 'queue_update':
                this.queue.set({ steering: r.steering ?? [], followUp: r.followUp ?? [] });
                return;
            case 'bash_execution_update':
                if (r.id)
                    this.update(
                        r.id,
                        (i) =>
                            ({
                                ...i,
                                output: (i as { output: string }).output + (r.delta ?? ''),
                            }) as Item,
                    );
                return;
            case 'agent_settled':
                this.setBusy(false);
                this.current = null;
                this.shownUser = null;
                void this.syncEntryIds().catch(() => undefined);
                void this.refreshSession().catch(() => undefined);
                if (this.mcpChanged) {
                    this.mcpChanged = false;
                    void this.restart()
                        .then(() => {
                            this.note('Reloaded MCP servers: /mcp has the new one.');
                            mcpServersChanged.set(mcpServersChanged() + 1);
                        })
                        .catch(() => undefined);
                }
                return;
            case 'extension_error':
                if (this.setupStep()?.stage === 'running')
                    this.note(r.error ?? 'The extension stopped.', 'error');
                return;
            case 'extension_ui_request':
                if (r.method === 'notify') {
                    const text = typeof r.message === 'string' ? r.message : (r.title ?? '');
                    if (!this.mcpSaid(text, r.notifyType === 'error'))
                        this.note(text, r.notifyType);
                }
                if (r.method === 'confirm')
                    this.push({
                        kind: 'dialog',
                        id: r.id!,
                        method: 'confirm',
                        title: r.title ?? 'Confirm?',
                        detail: typeof r.message === 'string' ? r.message : undefined,
                        options: ['Yes', 'No'],
                        // A tool that asks before it runs (install, connect, disconnect…) is
                        // the running one: its card shows what that tool does next.
                        toolId: [...this.items()]
                            .reverse()
                            .find((i) => i.kind === 'tool' && i.state === 'running')?.id,
                        at: Date.now(),
                    });
                if (r.method === 'select') {
                    // The terminal shows the question and its detail as one text.
                    const [title, ...detail] = (r.title ?? 'Pick one').split('\n');
                    this.push({
                        kind: 'dialog',
                        id: r.id!,
                        method: 'select',
                        title: title!,
                        detail: detail.join('\n').trim() || undefined,
                        options: r.options ?? [],
                        at: Date.now(),
                    });
                }
                if (r.method === 'setStatus' && r.statusKey === 'sedge-permissions-override')
                    this.permissionOverride = !!r.statusText;
                if (r.method === 'setStatus' && r.statusKey === 'sedge-permissions')
                    (this.asksFirst.set(!!r.statusText),
                        this.chatMode.set(
                            r.statusText === 'judge decides'
                                ? 'auto'
                                : r.statusText
                                  ? 'ask'
                                  : 'free',
                        ));
                if (r.method === 'setStatus' && r.statusKey === 'sedge-extension-tools')
                    this.extensionTools.set(readExtensionTools(r.statusText));
                if (r.method === 'setStatus' && r.statusKey === 'sedge-models')
                    this.firstModels.set(JSON.parse(r.statusText ?? '[]') as string[]);
                if (r.method === 'setStatus') this.shellWaiting(r.statusKey ?? '', r.statusText);
                if (r.method === 'input' && this.shellInput(r.id!, r.title ?? '')) return;
                const secret =
                    r.method === 'input' ? readSecretInputTitle(r.title ?? '') : undefined;
                if (secret) {
                    // A tool asks for a token or a password: a hidden field, answered to the tool.
                    this.push({
                        kind: 'dialog',
                        id: r.id!,
                        method: 'secret',
                        title: secret.title,
                        detail: secret.detail,
                        options: [],
                        ...(secret.optional ? { optional: true } : {}),
                        at: Date.now(),
                    });
                    return;
                }
                // pi takes the browser's answer itself; a "no" here would cancel the sign-in.
                if (r.method === 'input' && r.title?.startsWith('Waiting for sign-in to "')) {
                    this.mcpSignIn = r.id!;
                    return;
                }
                // Anything else a tool asks to have typed (a question's "Type something."): a
                // field in the chat, its answer going to the tool.
                if (r.method === 'input' || r.method === 'editor') {
                    const [title, ...detail] = (r.title ?? 'Type your answer').split('\n');
                    this.push({
                        kind: 'dialog',
                        id: r.id!,
                        method: 'text',
                        title: title!,
                        detail: detail.join('\n').trim() || undefined,
                        options: [],
                        ...(r.placeholder ? { placeholder: r.placeholder } : {}),
                        ...(r.method === 'editor' && r.prefill ? { prefill: r.prefill } : {}),
                        at: Date.now(),
                    });
                }
                return;
        }
    }

    /** `!cmd`: pi's own shell, streamed into its block. `unseen` (`!!cmd`): not for the model. */
    async bash(command: string, unseen = false) {
        if (this.starting) await this.starting;
        const id = `r${this.requests + 1}`;
        this.push({
            kind: 'tool',
            id,
            name: '!',
            args: command,
            output: '',
            state: 'running',
            at: Date.now(),
            unseen,
        });
        try {
            const result = (await this.request('bash', {
                command,
                excludeFromContext: unseen,
            })) as { output?: string; exitCode?: number; cancelled?: boolean };
            this.update(
                id,
                (i) =>
                    ({
                        ...i,
                        output: result.output ?? (i as { output: string }).output,
                        state: result.exitCode || result.cancelled ? 'error' : 'ok',
                        exitCode: result.exitCode,
                        stopped: result.cancelled,
                        input: undefined,
                    }) as Item,
            );
        } catch (error) {
            this.update(
                id,
                (i) => ({ ...i, output: String(error), state: 'error', input: undefined }) as Item,
            );
        }
    }

    /** For each running command: the dialog that takes what you type, or what waits for the next. */
    private shellDialogs = new Map<string, { dialog?: string; typed: string }>();

    /** A `!` command takes input now: its block gets a line to type in. */
    private shellInput(dialog: string, title: string) {
        const input = readShellInputTitle(title);
        if (!input) return false;
        const { run, command } = input;
        const known = this.shellDialogs.get(run);
        this.shellDialogs.set(run, { dialog, typed: known?.typed ?? '' });
        if (known) this.sendTyped(run);
        else {
            const item = this.items().find(
                (i) =>
                    i.kind === 'tool' &&
                    i.name === '!' &&
                    i.state === 'running' &&
                    !i.input &&
                    i.args === command,
            );
            if (item)
                this.update(
                    item.id,
                    (i) =>
                        ({
                            ...i,
                            input: { run, hidden: false, asking: false, prompt: '' },
                        }) as Item,
                );
        }
        return true;
    }

    private shellWaiting(key: string, text: string | undefined) {
        const run = readShellInputStatus(key);
        if (!run) return;
        if (!text) this.shellDialogs.delete(run);
        const waiting = text ? (JSON.parse(text) as ShellWaiting) : undefined;
        for (const item of this.items())
            if (item.kind === 'tool' && item.input?.run === run)
                this.update(
                    item.id,
                    (i) => ({ ...i, input: waiting ? { run, ...waiting } : undefined }) as Item,
                );
    }

    /**
     * Types `text` into the running command (Return is `\r`). It may be a password: it goes to the
     * command and is kept nowhere.
     */
    typeInto(run: string, text: string) {
        const at = this.shellDialogs.get(run);
        if (!at) return;
        at.typed += text;
        this.sendTyped(run);
    }

    private sendTyped(run: string) {
        const at = this.shellDialogs.get(run);
        if (!at?.dialog || !at.typed) return;
        this.child?.write(
            JSON.stringify({ type: 'extension_ui_response', id: at.dialog, value: at.typed }),
        );
        at.dialog = undefined;
        at.typed = '';
    }

    /** Stops the `!` command that's running. */
    stopBash() {
        void this.request('abort_bash').catch((e) => this.fail('stop the command', e));
    }
}
