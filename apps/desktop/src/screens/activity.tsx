// Activity: what `sedge dash` shows, in the app. Inbox (what woke which agent, from where, how it
// went), Runs (agent, sources, time, tokens and cost, tools, outcome), Outbox (what was sent and
// whether it got there), Timers, Approvals, Logs and Usage, each filtered by agent. Daemon RPCs:
// Inbox, Runs, Outbox, Timers, WatchApprovals and Decide, Logs, Stats, Agents.
import { PickerButton } from '../picker-button';
import { computed, effect, List, Scroll, signal, Text, View } from 'nsh';
import { inboxActivity } from '../../../../packages/protocol/src/activity';
import { notices } from '../notices';
import { prefs, prefsLoaded, setPref } from '../prefs';
import { screen } from '../shell';
import { findConnector } from './connectors';
import { ApprovalList } from '../approvals';
import { clock, relative } from '../chats';
import {
    approvals,
    windowActive,
    daemon,
    agents,
    threadLabel,
    type InboxEntry,
    type OutboxEntry,
    type Stats,
} from '../store';
import { C, R, S, SEDGE, T, z, DANGER } from '../theme';
import { plainLine } from '../plain';
import { Button, Empty, Header, Muted } from '../ui';

type Tab = 'Inbox' | 'Runs' | 'Outbox' | 'Timers' | 'Approvals' | 'Logs' | 'Usage';
const TABS: Tab[] = ['Inbox', 'Runs', 'Outbox', 'Timers', 'Approvals', 'Logs', 'Usage'];
export const activityTab = signal<Tab>('Inbox');
/** The agent Activity shows (null: all); the dev command file sets it for screenshots. */
export const activityAgent = signal<string | null>(null);
const agent = activityAgent;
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
    cacheRead?: number;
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

let loading = 0;
async function load() {
    const request = ++loading;
    const a = agent();
    const [inbox, runs, outbox, timers, logs, stats] = await Promise.all([
        daemon.call<InboxEntry[]>('Inbox', { agent: a, limit: 100 }),
        daemon.call<Run[]>('Runs', { agent: a, limit: 100 }),
        daemon.call<OutboxEntry[]>('Outbox', { agent: a, limit: 100 }),
        daemon.call<Timer[]>('Timers', { agent: a }),
        daemon.call<Log[]>('Logs', { level: level(), limit: 200 }),
        daemon.call<Stats>('Stats'),
    ]);
    if (request !== loading || a !== agent()) return;
    data.set({ inbox: inboxActivity(inbox, outbox, 100), runs, outbox, timers, logs, stats });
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
                            borderRadius: R.round(z(7)),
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
                    {plainLine(props.detail!)}
                </Text>
            </If>
            {props.expanded}
        </View>
    );
}

const statusDot = (s: string) =>
    s === 'done' || s === 'sent' || s === 'local' || s === 'alert'
        ? SEDGE
        : s === 'failed' || s === 'error'
          ? DANGER
          : s === 'skipped'
            ? C().fg3
            : '#d29922';

/** Expanded runs and alerts, by id since the list reuses its rows. */
const unfolded = signal<Record<string, boolean>>({});

function InboxLine(props: { entry: () => InboxEntry }) {
    const e = props.entry;
    const alert = () => e().status === 'alert';
    const open = () => !!unfolded()[e().id];
    const toggle = () => unfolded.set({ ...unfolded(), [e().id]: !open() });
    return (
        <Line
            dot={statusDot(e().status)}
            title={
                alert()
                    ? `Alert from ${e().source}`
                    : `${threadLabel(e().thread)} ← ${e().source}${e().label ? ` · ${e().label}` : ''}`
            }
            detail={
                alert() && open()
                    ? ''
                    : (e().error ?? e().result ?? (e().preview ?? e().prompt).replace(/\s+/g, ' '))
            }
            right={alert() ? (open() ? 'Show less' : 'View alert') : e().status}
            at={e().createdAt}
            onPress={alert() ? toggle : undefined}
            expanded={
                <If when={alert() && open()}>
                    <Text
                        style={{
                            paddingLeft: z(15),
                            paddingTop: z(4),
                            fontSize: T.ui,
                            color: C().fg,
                            userSelect: 'text',
                        }}
                    >
                        {e().prompt}
                    </Text>
                </If>
            }
        />
    );
}

function RunLine(props: { run: () => Run }) {
    const r = props.run;
    const open = () => !!unfolded()[r().id];
    return (
        <Line
            dot={r().ok ? SEDGE : DANGER}
            title={`${threadLabel(r().thread)} · ${r().sources.join(', ')}`}
            detail={`${secs(r().finishedAt - r().startedAt)} · ${r().tools.length} tool call${r().tools.length === 1 ? '' : 's'}${r().tokens ? ` · ${r().tokens} tokens${r().cacheRead ? ` (${Math.round(((r().cacheRead ?? 0) / (r().tokens ?? 1)) * 100)}% from cache)` : ''}` : ''}${r().cost ? ` · $${(r().cost ?? 0).toFixed(4)}` : ''}${r().error ? ` · ${r().error}` : ''}`}
            at={r().startedAt}
            onPress={() => unfolded.set({ ...unfolded(), [r().id]: !open() })}
            expanded={
                <If when={open()}>
                    <View style={{ paddingLeft: z(15), paddingTop: z(4), gap: z(2) }}>
                        <Each of={r().tools}>
                            {(t) => (
                                <Text
                                    style={{
                                        fontSize: T.meta,
                                        fontFamily: 'monospace',
                                        color: t().error ? DANGER : C().fg2,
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
            <View
                style={{ height: z(4), borderRadius: R.round(z(4)), backgroundColor: C().selected }}
            >
                <View
                    style={{
                        width: `${pct() * 100}%`,
                        height: z(4),
                        borderRadius: R.round(z(4)),
                        backgroundColor: pct() > 0.9 ? DANGER : SEDGE,
                    }}
                />
            </View>
            <Text style={{ fontSize: T.meta, color: C().fg3 }}>
                {props.limit ? `of ${props.format(props.limit)} a day` : 'No daily limit'}
            </Text>
        </View>
    );
}

const latestAlert = computed(
    () => notices().findLast((n) => n.kind === 'message' && n.itemId?.startsWith('alert:'))?.id,
);
const loaded = signal(false);
void prefsLoaded.then(() => loaded.set(true));

export function Activity() {
    effect(() => {
        agent();
        level();
        if (activityTab() === 'Inbox' || activityTab() === 'Outbox') latestAlert();
        clock();
        if (daemon.status() === 'connected')
            void load().catch((e) => console.warn(`activity: ${String(e)}`));
    });
    const d = data;
    effect(() => {
        if (
            !loaded() ||
            !windowActive() ||
            screen() !== 'activity' ||
            activityTab() !== 'Inbox' ||
            agent()
        )
            return;
        const newest = d().inbox.find((e) => e.status === 'alert')?.createdAt;
        if (newest && newest > (prefs().alertsSeenAt ?? 0)) setPref('alertsSeenAt', newest);
    });
    const held = () => approvals().filter((a) => !agent() || a.agent === agent());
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
                        borderRadius: R.md,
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
                                {t === 'Approvals' && approvals().length
                                    ? `${t} ${approvals().length}`
                                    : t}
                            </Text>
                        </View>
                    ))}
                </View>
                <View style={{ flex: 1 }} />
                <Text style={{ fontSize: T.meta, color: C().fg3 }}>Agent</Text>
                <View style={{ width: z(180) }}>
                    <PickerButton
                        title="Which agent's activity"
                        options={() => [
                            { value: '', label: 'All' },
                            ...agents().map((a) => ({
                                value: a.name,
                                label: threadLabel(a.name === 'main' ? 'main' : `agent:${a.name}`),
                            })),
                        ]}
                        value={agent() ?? ''}
                        onPick={(name) => agent.set(name || null)}
                    />
                </View>
            </View>
            <Scroll style={{ flex: 1 }}>
                <View
                    style={{ alignItems: 'center', paddingHorizontal: S.xl, paddingVertical: S.md }}
                >
                    <View style={{ width: '100%', gap: z(1) }}>
                        {() => {
                            switch (activityTab()) {
                                case 'Inbox':
                                    return d().inbox.length === 0 ? (
                                        <View style={{ alignItems: 'flex-start' }}>
                                            <Empty
                                                title="Your inbox is empty"
                                                text="Alerts, messages and background tasks will appear here."
                                            />
                                            <View style={{ paddingHorizontal: S.md }}>
                                                <Button
                                                    label="Browse connectors"
                                                    onPress={() => findConnector()}
                                                />
                                            </View>
                                        </View>
                                    ) : (
                                        <List
                                            each={d().inbox}
                                            keyExtractor={(e) => e.id}
                                            estimatedItemSize={52}
                                            viewport="parent"
                                            contentStyle={{ gap: z(1) }}
                                        >
                                            {(e) => <InboxLine entry={e} />}
                                        </List>
                                    );
                                case 'Runs':
                                    return d().runs.length === 0 ? (
                                        <Empty
                                            title="No runs yet"
                                            text="A run is sedge (or an agent) working on something that woke it: how long it took, its tools, tokens and cost."
                                            examples={[
                                                'Watch my CI and tell me only when main breaks',
                                            ]}
                                        />
                                    ) : (
                                        <List
                                            each={d().runs}
                                            keyExtractor={(r) => r.id}
                                            estimatedItemSize={52}
                                            viewport="parent"
                                            contentStyle={{ gap: z(1) }}
                                        >
                                            {(r) => <RunLine run={r} />}
                                        </List>
                                    );
                                case 'Outbox':
                                    return d().outbox.length === 0 ? (
                                        <Empty
                                            title="sedge hasn't sent you anything yet"
                                            text="See what sedge saved in your inbox or sent to your messaging apps."
                                            examples={[
                                                'Message me on Telegram when the nightly build fails',
                                            ]}
                                        />
                                    ) : (
                                        <List
                                            each={d().outbox}
                                            keyExtractor={(m) => m.id}
                                            estimatedItemSize={52}
                                            viewport="parent"
                                            contentStyle={{ gap: z(1) }}
                                        >
                                            {(m) => (
                                                <Line
                                                    dot={statusDot(m().status)}
                                                    title={`${threadLabel(m().thread)} · ${m().kind}`}
                                                    detail={m().text.replace(/\s+/g, ' ')}
                                                    right={
                                                        m().status === 'local'
                                                            ? 'Saved in Inbox'
                                                            : m().status === 'sent'
                                                              ? 'delivered'
                                                              : `${m().status}${m().attempts ? ` · ${m().attempts} tries` : ''}`
                                                    }
                                                    at={m().createdAt}
                                                />
                                            )}
                                        </List>
                                    );
                                case 'Timers':
                                    return (
                                        <View>
                                            <If when={d().timers.length === 0}>
                                                <Empty
                                                    title="No timers"
                                                    text="Follow-ups and schedules the agents set: they wake the agent when they're due."
                                                    examples={[
                                                        'Check the deploy every weekday at 9',
                                                        'Remind me in two hours to call back',
                                                    ]}
                                                />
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
                                        <ApprovalList
                                            items={held}
                                            showAgent
                                            empty="Nothing waiting for your answer. When an agent wants to run a command in the background, it waits here (and on your channels) until you approve or deny it."
                                        />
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
                                            <List
                                                each={d().logs}
                                                estimatedItemSize={17}
                                                viewport="parent"
                                                contentStyle={{ gap: z(1) }}
                                            >
                                                {(l) => (
                                                    <Text
                                                        style={{
                                                            fontSize: T.meta,
                                                            fontFamily: 'monospace',
                                                            lineHeight: z(17),
                                                            color:
                                                                l().level === 'error'
                                                                    ? DANGER
                                                                    : l().level === 'warn'
                                                                      ? '#d29922'
                                                                      : C().fg2,
                                                            userSelect: 'text',
                                                        }}
                                                    >
                                                        {`${new Date(l().t).toLocaleTimeString()}  ${l().level.padEnd(5)}  ${l().from}  ${l().message}`}
                                                    </Text>
                                                )}
                                            </List>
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
