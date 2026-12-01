// Activity: what `sedge dash` shows, in the app. Inbox (what woke which agent, from where, how it
// went), Runs (agent, sources, time, tokens and cost, tools, outcome), Outbox (what was sent and
// whether it got there), Timers, Approvals, Logs and Usage, each filtered by agent. Daemon RPCs:
// Inbox, Runs, Outbox, Timers, Logs, Stats, Agents (and the desktop channel for approvals).
import { effect, Scroll, signal, Text, View } from 'nsh';
import type { Reply } from '../channel';
import { clock, relative } from '../chats';
import {
    channel,
    daemon,
    agents,
    threadLabel,
    type InboxEntry,
    type OutboxEntry,
    type Stats,
} from '../store';
import { C, R, S, SEDGE, T, z } from '../theme';
import { Button, Header, Muted } from '../ui';

type Tab = 'Inbox' | 'Runs' | 'Outbox' | 'Timers' | 'Approvals' | 'Logs' | 'Usage';
const TABS: Tab[] = ['Inbox', 'Runs', 'Outbox', 'Timers', 'Approvals', 'Logs', 'Usage'];
export const activityTab = signal<Tab>('Inbox');
const agent = signal<string | null>(null);
const level = signal<'debug' | 'info' | 'warn' | 'error'>('info');

type Run = {
    id: string;
    thread: string;
    sources: string[];
    startedAt: number;
    finishedAt: number;
    ok: boolean;
    error: string | null;
    tools: Array<{ name: string; ms: number; error: boolean }>;
    tokens?: number;
    cost?: number;
};
type Timer = {
    id: string;
    thread: string;
    name: string | null;
    kind: string;
    cron: string | null;
    prompt: string;
    nextRunAt: number;
};
type Log = { t: number; level: string; message: string; from: string };

const data = signal<{
    inbox: InboxEntry[];
    runs: Run[];
    outbox: OutboxEntry[];
    timers: Timer[];
    logs: Log[];
    stats: Stats | null;
}>({ inbox: [], runs: [], outbox: [], timers: [], logs: [], stats: null });

async function load() {
    const a = agent();
    const [inbox, runs, outbox, timers, logs, stats] = await Promise.all([
        daemon.call<InboxEntry[]>('Inbox', { agent: a, limit: 100 }),
        daemon.call<Run[]>('Runs', { agent: a, limit: 100 }),
        daemon.call<OutboxEntry[]>('Outbox', { agent: a, limit: 100 }),
        daemon.call<Timer[]>('Timers', { agent: a }),
        daemon.call<Log[]>('Logs', { level: level(), limit: 200 }),
        daemon.call<Stats>('Stats'),
    ]);
    data.set({ inbox, runs, outbox, timers, logs, stats });
}

const secs = (ms: number) => (ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`);

/** A dense table row: a status dot, a primary line, a secondary line, and a time at the right. */
function Line(props: {
    dot?: string;
    title: string;
    detail?: string;
    at?: number;
    right?: string;
    onPress?: () => void;
    expanded?: any;
}) {
    const hover = signal(false);
    return (
        <View
            role={props.onPress ? 'button' : undefined}
            onPress={props.onPress}
            onMouseEnter={() => hover.set(true)}
            onMouseLeave={() => hover.set(false)}
            style={{
                paddingVertical: z(7),
                paddingHorizontal: S.md,
                borderRadius: R.sm,
                backgroundColor: hover() && props.onPress ? C().hover : 'transparent',
                gap: z(2),
            }}
        >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                <If when={props.dot}>
                    <View
                        style={{
                            width: z(7),
                            height: z(7),
                            borderRadius: z(4),
                            backgroundColor: props.dot!,
                        }}
                    />
                </If>
                <Text
                    style={{
                        flex: 1,
                        fontSize: T.ui,
                        color: C().fg,
                        numberOfLines: 1,
                        textOverflow: 'ellipsis',
                    }}
                >
                    {props.title}
                </Text>
                <If when={props.right}>
                    <Text style={{ fontSize: T.meta, color: C().fg2 }}>{props.right!}</Text>
                </If>
                <If when={props.at}>
                    <Text
                        style={{
                            fontSize: T.meta,
                            color: C().fg3,
                            width: z(96),
                            textAlign: 'right',
                        }}
                    >
                        {relative(props.at!, clock())}
                    </Text>
                </If>
            </View>
            <If when={props.detail}>
                <Text
                    style={{
                        fontSize: T.meta,
                        color: C().fg2,
                        numberOfLines: 2,
                        textOverflow: 'ellipsis',
                        paddingLeft: props.dot ? z(15) : 0,
                    }}
                >
                    {props.detail!}
                </Text>
            </If>
            {props.expanded}
        </View>
    );
}

const statusDot = (s: string) =>
    s === 'done' || s === 'sent'
        ? SEDGE
        : s === 'failed' || s === 'error'
          ? '#e5534b'
          : s === 'skipped'
            ? C().fg3
            : '#d29922';

function RunLine(props: { run: () => Run }) {
    const open = signal(false);
    const r = props.run;
    return (
        <Line
            dot={r().ok ? SEDGE : '#e5534b'}
            title={`${threadLabel(r().thread)} · ${r().sources.join(', ')}`}
            detail={`${secs(r().finishedAt - r().startedAt)} · ${r().tools.length} tool call${r().tools.length === 1 ? '' : 's'}${r().tokens ? ` · ${r().tokens} tokens` : ''}${r().cost ? ` · $${(r().cost ?? 0).toFixed(4)}` : ''}${r().error ? ` · ${r().error}` : ''}`}
            at={r().startedAt}
            onPress={() => open.set(!open())}
            expanded={
                <If when={open()}>
                    <View style={{ paddingLeft: z(15), paddingTop: z(4), gap: z(2) }}>
                        <Each of={r().tools}>
                            {(t) => (
                                <Text
                                    style={{
                                        fontSize: T.meta,
                                        fontFamily: 'monospace',
                                        color: t().error ? '#e5534b' : C().fg2,
                                    }}
                                >{`${t().name}  ${secs(t().ms)}${t().error ? '  failed' : ''}`}</Text>
                            )}
                        </Each>
                        <If when={r().tools.length === 0}>
                            <Muted>No tool calls.</Muted>
                        </If>
                    </View>
                </If>
            }
        />
    );
}

function Meter(props: {
    label: string;
    used: number;
    limit: number | null;
    format: (n: number) => string;
}) {
    const pct = () => (props.limit ? Math.min(1, props.used / props.limit) : 0);
    return (
        <View
            style={{
                gap: z(6),
                padding: S.md,
                borderWidth: 1,
                borderColor: C().border,
                borderRadius: R.md,
                backgroundColor: C().raised,
                flex: 1,
            }}
        >
            <Text style={{ fontSize: T.meta, color: C().fg3 }}>{props.label}</Text>
            <Text style={{ fontSize: z(20), fontWeight: '600', color: C().fg }}>
                {props.format(props.used)}
            </Text>
            <View style={{ height: z(4), borderRadius: z(2), backgroundColor: C().selected }}>
                <View
                    style={{
                        width: `${pct() * 100}%`,
                        height: z(4),
                        borderRadius: z(2),
                        backgroundColor: pct() > 0.9 ? '#e5534b' : SEDGE,
                    }}
                />
            </View>
            <Text style={{ fontSize: T.meta, color: C().fg3 }}>
                {props.limit ? `of ${props.format(props.limit)} a day` : 'No daily limit'}
            </Text>
        </View>
    );
}

export function Activity() {
    effect(() => {
        agent();
        level();
        activityTab();
        clock();
        if (daemon.status() === 'connected')
            void load().catch((e) => console.warn(`activity: ${String(e)}`));
    });
    const d = data;
    const approvals = (): Reply[] => channel.replies().filter((r) => r.choices.length > 0);
    return (
        <View style={{ flex: 1 }}>
            <Header title="Activity" />
            {/* The tabs, and the agent filter. */}
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: S.sm,
                    paddingHorizontal: S.xl,
                    paddingVertical: S.sm,
                    borderBottomWidth: 1,
                    borderColor: C().border,
                    flexWrap: 'wrap',
                }}
            >
                <View
                    style={{
                        flexDirection: 'row',
                        padding: z(2),
                        borderRadius: R.sm + 2,
                        backgroundColor: C().sunken,
                        gap: z(2),
                    }}
                >
                    {TABS.map((t) => (
                        <View
                            role="tab"
                            onPress={() => activityTab.set(t)}
                            style={{
                                paddingHorizontal: S.md - 2,
                                height: z(24),
                                justifyContent: 'center',
                                borderRadius: R.sm,
                                backgroundColor: activityTab() === t ? C().raised : 'transparent',
                                boxShadow:
                                    activityTab() === t ? '0 1px 2px rgba(0,0,0,0.2)' : 'none',
                            }}
                        >
                            <Text
                                style={{
                                    fontSize: T.ui,
                                    color: activityTab() === t ? C().fg : C().fg2,
                                }}
                            >
                                {t === 'Approvals' && channel.pending().length
                                    ? `${t} ${channel.pending().length}`
                                    : t}
                            </Text>
                        </View>
                    ))}
                </View>
                <View style={{ flex: 1 }} />
                <Text style={{ fontSize: T.meta, color: C().fg3 }}>Agent</Text>
                {[null, ...agents().map((a) => a.name)].map((name) => (
                    <Button
                        label={
                            name === null
                                ? 'All'
                                : threadLabel(name === 'main' ? 'main' : `agent:${name}`)
                        }
                        tone={agent() === name ? 'primary' : 'plain'}
                        onPress={() => agent.set(name)}
                    />
                ))}
            </View>
            <Scroll style={{ flex: 1 }}>
                <View
                    style={{ alignItems: 'center', paddingHorizontal: S.xl, paddingVertical: S.md }}
                >
                    <View style={{ width: '100%', maxWidth: z(980), gap: z(1) }}>
                        {() => {
                            switch (activityTab()) {
                                case 'Inbox':
                                    return (
                                        <Each of={d().inbox}>
                                            {(e) => (
                                                <Line
                                                    dot={statusDot(e().status)}
                                                    title={`${threadLabel(e().thread)} ← ${e().source}${(e() as InboxEntry & { label?: string | null }).label ? ` · ${(e() as InboxEntry & { label?: string | null }).label}` : ''}`}
                                                    detail={
                                                        e().error ??
                                                        e().result ??
                                                        e().prompt.replace(/\s+/g, ' ')
                                                    }
                                                    right={e().status}
                                                    at={e().createdAt}
                                                />
                                            )}
                                        </Each>
                                    );
                                case 'Runs':
                                    return <Each of={d().runs}>{(r) => <RunLine run={r} />}</Each>;
                                case 'Outbox':
                                    return (
                                        <Each of={d().outbox}>
                                            {(m) => (
                                                <Line
                                                    dot={statusDot(m().status)}
                                                    title={`${threadLabel(m().thread)} · ${m().kind}`}
                                                    detail={m().text.replace(/\s+/g, ' ')}
                                                    right={
                                                        m().status === 'sent'
                                                            ? 'delivered'
                                                            : `${m().status}${(m() as OutboxEntry & { attempts?: number }).attempts ? ` · ${(m() as OutboxEntry & { attempts?: number }).attempts} tries` : ''}`
                                                    }
                                                    at={m().createdAt}
                                                />
                                            )}
                                        </Each>
                                    );
                                case 'Timers':
                                    return (
                                        <View>
                                            <If when={d().timers.length === 0}>
                                                <Muted>No timers.</Muted>
                                            </If>
                                            <Each of={d().timers}>
                                                {(t) => (
                                                    <Line
                                                        dot={SEDGE}
                                                        title={`${t().name ?? t().kind} · ${threadLabel(t().thread)}`}
                                                        detail={`${t().cron ? `${t().cron} · ` : ''}${t().prompt.replace(/\s+/g, ' ')}`}
                                                        right={`next ${new Date(t().nextRunAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`}
                                                    />
                                                )}
                                            </Each>
                                            <Muted>
                                                Cancelling a timer needs a daemon RPC (the agent can
                                                cancel its own).
                                            </Muted>
                                        </View>
                                    );
                                case 'Approvals':
                                    return (
                                        <View>
                                            <If when={approvals().length === 0}>
                                                <Muted>No approvals in this session.</Muted>
                                            </If>
                                            <Each of={[...approvals()].reverse()}>
                                                {(r) => (
                                                    <Line
                                                        dot={
                                                            r().picked
                                                                ? r().picked!.startsWith('approve')
                                                                    ? SEDGE
                                                                    : '#e5534b'
                                                                : '#d29922'
                                                        }
                                                        title={r()
                                                            .text.replace(
                                                                /^Sedge wants to run:\s*/,
                                                                '',
                                                            )
                                                            .replace(/\s+/g, ' ')}
                                                        right={
                                                            r().picked
                                                                ? r().picked!.startsWith('approve')
                                                                    ? 'approved'
                                                                    : 'denied'
                                                                : 'waiting'
                                                        }
                                                        at={r().at}
                                                        expanded={
                                                            <If when={!r().picked}>
                                                                <View
                                                                    style={{
                                                                        flexDirection: 'row',
                                                                        gap: S.sm,
                                                                        paddingLeft: z(15),
                                                                        paddingTop: z(4),
                                                                    }}
                                                                >
                                                                    <Each of={r().choices}>
                                                                        {(c) => (
                                                                            <Button
                                                                                label={c().label.replace(
                                                                                    /^[^\w]+\s*/,
                                                                                    '',
                                                                                )}
                                                                                tone={
                                                                                    c().value.startsWith(
                                                                                        'approve',
                                                                                    )
                                                                                        ? 'primary'
                                                                                        : 'plain'
                                                                                }
                                                                                onPress={() =>
                                                                                    channel.pick(
                                                                                        r(),
                                                                                        c().value,
                                                                                    )
                                                                                }
                                                                            />
                                                                        )}
                                                                    </Each>
                                                                </View>
                                                            </If>
                                                        }
                                                    />
                                                )}
                                            </Each>
                                        </View>
                                    );
                                case 'Logs':
                                    return (
                                        <View style={{ gap: z(1) }}>
                                            <View
                                                style={{
                                                    flexDirection: 'row',
                                                    gap: S.sm,
                                                    paddingBottom: S.sm,
                                                }}
                                            >
                                                {(['debug', 'info', 'warn', 'error'] as const).map(
                                                    (l) => (
                                                        <Button
                                                            label={l}
                                                            tone={
                                                                level() === l ? 'primary' : 'plain'
                                                            }
                                                            onPress={() => level.set(l)}
                                                        />
                                                    ),
                                                )}
                                            </View>
                                            <Each of={d().logs}>
                                                {(l) => (
                                                    <Text
                                                        style={{
                                                            fontSize: T.meta,
                                                            fontFamily: 'monospace',
                                                            lineHeight: z(17),
                                                            color:
                                                                l().level === 'error'
                                                                    ? '#e5534b'
                                                                    : l().level === 'warn'
                                                                      ? '#d29922'
                                                                      : C().fg2,
                                                            userSelect: 'text',
                                                        }}
                                                    >
                                                        {`${new Date(l().t).toLocaleTimeString()}  ${l().level.padEnd(5)}  ${l().from}  ${l().message}`}
                                                    </Text>
                                                )}
                                            </Each>
                                        </View>
                                    );
                                case 'Usage': {
                                    const s = d().stats;
                                    return (
                                        <View style={{ gap: S.lg }}>
                                            <View style={{ flexDirection: 'row', gap: S.md }}>
                                                <Meter
                                                    label="Tokens today"
                                                    used={s?.today?.tokens ?? 0}
                                                    limit={s?.today?.dailyTokens ?? null}
                                                    format={(n) => n.toLocaleString()}
                                                />
                                                <Meter
                                                    label="Cost today"
                                                    used={s?.today?.cost ?? 0}
                                                    limit={s?.today?.dailyCost ?? null}
                                                    format={(n) => `$${n.toFixed(4)}`}
                                                />
                                            </View>
                                            <Line
                                                title="Runs since the daemon started"
                                                right={`${s?.runs ?? 0} (${s?.failed ?? 0} failed)`}
                                            />
                                            <Line
                                                title="Average run"
                                                right={
                                                    s?.averageSeconds
                                                        ? `${s.averageSeconds.toFixed(1)} s`
                                                        : '–'
                                                }
                                            />
                                        </View>
                                    );
                                }
                            }
                        }}
                    </View>
                </View>
            </Scroll>
        </View>
    );
}
