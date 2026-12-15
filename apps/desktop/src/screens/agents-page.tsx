// Keep the agent’s purpose, current model and conversation in reach.
import { Scroll, Text, View, signal } from 'nsh';
import { Input } from 'nsh/base';
import { emojiOf } from '../apps';
import { isPinned } from '../pins';
import { agentMenu } from '../sidebar';
import { agents, models, type AgentInfo } from '../store';
import { C, R, S, T, z } from '../theme';
import { Button, Header, IconButton, Muted, tip } from '../ui';
import { Menu } from 'nsh/desktop';
import { Icon } from '../glyphs';
import { talkTo } from '../shell';
import { agentName as nameOf, agentPurpose } from '../agent-picker';
import { Working } from '../sprout';
import { LOOK_COLOURS } from '../look-sheet';
import { openAgent } from './agent';
import { askNewAgent } from './new-agent';

/** A colour of its own for an agent without one: the same each time, from its name. */
export const colourFor = (name: string) => {
    let h = 0;
    for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return LOOK_COLOURS[h % (LOOK_COLOURS.length - 2)]!;
};

/** How it's doing, in a few words: working, queued, its budget, or resting. */
export function agentStatus(a: AgentInfo) {
    if (a.running) return a.pending ? `Working · ${a.pending} queued` : 'Working';
    if (a.pending) return `${a.pending} queued`;
    const budget = a.limits?.dailyTokens;
    if (budget && a.today?.tokens)
        return `${Math.min(100, Math.round((a.today.tokens / budget) * 100))}% of today's budget`;
    return 'Resting';
}

const busy = (a: AgentInfo) => a.running || a.pending > 0;

function AgentCard(props: { agent: () => AgentInfo; width: number }) {
    const a = props.agent;
    const name = () => nameOf(a());
    const model = () => {
        const id = models()?.agents[a().name] ?? a().model ?? models()?.daemon;
        return (
            models()?.available.find((m) => m.id === id)?.name ??
            id?.split('/').pop() ??
            'Default model'
        );
    };
    return (
        <View
            onContextMenu={(e) => void Menu.popup(agentMenu(a().name), e.pagePosition)}
            style={{
                width: props.width,
                gap: S.md,
                borderRadius: R.lg,
                padding: S.lg,
                borderWidth: 1,
                borderColor: C().border,
                backgroundColor: C().raised,
            }}
        >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
                <View
                    style={{
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: a().color ?? colourFor(a().name),
                        borderRadius: R.md,
                        width: z(40),
                        height: z(40),
                    }}
                >
                    <Text style={{ fontSize: z(20), fontWeight: '600', color: '#fff' }}>
                        {emojiOf(a().icon ?? undefined) ?? name().slice(0, 1).toUpperCase()}
                    </Text>
                </View>
                <View style={{ flex: 1, gap: S.xs }}>
                    <Text
                        style={{
                            fontSize: T.title,
                            fontWeight: '600',
                            color: C().fg,
                            numberOfLines: 1,
                            textOverflow: 'ellipsis',
                        }}
                    >
                        {name()}
                    </Text>
                    <Text
                        style={{
                            fontSize: T.ui,
                            color: C().fg2,
                            numberOfLines: 1,
                            textOverflow: 'ellipsis',
                        }}
                    >
                        {model()}
                    </Text>
                </View>
                <If when={isPinned('agents', a().name)}>
                    <Icon name="pin" size={13} color={C().fg2} />
                </If>
                <View tooltip={tip('More options')}>
                    <IconButton
                        name="more"
                        label={`More options for ${name()}`}
                        onPress={() => void Menu.popup(agentMenu(a().name))}
                    />
                </View>
            </View>
            <View style={{ flexGrow: 1, minHeight: z(42) }} tooltip={tip(agentPurpose(a()))}>
                <Text
                    style={{
                        fontSize: T.body,
                        lineHeight: z(20),
                        numberOfLines: 3,
                        textOverflow: 'ellipsis',
                        color: C().fg2,
                    }}
                >
                    {agentPurpose(a())}
                </Text>
            </View>
            <View
                style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, flexWrap: 'wrap' }}
            >
                <If when={busy(a())} else={<Muted>{agentStatus(a())}</Muted>}>
                    <Working label={agentStatus(a())} />
                </If>
                <View style={{ flex: 1 }} />
                <Button label="Manage" onPress={() => openAgent(a().name)} />
                <Button
                    label="Chat"
                    icon="chat"
                    tone={a().name === 'main' ? 'primary' : undefined}
                    onPress={() => talkTo(a().name)}
                />
            </View>
        </View>
    );
}

export function AgentsPage() {
    const width = signal(0);
    const size = () => {
        const columns = Math.max(1, Math.min(3, Math.floor((width() + S.md) / (z(310) + S.md))));
        return Math.floor((width() - S.md * (columns - 1)) / columns);
    };
    const query = signal('');
    const fits = (a: AgentInfo) => {
        const q = query().trim().toLowerCase();
        return (
            !q ||
            [nameOf(a), agentPurpose(a), a.model ?? '', ...a.connections].some((t) =>
                t.toLowerCase().includes(q),
            )
        );
    };
    // sedge first, then the others as they were made.
    const all = () => agents().filter(fits);
    const working = () => all().filter(busy);
    const resting = () => all().filter((a) => !busy(a));
    const row = (title: string, of: () => AgentInfo[]) => (
        <If when={of().length}>
            <View style={{ gap: S.xs }}>
                <If when={title}>
                    <Text
                        style={{
                            fontSize: T.meta,
                            fontWeight: '600',
                            color: C().fg3,
                            marginLeft: S.sm,
                        }}
                    >
                        {title}
                    </Text>
                </If>
                <View
                    onLayout={(e) => width.set(e.bounds.size.width)}
                    style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.md }}
                >
                    <If when={width() > 0}>
                        <Each of={of()} key={(a: AgentInfo) => a.name}>
                            {(a) => <AgentCard agent={a} width={size()} />}
                        </Each>
                    </If>
                </View>
            </View>
        </If>
    );
    return (
        <View style={{ flex: 1 }}>
            <Header
                title="Agents"
                summary="Each agent has its own conversation, memory and settings."
            >
                <Input
                    value={query()}
                    onChange={({ value }) => query.set(value)}
                    placeholder="Find an agent"
                    style={{
                        fontSize: T.ui,
                        paddingHorizontal: S.sm + 2,
                        height: z(32),
                        width: z(195),
                        flexShrink: 1,
                        borderWidth: 1,
                        borderColor: C().border,
                        borderRadius: R.sm,
                        backgroundColor: C().sunken,
                        color: C().fg,
                        placeholderColor: C().fg3,
                    }}
                />
                <Button
                    label="New agent"
                    icon="plus"
                    tone="primary"
                    onPress={() => askNewAgent()}
                />
            </Header>
            <Scroll style={{ flex: 1 }}>
                <View
                    style={{
                        padding: S.xl,
                        gap: S.lg,
                        width: '100%',
                        maxWidth: z(1180),
                        alignSelf: 'center',
                    }}
                >
                    {row('Working now', working)}
                    {row(working().length ? 'Available' : '', resting)}
                    <If when={agents().length === 1 && !query()}>
                        <View style={{ gap: S.sm, alignItems: 'flex-start' }}>
                            <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                                Give an agent a job
                            </Text>
                            <Muted>
                                For example, make one for travel planning and another for your
                                weekly review.
                            </Muted>
                            <Button
                                label="Create an agent"
                                icon="plus"
                                onPress={() => askNewAgent()}
                            />
                        </View>
                    </If>
                    <If when={!all().length}>
                        <Muted>
                            {query().trim() ? 'No agent called that.' : 'Connecting to sedge…'}
                        </Muted>
                    </If>
                </View>
            </Scroll>
        </View>
    );
}
