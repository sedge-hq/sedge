// Every agent as a tile, as Apps shows apps: its emoji on its colour, its name, and how it's doing
// (working, what's queued, its day's budget). The ones working come first. A tile opens the agent's
// page (its settings, conversations, activity and memory); right-click has what its sidebar menu has.
import { Scroll, Text, View, signal } from 'nsh';
import { Input } from 'nsh/base';
import { emojiOf } from '../apps';
import { isPinned } from '../pins';
import { agentMenu } from '../sidebar';
import { agents, type AgentInfo } from '../store';
import { C, R, S, SEDGE, T, z } from '../theme';
import { Button, Header, Muted } from '../ui';
import { Tile } from './apps-page';
import { LOOK_COLOURS } from '../look-sheet';
import { openAgent } from './agent';
import { askNewAgent } from './new-agent';

const nameOf = (a: AgentInfo) => (a.name === 'main' ? 'sedge' : a.name);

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

export function AgentsPage() {
    const query = signal('');
    const fits = (a: AgentInfo) => {
        const q = query().trim().toLowerCase();
        return !q || [nameOf(a), a.purpose].some((t) => t.toLowerCase().includes(q));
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
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.xs }}>
                    <Each of={of()} key={(a: AgentInfo) => a.name}>
                        {(a) => (
                            <Tile
                                label={nameOf(a())}
                                detail={a().purpose}
                                icon={emojiOf(a().icon ?? undefined)}
                                letter={nameOf(a()).slice(0, 1).toUpperCase()}
                                glyph="agent"
                                color={a().color ?? colourFor(a().name)}
                                pinned={isPinned('agents', a().name)}
                                sub={agentStatus(a())}
                                subColor={a().running ? SEDGE : undefined}
                                onPress={() => openAgent(a().name)}
                                menu={() => agentMenu(a().name)}
                            />
                        )}
                    </Each>
                </View>
            </View>
        </If>
    );
    return (
        <View style={{ flex: 1 }}>
            <Header
                title="Agents"
                summary="sedge and the agents it works with: each has its own conversation, memory and settings."
            >
                <Input
                    value={query()}
                    onChange={({ value }) => query.set(value)}
                    placeholder="Find an agent"
                    style={{
                        fontSize: T.ui,
                        paddingHorizontal: S.sm + 2,
                        height: z(32),
                        width: z(220),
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
                    {row(working().length ? 'Resting' : '', resting)}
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
