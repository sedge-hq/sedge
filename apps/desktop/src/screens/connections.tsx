// Signals and channels: what is connected and how it's doing (Connections), what kinds are
// installed (Kinds), a signal's recent verdicts (SignalEvents), a dry run (TestSignal), a manual
// event (Emit), on/off (UpdateSignal), a channel's invite (Invite) and the named values (State).
import { Scroll, signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import {
    connections,
    daemon,
    kinds,
    namedValues,
    refresh,
    refreshSettings,
    type ConnectionInfo,
} from '../store';
import { Button, Card, Dot, Header, Muted, Row, time } from '../ui';

type Verdict = { at: number; text: string; outcome: string; result?: string | null };

function SignalCard(props: { c: () => ConnectionInfo }) {
    const c = props.c;
    const events = signal<Verdict[] | null>(null);
    const output = signal('');
    const text = signal('It is 12:00');
    const run = async <A,>(what: Promise<A>, show: (a: A) => string) => {
        try {
            output.set(show(await what));
        } catch (error) {
            output.set(String(error));
        }
        void refresh();
    };
    return (
        <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ flex: 1 }}>
                    <Dot
                        on={c().running}
                        label={`${c().name} · ${c().kind}${c().enabled === false ? ' · off' : ''}`}
                    />
                </View>
                <Button
                    label={c().enabled === false ? 'Turn on' : 'Turn off'}
                    onPress={() =>
                        void run(
                            daemon.call('UpdateSignal', {
                                name: c().name,
                                enabled: c().enabled === false,
                            }),
                            () => 'updated',
                        )
                    }
                />
                <Button
                    label="Recent events"
                    onPress={() =>
                        void daemon.call<Verdict[]>('SignalEvents', { name: c().name }).then(
                            (list) => events.set(list),
                            (e) => output.set(String(e)),
                        )
                    }
                />
            </View>
            <Row label="status" value={c().status} />
            <Row label="instruction" value={c().instruction ?? '—'} />
            <Row
                label="filters"
                value={
                    [
                        c().match && `match ${c().match}`,
                        c().when && `when ${c().when}`,
                        c().throttle && `throttle ${c().throttle}`,
                        c().debounce && `debounce ${c().debounce}`,
                    ]
                        .filter(Boolean)
                        .join(' · ') || 'none'
                }
            />
            <Row
                label="conversation"
                value={c().thread === 'own' ? `its own (main#signal:${c().name})` : "its agent's"}
            />
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <Input
                    value={text()}
                    onChange={({ value }) => text.set(value)}
                    class="text-foreground border-input"
                    style={{
                        flex: 1,
                        fontSize: 12,
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                        borderWidth: 1,
                        borderRadius: 6,
                    }}
                />
                <Button
                    label="Test (dry run)"
                    onPress={() =>
                        void run(
                            daemon.call<string[]>('TestSignal', { name: c().name, text: text() }),
                            (steps) => steps.join('\n'),
                        )
                    }
                />
                <Button
                    label="Emit"
                    tone="primary"
                    onPress={() =>
                        void run(
                            daemon.call('Emit', { name: c().name, text: text() }),
                            () => "emitted: it goes through the signal's filters to the agent",
                        )
                    }
                />
            </View>
            <If when={output()}>
                <Text
                    class="text-muted-foreground"
                    style={{ fontSize: 11, fontFamily: 'monospace', userSelect: 'text' }}
                >
                    {output()}
                </Text>
            </If>
            <If when={events()}>
                <View style={{ gap: 2 }}>
                    <If when={events()!.length === 0}>
                        <Muted>No events yet.</Muted>
                    </If>
                    <Each of={events()!}>
                        {(e) => (
                            <Muted>{`${time(e().at)} · ${e().outcome} · ${e().text}${e().result ? ` → ${e().result}` : ''}`}</Muted>
                        )}
                    </Each>
                </View>
            </If>
        </Card>
    );
}

function ChannelCard(props: { c: () => ConnectionInfo }) {
    const c = props.c;
    const invite = signal('');
    return (
        <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ flex: 1 }}>
                    <Dot on={c().running} label={`${c().name} · ${c().kind}`} />
                </View>
                <Button
                    label="New invite link"
                    onPress={() =>
                        void daemon.call<string>('Invite', { name: c().name }).then(
                            (url) => invite.set(url),
                            (e) => invite.set(String(e)),
                        )
                    }
                />
            </View>
            <Row label="status" value={c().status} />
            <If when={invite()}>
                <Row label="invite" value={invite()} />
            </If>
        </Card>
    );
}

export function Connections() {
    void refreshSettings();
    const of = (type: string) => connections().filter((c) => c.type === type);
    return (
        <View style={{ flex: 1 }}>
            <Header title="Signals & channels">
                <Button
                    label="Reload"
                    onPress={() => void daemon.call('ReloadKinds').then(refreshSettings)}
                />
            </Header>
            <Scroll style={{ flex: 1 }}>
                <View style={{ padding: 12, gap: 12 }}>
                    <Text
                        class="text-foreground"
                        style={{ fontSize: 13, fontWeight: '600' }}
                    >{`Signals (${of('signal').length})`}</Text>
                    <Each of={of('signal')} key={(c: ConnectionInfo) => c.name}>
                        {(c) => <SignalCard c={c} />}
                    </Each>
                    <Text
                        class="text-foreground"
                        style={{ fontSize: 13, fontWeight: '600' }}
                    >{`Channels (${of('channel').length})`}</Text>
                    <Each of={of('channel')} key={(c: ConnectionInfo) => c.name}>
                        {(c) => <ChannelCard c={c} />}
                    </Each>
                    <Card title={`Available types (${kinds().length})`}>
                        <Each of={kinds()}>
                            {(k) => (
                                <Row
                                    label={`${k().name} (${k().type})`}
                                    value={`${k().summary} · from ${k().origin} · settings: ${
                                        k()
                                            .fields.map((f) => f.name + (f.secret ? '🔒' : ''))
                                            .join(', ') || 'none'
                                    }`}
                                />
                            )}
                        </Each>
                    </Card>
                    <Card title={`Named values (${namedValues().length})`}>
                        <If when={namedValues().length === 0}>
                            <Muted>None set.</Muted>
                        </If>
                        <Each of={namedValues()}>
                            {(v) => (
                                <Row
                                    label={v().name}
                                    value={`${JSON.stringify(v().value)} · by ${v().by} at ${time(v().at)}`}
                                />
                            )}
                        </Each>
                    </Card>
                </View>
            </Scroll>
        </View>
    );
}
