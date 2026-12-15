// What every screen reads: the daemon client, the pi session, the held tool calls, and the
// daemon's state as signals, refreshed on each finished run (Watch) and every few seconds.
import { computed, signal } from 'nsh';
import { inboxActivity } from '../../../packages/protocol/src/activity';
import type { Provider } from './oauth-words';
import type { AgentSettings } from './agent-words';
import { AnswerGate } from './answer-gate';
import { config, sessionFolder } from './config';
import { prefs, setPref } from './prefs';
import { Daemon } from './daemon';

export const daemon = new Daemon(config.socket);
export { pi } from './sessions';
/** Servers of your own that speak OpenAI's API (screens/endpoints.tsx). */
export type Endpoint = {
    id: string;
    name: string;
    url: string;
    key: boolean;
    /** Azure, with your Microsoft account instead of a key. */
    microsoft?: boolean;
    models: string[];
};
export const endpoints = signal<Endpoint[]>([]);
export const sessionsDir = sessionFolder(config.workspace);
export const sedgeHome = config.sedgeHome;

export type AgentInfo = AgentSettings & {
    name: string;
    purpose: string;
    running: boolean;
    pending: number;
    connections: string[];
    memory: string;
    /** Where its runs that don't come from a terminal work. */
    folder?: string;
    /** What it used today, against its own budget. */
    today?: { tokens: number; cost: number };
};
export type InboxEntry = {
    id: string;
    preview?: string;
    thread: string;
    source: string;
    prompt: string;
    status: string;
    createdAt: number;
    finishedAt: number | null;
    error: string | null;
    result?: string | null;
    label?: string | null;
};
export type OutboxEntry = {
    alert?: string;
    alertSummary?: string;
    attempts?: number;
    id: string;
    thread: string;
    kind: string;
    text: string;
    status: string;
    createdAt: number;
};
export type ConnectionInfo = {
    name: string;
    kind: string;
    type: 'channel' | 'signal' | 'unknown';
    status: string;
    running: boolean;
    instruction: string | null;
    remember?: string | null;
    reaction?: {
        send?: string;
        set?: Record<string, unknown>;
        run?: string;
        wake?: boolean;
    } | null;
    match?: string | null;
    ignore?: string | null;
    batch?: string | null;
    when?: string | null;
    throttle?: string | null;
    debounce?: string | null;
    once?: boolean;
    triage?: boolean;
    labels?: string[];
    thread?: string | null;
    enabled?: boolean;
    /** The agent that handles it: `main` (sedge itself) or an agent's name. */
    agent?: string;
};
/** A setting a kind takes (the protocol's FieldInfo). */
export type FieldInfo = {
    input?: 'number' | 'flag' | 'list';
    choices?: string[];
    name: string;
    description: string;
    secret: boolean;
    optional: boolean;
    /** A sign-in setting: an account with one of these providers. */
    account?: Provider[];
    anyProvider?: boolean;
    /** Given instead of this other setting (a token): exactly one is needed. */
    instead?: string;
};
export type KindInfo = {
    name: string;
    type: string;
    summary: string;
    origin: string;
    fields: FieldInfo[];
    actions?: Array<{ name: string; description: string; fields?: FieldInfo[] }>;
};
export type DaemonStatus = {
    info: {
        version: string;
        pid: number;
        home: string;
        startedAt: number;
        /** `app`: this app's own sedge, updated with it. Missing from an older sedge. */
        installMethod?: string;
    };
    running: string[];
    pending: number;
    timers: number;
    update: string | null;
};
export type Models = {
    available: Array<{ id: string; name: string }>;
    daemon: string | null;
    agents: Record<string, string>;
    connections: Record<string, string>;
    /** Decision models: they judge (auto mode) and triage, never chat. */
    decision?: Array<{ id: string; name: string }>;
    judge?: string | null;
};
export type Stats = {
    runs: number;
    failed: number;
    averageSeconds: number | null;
    today?: { tokens: number; cost: number; dailyTokens: number | null; dailyCost: number | null };
};
export type Account = {
    googleExchange?: Provider['googleExchange'];
    name: string;
    provider: string;
    title: string;
    address?: string;
    scopes: string[];
    usedBy: string[];
    /** The channel and signal kinds it was signed in for. */
    for?: string[];
    problem?: string;
};
export type NamedValue = { name: string; value: unknown; at: number; by: string };
/** A tool call the daemon holds for your answer (ApprovalEntry). */
export type Approval = {
    id: string;
    agent: string;
    thread: string;
    tool: string;
    summary: string;
    /** Asked by a run woken by outside content (a signal, a web page). */
    untrusted: boolean;
    createdAt: number;
    /** The whole call, where `summary` is cut or only names it. */
    detail?: string;
    /** Secrets it needs, which the user types as they approve it. */
    needs?: Array<{ name: string; description: string; optional: boolean }>;
};

export const agents = signal<AgentInfo[]>([]);
export const inbox = signal<InboxEntry[]>([]);
export const outbox = signal<OutboxEntry[]>([]);
export const recentActivity = computed((): InboxEntry[] => inboxActivity(inbox(), outbox(), 100));
export const unseenAlerts = computed(() =>
    recentActivity().some(
        (entry) => entry.status === 'alert' && entry.createdAt > (prefs().alertsSeenAt ?? 0),
    ),
);
export const connections = signal<ConnectionInfo[]>([]);
export const accountProviders = signal<Provider[]>([]);
export const kinds = signal<KindInfo[]>([]);
export const status = signal<DaemonStatus | null>(null);
export const models = signal<Models | null>(null);
export const stats = signal<Stats | null>(null);
export const accounts = signal<Account[]>([]);
/** The emoji sedge gave connectors (`icons` in config.json): `kind:x-publisher` → 🐦. */
export const icons = signal<Record<string, string>>({});
export const namedValues = signal<NamedValue[]>([]);
export const lastRefreshMs = signal(0);
/** The held tool calls, oldest first. */
export const approvals = signal<Approval[]>([]);
/** The one being answered, so its buttons wait. */
export const deciding = signal<string | null>(null);
/** False while an answer goes out or the cards have just moved: the buttons wait (answer-gate.ts). */
export const answerable = signal(true);
export const approvalError = signal('');
const gate = new AnswerGate();
let reopen: ReturnType<typeof setTimeout> | undefined;
/** Mirrors the gate into `answerable`, and opens it again when its quiet time is over. */
const syncGate = () => {
    const now = Date.now();
    answerable.set(gate.open(now));
    clearTimeout(reopen);
    const at = gate.opensAt(now);
    if (at) reopen = setTimeout(syncGate, at - now + 10);
};

/** What a failed request says, without the RPC wrapping around it. */
export const failure = (error: unknown) => {
    const text = error instanceof Error ? error.message : String(error);
    try {
        const parsed = JSON.parse(text) as { message?: string };
        if (parsed.message) return parsed.message;
    } catch {
        // Not JSON: the text as it is.
    }
    return text;
};

/** The window took the keyboard focus: answers wait a moment (answer-gate.ts). */
export const windowActive = signal(false);
export function windowFocusChanged(focused: boolean) {
    windowActive.set(focused);
    if (!focused) return;
    gate.focused(Date.now());
    syncGate();
}

/** A new list of held calls from the daemon: on screen, and through the gate. */
const showApprovals = (list: Approval[]) => {
    approvals.set(list);
    gate.showing(
        list.map((a) => a.id),
        Date.now(),
    );
    syncGate();
};

/** Which WatchApprovals stream is current: an older one that ends late changes nothing. */
let watching = 0;

/**
 * The held calls, pushed by the daemon (WatchApprovals): the whole list at once, then again each
 * time a call is held or answered. One stream for the app's whole life, window open or not (the
 * menu bar answers them too), opened again after each reconnect. While it's open the daemon holds
 * risky calls for the app even with no channel connected.
 */
function watchApprovals() {
    const mine = ++watching;
    void daemon
        .stream<Approval[]>('WatchApprovals', null, (lists) => {
            const latest = lists.at(-1);
            if (mine === watching && latest) showApprovals(latest);
        })
        .then(
            () => undefined,
            (error: unknown) => {
                if (mine === watching) approvalError.set(failure(error));
            },
        )
        .finally(() => {
            if (mine !== watching) return;
            // Gone with the daemon: nothing can be answered until it's back (onConnect reopens).
            // Ended while connected: open it again.
            if (daemon.status() === 'connected')
                setTimeout(() => mine === watching && watchApprovals(), 1000);
            else showApprovals([]);
        });
}

/**
 * Answers a held call as a channel's buttons would; the conversation that asked wakes with it.
 * `secrets`: what the call `needs`, as the user typed them.
 * Ignored (false) while another answer is going out or the cards have just moved.
 */
export async function decide(
    id: string,
    approve: boolean,
    secrets: Record<string, string> = {},
): Promise<boolean> {
    if (!gate.begin(Date.now())) return false;
    syncGate();
    deciding.set(id);
    approvalError.set('');
    try {
        await daemon.call('Decide', { id, approve, secrets });
    } catch (error) {
        // Answered meanwhile (on a channel, or in another window): the stream drops it, and the
        // message goes once it has been read.
        const message = failure(error);
        approvalError.set(message);
        setTimeout(() => approvalError() === message && approvalError.set(''), 8000);
    } finally {
        // The stream brings the list without it; the buttons wait until the cards have settled.
        gate.end(Date.now());
        deciding.set(null);
        syncGate();
        void refresh();
    }
    return true;
}

/** More to read with every refresh (apps.ts reads the apps and dashboards). */
const refreshListeners: Array<() => Promise<void>> = [];
export const onRefresh = (listener: () => Promise<void>) => refreshListeners.push(listener);

export async function refresh() {
    // Status is enough to know the service is up. A slow connector or a failed Inbox read
    // must not make the desktop start another copy of a daemon that already answered.
    const live = daemon.call<DaemonStatus>('Status').then((s) => status.set(s));
    for (const listener of refreshListeners) void listener().catch(() => undefined);
    const started = Date.now();
    try {
        const [a, i, o, c] = await Promise.all([
            daemon.call<AgentInfo[]>('Agents'),
            daemon.call<InboxEntry[]>('Inbox', { agent: null, limit: 300 }),
            daemon.call<OutboxEntry[]>('Outbox', { agent: null, limit: 300 }),
            daemon.call<ConnectionInfo[]>('Connections'),
            live,
        ]);
        agents.set(a);
        inbox.set(i);
        outbox.set(o);
        connections.set(c);
        lastRefreshMs.set(Date.now() - started);
    } catch (error) {
        daemon.error.set(String(error));
    }
}

/** The slower-moving things the Settings and Signals screens show. */
export async function refreshSettings() {
    const settle = <A>(p: Promise<A>, set: (a: A) => void) =>
        p.then(set).catch((e) => daemon.error.set(String(e)));
    await Promise.all([
        settle(daemon.call<Models>('Models'), (v) => models.set(v)),
        settle(daemon.call<Stats>('Stats'), (v) => stats.set(v)),
        settle(daemon.call<Account[]>('Accounts'), (v) => accounts.set(v)),
        settle(daemon.call<KindInfo[]>('Kinds'), (v) => kinds.set(v)),
        settle(daemon.call<NamedValue[]>('State'), (v) => namedValues.set(v)),
        settle(daemon.call<{ config: { icons?: Record<string, string> } }>('ReadConfig'), (v) =>
            icons.set(v.config.icons ?? {}),
        ),
    ]);
}

/** More to do each time the daemon is reached (apps.ts loads the apps; app-view.ts watches pages). */
const connectListeners: Array<() => void> = [];
export const onDaemon = (listener: () => void) => connectListeners.push(listener);

export function startAll() {
    daemon.onConnect(() => {
        void daemon
            .call<Provider[]>('AccountProviders')
            .then((v) => accountProviders.set(v))
            .catch((e) => daemon.error.set(String(e)));
        void refresh();
        void refreshSettings();
        watchApprovals();
        void daemon.stream('Watch', null, () => void refresh()).catch(() => undefined);
        for (const listener of connectListeners) listener();
    });
    setInterval(() => {
        if (daemon.status() === 'connected') void refresh();
    }, 5000);
    void daemon.start();
    // The chat starts once sedge runs (lifecycle.ts): its own start would launch a sedge first.
}

/** Gives a conversation a name of your own (kept by this app); an empty one puts its own back. */
export function renameThread(thread: string, name: string) {
    const names = { ...prefs().threadNames };
    if (name.trim()) names[thread] = name.trim();
    else delete names[thread];
    setPref('threadNames', names);
}

/** A thread as people read it: "sedge", an agent's name, a signal's name, "Subagent · its task". */
export function threadLabel(thread: string): string {
    const own = prefs().threadNames?.[thread];
    if (own) return own;
    const sub = thread.lastIndexOf('#sub:');
    if (sub >= 0) {
        const task =
            inbox()
                .filter((e) => e.thread === thread)
                .at(-1)?.prompt ?? '';
        const words = task.replace(/\s+/g, ' ').trim().split(' ').slice(0, 6).join(' ');
        return words ? `Subagent · ${words}` : 'Subagent';
    }
    const signal = /#signal:([^#]+)/.exec(thread);
    if (signal) return signal[1]!;
    if (thread === 'main') return 'sedge';
    if (thread.startsWith('agent:')) return thread.slice(6);
    if (thread.startsWith('cli:')) return `Terminal · ${thread.slice(4).split('/').pop()}`;
    if (thread === 'dream') return 'Dreaming';
    return thread;
}

/** The agent a thread belongs to (agentOf in packages/daemon/src/threads.ts). */
export function ownerOf(thread: string): string {
    const base = thread.split('#')[0]!;
    return base.startsWith('agent:') ? base.slice(6) : 'main';
}

/** Conversations: the agents' threads, then every other thread the inbox or outbox has seen. */
export function threads(): string[] {
    const named = agents().map((a) => (a.name === 'main' ? 'main' : `agent:${a.name}`));
    const seen = [...inbox(), ...outbox()].map((e) => e.thread);
    const signalThreads = connections()
        .filter((c) => c.thread === 'own')
        .map((c) => `main#signal:${c.name}`);
    return [...new Set([...named, ...seen, ...signalThreads])];
}
