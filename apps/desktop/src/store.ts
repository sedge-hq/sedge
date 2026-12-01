// What every screen reads: the daemon client, the desktop channel, the pi session, and the
// daemon's state as signals, refreshed on each finished run (Watch) and every few seconds.
import { signal } from 'nsh';
import { Channel } from './channel';
import { config, sessionFolder } from './config';
import { Daemon } from './daemon';
import { PiSession } from './pi';

export const daemon = new Daemon(config.socket);
export const channel = new Channel(config.channel, config.invite);
// The chat is sedge's own TUI in RPC mode, in sedge's workspace to begin with; projects.ts moves it.
export const pi = new PiSession(
    {
        command: config.sedge.command,
        args: [
            ...config.sedge.prefix,
            '--mode',
            'rpc',
            '--session-dir',
            sessionFolder(config.workspace),
        ],
        cwd: config.workspace,
    },
    config.env,
);
export const sessionsDir = sessionFolder(config.workspace);
export const sedgeHome = config.sedgeHome;

export type AgentInfo = {
    name: string;
    purpose: string;
    running: boolean;
    pending: number;
    connections: string[];
    memory: string;
};
export type InboxEntry = {
    id: string;
    thread: string;
    source: string;
    prompt: string;
    status: string;
    createdAt: number;
    finishedAt: number | null;
    error: string | null;
    result?: string | null;
};
export type OutboxEntry = {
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
    match?: string | null;
    when?: string | null;
    throttle?: string | null;
    debounce?: string | null;
    triage?: boolean;
    thread?: string | null;
    enabled?: boolean;
};
export type KindInfo = {
    name: string;
    type: string;
    summary: string;
    origin: string;
    fields: Array<{ name: string; description: string; secret: boolean }>;
    actions?: Array<{ name: string; description: string }>;
};
export type DaemonStatus = {
    info: { version: string; pid: number; home: string; startedAt: number };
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
};
export type Stats = {
    runs: number;
    failed: number;
    averageSeconds: number | null;
    today?: { tokens: number; cost: number; dailyTokens: number | null; dailyCost: number | null };
};
export type Account = {
    name: string;
    provider: string;
    title: string;
    address?: string;
    scopes: string[];
    usedBy: string[];
    problem?: string;
};
export type NamedValue = { name: string; value: unknown; at: number; by: string };

export const agents = signal<AgentInfo[]>([]);
export const inbox = signal<InboxEntry[]>([]);
export const outbox = signal<OutboxEntry[]>([]);
export const connections = signal<ConnectionInfo[]>([]);
export const kinds = signal<KindInfo[]>([]);
export const status = signal<DaemonStatus | null>(null);
export const models = signal<Models | null>(null);
export const stats = signal<Stats | null>(null);
export const accounts = signal<Account[]>([]);
export const namedValues = signal<NamedValue[]>([]);
export const lastRefreshMs = signal(0);

export async function refresh() {
    const started = Date.now();
    try {
        const [a, i, o, c, s] = await Promise.all([
            daemon.call<AgentInfo[]>('Agents'),
            daemon.call<InboxEntry[]>('Inbox', { agent: null, limit: 300 }),
            daemon.call<OutboxEntry[]>('Outbox', { agent: null, limit: 300 }),
            daemon.call<ConnectionInfo[]>('Connections'),
            daemon.call<DaemonStatus>('Status'),
        ]);
        agents.set(a);
        inbox.set(i);
        outbox.set(o);
        connections.set(c);
        status.set(s);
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
    ]);
}

export function startAll() {
    daemon.onConnect(() => {
        void refresh();
        void refreshSettings();
        void daemon.stream('Watch', null, () => void refresh()).catch(() => undefined);
    });
    setInterval(() => {
        if (daemon.status() === 'connected') void refresh();
    }, 5000);
    void daemon.start();
    channel.start();
    // The chat starts once sedge runs (lifecycle.ts): its own start would launch a sedge first.
}

/** A thread as people read it: "sedge", an agent's name, a signal's name, "Subagent · its task". */
export function threadLabel(thread: string): string {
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
