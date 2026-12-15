// Overview: how sedge is doing at a glance. What's working and waiting, the calls held for your
// answer, today's use against the budget, each agent, the connections with a problem first, and
// the latest events. Everything links to the page that has the rest.
import { Scroll, Text, View } from 'nsh';
import { activityAgent, activityTab } from './activity';
import { openAgent } from './agent';
import { selected } from './conversations';
import { clock, relative } from '../chats';
import { connectorStatus } from '../official-kinds';
import { screenOf } from '../connect-words';
import { screen } from '../shell';
import {
    agents,
    approvals,
    connections,
    daemon,
    recentActivity,
    stats,
    status,
    threadLabel,
} from '../store';
import { C, R, S, SEDGE, T, z, DANGER } from '../theme';
import { shortPaths } from '../config';
import { daemonNow, daemonWords } from '../lifecycle';

/** The daemon's status while it answers; nothing from one that stopped. */
const live = () => (daemon.status() === 'connected' ? status() : null);
import { plainLine } from '../plain';
import { Empty, Header, Muted } from '../ui';

function Tile(props: {
    label: string;
    value: string;
    note?: string;
    warn?: boolean;
    onPress: () => void;
}) {
    return (
        <View
            role="button"
            onPress={props.onPress}
            style={{
                flex: 1,
                minWidth: z(150),
                padding: S.md,
                gap: z(4),
                borderRadius: R.md,
                borderWidth: 1,
                borderColor: props.warn ? 'rgba(210,153,34,0.5)' : C().border,
                backgroundColor: C().raised,
            }}
        >
            <Text style={{ fontSize: T.meta, color: C().fg3 }}>{props.label}</Text>
            <Text
                style={{
                    fontSize: z(22),
                    fontWeight: '600',
                    color: props.warn ? '#d29922' : C().fg,
                }}
            >
                {props.value}
            </Text>
            <If when={props.note}>
                <Text
                    style={{
                        fontSize: T.meta,
                        color: C().fg2,
                        numberOfLines: 1,
                        textOverflow: 'ellipsis',
                    }}
                >
                    {props.note!}
                </Text>
            </If>
        </View>
    );
}

/** A part of the page, with links to the pages that have the rest. */
function Block(props: { title: string; more?: Array<[string, () => void]>; children: any }) {
    return (
        <View style={{ gap: S.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: S.md }}>
                <Text style={{ flex: 1, fontSize: T.meta, fontWeight: '600', color: C().fg3 }}>
                    {props.title}
                </Text>
                <Each of={props.more ?? []}>
                    {(link) => (
                        <Text
                            role="button"
                            onPress={() => link()[1]()}
                            style={{ fontSize: T.meta, color: C().accent }}
                        >
                            {link()[0]}
                        </Text>
                    )}
                </Each>
            </View>
            <View
                style={{
                    borderWidth: 1,
                    borderColor: C().border,
                    borderRadius: R.md,
                    backgroundColor: C().raised,
                    paddingVertical: z(4),
                }}
            >
                {props.children}
            </View>
        </View>
    );
}

function Line(props: {
    dot: string;
    title: string;
    detail?: string;
    right?: string;
    onPress?: () => void;
}) {
    return (
        <View
            role={props.onPress ? 'button' : undefined}
            onPress={props.onPress}
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.sm,
                paddingHorizontal: S.md,
                paddingVertical: z(6),
            }}
        >
            <View
                style={{
                    width: z(7),
                    height: z(7),
                    borderRadius: R.round(z(7)),
                    backgroundColor: props.dot,
                }}
            />
            <View style={{ flex: 1, gap: z(1) }}>
                <Text
                    style={{
                        fontSize: T.ui,
                        color: C().fg,
                        numberOfLines: 1,
                        textOverflow: 'ellipsis',
                    }}
                >
                    {props.title}
                </Text>
                <If when={props.detail}>
                    <Text
                        style={{
                            fontSize: T.meta,
                            color: C().fg2,
                            numberOfLines: 1,
                            textOverflow: 'ellipsis',
                        }}
                    >
                        {plainLine(props.detail!)}
                    </Text>
                </If>
            </View>
            <If when={props.right}>
                <Text style={{ fontSize: T.meta, color: C().fg3 }}>{props.right!}</Text>
            </If>
        </View>
    );
}

const tokens = (n: number) =>
    n >= 10_000 ? `${Math.round(n / 1000)}k` : n.toLocaleString('en-US');

export function Overview() {
    const today = () => stats()?.today;
    const openInbox = () => {
        activityAgent.set(null);
        activityTab.set('Inbox');
        screen.set('activity');
    };
    const troubled = () => connections().filter((c) => connectorStatus(c) === 'Needs attention');
    return (
        <View style={{ flex: 1 }}>
            <Header
                title="Overview"
                summary={(() => {
                    // The Settings card's state (daemon-view.ts), so the two never disagree.
                    const view = daemonNow();
                    return view.state === 'running'
                        ? `sedge ${view.version} · up since ${relative(view.since, clock())}`
                        : `sedge: ${daemonWords().title.toLowerCase()}. ${daemonWords().detail}`;
                })()}
            />
            <Scroll style={{ flex: 1 }}>
                <View
                    style={{
                        padding: S.xl,
                        gap: S.lg,
                        width: '100%',
                        alignSelf: 'center',
                    }}
                >
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.md }}>
                        <Tile
                            label="Working"
                            value={String(live()?.running.length ?? 0)}
                            note={
                                live()?.running.map(threadLabel).join(', ') || 'Nothing right now'
                            }
                            onPress={() => (activityTab.set('Runs'), screen.set('activity'))}
                        />
                        <Tile
                            label="Waiting"
                            value={String(live()?.pending ?? 0)}
                            note={`${live()?.timers ?? 0} timer${live()?.timers === 1 ? '' : 's'} set`}
                            onPress={openInbox}
                        />
                        <Tile
                            label="Held for you"
                            value={String(approvals().length)}
                            note={
                                approvals().length
                                    ? 'Approve or deny in Activity'
                                    : 'No calls waiting'
                            }
                            warn={approvals().length > 0}
                            onPress={() => (activityTab.set('Approvals'), screen.set('activity'))}
                        />
                        <Tile
                            label="Today"
                            value={`$${(today()?.cost ?? 0).toFixed(2)}`}
                            note={`${tokens(today()?.tokens ?? 0)} tokens${today()?.dailyCost ? ` of a $${today()!.dailyCost!.toFixed(2)} budget` : ''}`}
                            warn={
                                !!today()?.dailyCost &&
                                (today()?.cost ?? 0) >= today()!.dailyCost! * 0.8
                            }
                            onPress={() => (activityTab.set('Usage'), screen.set('activity'))}
                        />
                    </View>
                    <Block title="Agents">
                        <Each of={agents()}>
                            {(a) => (
                                <Line
                                    dot={a().running ? SEDGE : C().fg3}
                                    title={a().name === 'main' ? 'sedge' : a().name}
                                    detail={a().purpose}
                                    right={[
                                        a().running ? 'working' : 'idle',
                                        a().pending ? `${a().pending} waiting` : '',
                                        a().today?.tokens
                                            ? `${tokens(a().today!.tokens)} tokens today`
                                            : '',
                                    ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                    onPress={() =>
                                        a().name === 'main'
                                            ? (selected.set('main'), screen.set('conversations'))
                                            : openAgent(a().name)
                                    }
                                />
                            )}
                        </Each>
                    </Block>
                    <Block
                        title={troubled().length ? 'Connections with a problem' : 'Connections'}
                        more={[
                            ['Channels', () => screen.set('channels')],
                            ['Signals', () => screen.set('signals')],
                        ]}
                    >
                        <If when={connections().length === 0}>
                            <Empty
                                title="Nothing connected yet"
                                text="Channels let you talk with sedge from your phone; signals wake it when something happens."
                                examples={['sedge install telegram']}
                            />
                        </If>
                        <Each
                            of={[
                                ...troubled(),
                                ...connections().filter((c) => !troubled().includes(c)),
                            ].slice(0, 6)}
                        >
                            {(c) => (
                                <Line
                                    dot={
                                        troubled().includes(c())
                                            ? DANGER
                                            : connectorStatus(c()) === 'Connected'
                                              ? SEDGE
                                              : C().fg3
                                    }
                                    title={`${c().name} · ${c().type}`}
                                    detail={shortPaths(c().status)}
                                    onPress={() => screen.set(screenOf(c().type))}
                                />
                            )}
                        </Each>
                    </Block>
                    <Block title="Latest" more={[['Activity', openInbox]]}>
                        <If when={recentActivity().length === 0}>
                            <View style={{ padding: S.md }}>
                                <Muted>Nothing has happened yet.</Muted>
                            </View>
                        </If>
                        <Each of={recentActivity().slice(0, 6)}>
                            {(e) => (
                                <Line
                                    dot={
                                        e().error
                                            ? DANGER
                                            : e().status === 'done' || e().status === 'alert'
                                              ? SEDGE
                                              : '#d29922'
                                    }
                                    title={
                                        e().status === 'alert'
                                            ? `Alert from ${e().source}`
                                            : `${threadLabel(e().thread)} ← ${e().source}`
                                    }
                                    detail={(
                                        e().error ??
                                        e().result ??
                                        e().preview ??
                                        e().prompt
                                    ).replace(/\s+/g, ' ')}
                                    right={relative(e().createdAt, clock())}
                                    onPress={() =>
                                        e().status === 'alert'
                                            ? openInbox()
                                            : (selected.set(e().thread),
                                              screen.set('conversations'))
                                    }
                                />
                            )}
                        </Each>
                    </Block>
                </View>
            </Scroll>
        </View>
    );
}
