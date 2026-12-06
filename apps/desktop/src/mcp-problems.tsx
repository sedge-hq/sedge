// The MCP servers a chat couldn't connect to, as a quiet line by the message box: what's wrong in
// words, and the fix beside it (Try again, Sign in). It isn't a message: a new chat stays a new chat.
import { signal, Text, View } from 'nsh';
import { Button as Press } from 'nsh/base';
import { Icon } from './glyphs';
import { type McpProblem, problemsTitle, problemWords } from './mcp-words';
import { screen } from './shell';
import { pi } from './store';
import { connectorsTab } from './screens/connectors';
import { C, R, S, SEDGE, T, z } from './theme';
import { Button, focusRing, IconButton, tip } from './ui';

const AMBER = '#d29922';
const nameOf = (p: McpProblem) => p.name ?? 'MCP settings';

/** Closed with ×: the same problems stay closed in the next chats, until the app starts again. */
const closed = signal('');
const open = signal(false);
/** The problems apart from how fixing them goes. */
const same = (list: McpProblem[]) => list.map(nameOf).sort().join('\n');

function Line(props: { p: () => McpProblem }) {
    const p = props.p;
    const color = () => (p().state === 'connected' ? SEDGE : AMBER);
    return (
        <View
            style={{
                flex: 1,
                minWidth: 0,
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.sm,
                minHeight: z(30),
            }}
        >
            <View
                style={{
                    width: z(7),
                    height: z(7),
                    borderRadius: R.round(z(7)),
                    flexShrink: 0,
                    backgroundColor: color(),
                }}
            />
            <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg, flexShrink: 0 }}>
                {nameOf(p())}
            </Text>
            <View
                tooltip={p().state === 'failed' ? tip(p().detail) : undefined}
                style={{ flex: 1, minWidth: 0 }}
            >
                <Text
                    style={{
                        fontSize: T.ui,
                        color: C().fg2,
                        numberOfLines: 1,
                        textOverflow: 'ellipsis',
                    }}
                >
                    {problemWords(p())}
                </Text>
            </View>
            <If when={p().name !== null && p().state === 'failed'}>
                <Button
                    label="Try again"
                    disabled={!!pi.mcpBusy()}
                    onPress={() => pi.connectMcp(p().name!)}
                />
            </If>
            <If when={p().state === 'sign-in'}>
                <Button
                    label="Sign in"
                    disabled={!!pi.mcpBusy()}
                    onPress={() => pi.connectMcp(p().name!, true)}
                />
            </If>
            <If when={p().state === 'signing-in'}>
                <Button label="Cancel" onPress={() => pi.cancelMcpSignIn()} />
            </If>
        </View>
    );
}

export function McpProblems(props: { maxWidth: number }) {
    const list = pi.mcpProblems;
    const one = () => list().length === 1;
    // The whole line lights up, × included: the press area alone would end before it.
    const hover = signal(false);
    const manage = () => (connectorsTab.set('MCP servers'), screen.set('connectors'));
    return (
        <If when={list().length > 0 && closed() !== same(list())}>
            <View style={{ width: '100%', alignItems: 'center', paddingHorizontal: S.xl }}>
                <View
                    style={{
                        width: '100%',
                        maxWidth: props.maxWidth,
                        borderWidth: 1,
                        borderColor: C().border,
                        borderRadius: R.md,
                        backgroundColor: C().raised,
                        overflow: 'hidden',
                    }}
                >
                    <View
                        onMouseEnter={() => hover.set(true)}
                        onMouseLeave={() => hover.set(false)}
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: S.xs,
                            height: z(36),
                            paddingLeft: one() ? S.md : 0,
                            paddingRight: S.xs + 2,
                            backgroundColor: hover() && !one() ? C().hover : 'transparent',
                        }}
                    >
                        <If
                            when={one()}
                            else={
                                <Press
                                    accessibilityLabel={problemsTitle(list())}
                                    expanded={open()}
                                    onPress={() => open.set(!open())}
                                    focusVisibleStyle={{ ...focusRing(), outlineOffset: -2 }}
                                    style={{
                                        flex: 1,
                                        minWidth: 0,
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        gap: S.sm,
                                        height: '100%',
                                        paddingLeft: S.md,
                                        paddingRight: S.sm,
                                        borderRadius: R.md,
                                        backgroundColor: 'transparent',
                                    }}
                                >
                                    <Icon name="plug" size={14} color={AMBER} />
                                    <Text
                                        style={{
                                            flex: 1,
                                            fontSize: T.ui,
                                            color: C().fg,
                                            numberOfLines: 1,
                                            textOverflow: 'ellipsis',
                                        }}
                                    >
                                        {problemsTitle(list())}
                                        <Text style={{ color: C().fg2 }}>
                                            {"  ·  this chat can't use their tools"}
                                        </Text>
                                    </Text>
                                    <Icon
                                        name={open() ? 'chevronDown' : 'chevronRight'}
                                        size={14}
                                        color={C().fg2}
                                    />
                                </Press>
                            }
                        >
                            <Each of={list().slice(0, 1)} key={nameOf}>
                                {(p) => <Line p={p} />}
                            </Each>
                            <Button label="MCP servers" onPress={manage} />
                        </If>
                        <IconButton
                            name="x"
                            label="Close"
                            size={12}
                            onPress={() => closed.set(same(list()))}
                        />
                    </View>
                    <If when={open() && !one()}>
                        <View
                            style={{
                                borderTopWidth: 1,
                                borderColor: C().border,
                                paddingVertical: S.sm,
                                paddingHorizontal: S.md,
                                gap: z(2),
                            }}
                        >
                            <Each of={list()} key={nameOf}>
                                {(p) => (
                                    <View style={{ flexDirection: 'row' }}>
                                        <Line p={p} />
                                    </View>
                                )}
                            </Each>
                            <View style={{ alignItems: 'flex-start', marginTop: S.xs }}>
                                <Button label="Open MCP servers" onPress={manage} />
                            </View>
                        </View>
                    </If>
                </View>
            </View>
        </If>
    );
}
