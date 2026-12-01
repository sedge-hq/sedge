// Signals and channels: what is connected and how it's doing (Connections), what kinds are
// installed (Kinds) with Add for each, Edit (UpdateSignal) and Remove (Disconnect) on each card
// (connect-form.tsx), a signal's recent verdicts (SignalEvents), a dry run (TestSignal), a manual
// event (Emit), on/off (UpdateSignal), a channel's invite (Invite) and the named values (State).
import { cleanup, effect, Scroll, signal, Text, View, type ScrollRef } from 'nsh';
import { Input } from 'nsh/base';
import { C, S, T, z } from '../theme';
import {
    connections,
    daemon,
    kinds,
    namedValues,
    refresh,
    refreshSettings,
    type ConnectionInfo,
    type NamedValue,
} from '../store';
import { Button, Card, Dot, Empty, Header, Muted, Row, time } from '../ui';
import { parseValue, testExample, validValueName, valueText } from '../connect-words';
import { AlertDialog } from 'nsh/base';
import { kindChooser, openAdd, openEdit, remove } from './connect-form';

type Verdict = { at: number; text: string; outcome: string; result?: string | null };

/** An outcome's colour by how it starts: it went through, it was held back, it was stopped, it failed. */
const outcomeColor = (outcome: string) =>
    /^(woke|reacted|sent|remembered)/.test(outcome)
        ? '#57ab5a'
        : /^(throttled|debounced|unchanged)/.test(outcome)
          ? '#d29922'
          : /fail|error/i.test(outcome)
            ? '#e5534b'
            : '#768390';

/**
 * A signal's event log: its latest events and what became of each (SignalEvents), refreshed
 * every few seconds while it's open unless paused, and a test event to see one go through
 * (Emit, the same as `sedge emit`).
 */
function EventLog(props: { name: () => string }) {
    const events = signal<Verdict[] | null>(null);
    const paused = logPaused;
    const problem = signal('');
    const sent = signal('');
    const load = () =>
        void daemon.call<Verdict[]>('SignalEvents', { name: props.name() }).then(
            (list) => (events.set(list), problem.set('')),
            (e) => problem.set(String(e)),
        );
    load();
    const timer = setInterval(() => !paused() && load(), 3000);
    cleanup(() => clearInterval(timer));
    const test = async () => {
        const text = `A test event from the app, ${new Date().toLocaleTimeString()}`;
        try {
            await daemon.call('Emit', { name: props.name(), text });
            sent.set(`Sent "${text}": it goes through the signal's filters like any event.`);
        } catch (e) {
            problem.set(String(e));
        }
        load();
    };
    let seen = testRequest();
    effect(() => {
        if (testRequest() !== seen) {
            seen = testRequest();
            void test();
        }
    });
    return (
        <View style={{ gap: z(6), marginTop: z(4) }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                <Text style={{ flex: 1, fontSize: T.meta, fontWeight: '600', color: C().fg2 }}>
                    {paused() ? 'Event log · paused' : 'Event log · live'}
                </Text>
                <Button
                    label={paused() ? 'Resume' : 'Pause'}
                    onPress={() => (paused.set(!paused()), !paused() && load())}
                />
                <Button label="Send a test event" onPress={() => void test()} />
            </View>
            <If when={sent()}>
                <Muted>{sent()}</Muted>
            </If>
            <If when={problem()}>
                <Text style={{ fontSize: T.meta, color: '#e5534b', userSelect: 'text' }}>
                    {problem()}
                </Text>
            </If>
            <If when={events() && events()!.length === 0}>
                <Empty
                    title="No events yet"
                    text="What the signal reports shows here as it happens, with what became of each: woke the agent, dropped by a filter, throttled."
                    examples={[`sedge emit ${props.name()} "the build failed"`]}
                />
            </If>
            <Each of={events() ?? []}>
                {(e) => (
                    <View style={{ flexDirection: 'row', gap: S.sm, alignItems: 'flex-start' }}>
                        <View
                            style={{
                                width: z(7),
                                height: z(7),
                                marginTop: z(5),
                                borderRadius: z(4),
                                backgroundColor: outcomeColor(e().outcome),
                            }}
                        />
                        <Text style={{ fontSize: T.meta, color: C().fg3, width: z(64) }}>
                            {time(e().at)}
                        </Text>
                        <View style={{ flex: 1, gap: z(1) }}>
                            <Text style={{ fontSize: T.meta, color: C().fg, userSelect: 'text' }}>
                                {e().text}
                            </Text>
                            <Text style={{ fontSize: T.meta, color: C().fg2, userSelect: 'text' }}>
                                {`${e().outcome}${e().result ? ` → ${e().result}` : ''}`}
                            </Text>
                        </View>
                    </View>
                )}
            </Each>
        </View>
    );
}

/** The signal whose event log is open (one at a time). */
export const logFor = signal<string | null>(null);
/** Whether the open log stopped refreshing. */
export const logPaused = signal(false);
/** Asks the open log to send a test event (the button, or the dev command file). */
export const testRequest = signal(0);

function SignalCard(props: { c: () => ConnectionInfo }) {
    const c = props.c;
    const showLog = () => logFor() === c().name;
    const output = signal('');
    const text = signal('');
    /** The test event: what was typed, else the example the field shows. */
    const event = () => text() || testExample(c().kind);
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
                    label={showLog() ? 'Hide events' : 'Event log'}
                    onPress={() => logFor.set(showLog() ? null : c().name)}
                />
                <Button label="Edit…" onPress={() => openEdit(c())} />
                <Button label="Remove…" tone="danger" onPress={() => void remove(c())} />
            </View>
            <Row label="status" value={c().status} />
            <Row
                label="handled by"
                value={c().agent && c().agent !== 'main' ? c().agent! : 'sedge'}
            />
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
                    placeholder={testExample(c().kind)}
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
                            daemon.call<string[]>('TestSignal', { name: c().name, text: event() }),
                            (steps) => steps.join('\n'),
                        )
                    }
                />
                <Button
                    label="Emit"
                    tone="primary"
                    onPress={() =>
                        void run(
                            daemon.call('Emit', { name: c().name, text: event() }),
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
            <If when={showLog()}>
                <EventLog name={() => c().name} />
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
                <Button label="Remove…" tone="danger" onPress={() => void remove(c())} />
            </View>
            <Row label="status" value={c().status} />
            <Row
                label="handled by"
                value={c().agent && c().agent !== 'main' ? c().agent! : 'sedge'}
            />
            <If when={invite()}>
                <Row label="invite" value={invite()} />
            </If>
        </Card>
    );
}

/** Named values (`state.<name>` in signals' conditions): Set a value…, and Edit and Clear on each. */
function NamedValues() {
    const editing = signal<{ name: string; value: string; fixed: boolean } | null>(null);
    const problem = signal('');
    const save = async () => {
        const e = editing();
        if (!e) return;
        if (!validValueName(e.name.trim()))
            return problem.set('A name starts with a letter: letters, digits, - and _.');
        try {
            await daemon.call('SetNamedValue', { name: e.name.trim(), value: parseValue(e.value) });
            editing.set(null);
            problem.set('');
            await refresh();
        } catch (error) {
            problem.set(String(error).replace(/^Error: /, ''));
        }
    };
    const clear = async (name: string) => {
        const { action } = await AlertDialog.show({
            title: `Clear ${name}?`,
            description: 'Signals whose conditions read it see it as unset.',
            actions: [
                { id: 'cancel', label: 'Cancel', role: 'cancel' },
                { id: 'clear', label: 'Clear', role: 'destructive' },
            ],
        });
        if (action !== 'clear') return;
        await daemon
            .call('SetNamedValue', { name, value: null })
            .catch((e) => problem.set(String(e)));
        await refresh();
    };
    const field = {
        fontSize: 12,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderWidth: 1,
        borderRadius: 6,
    } as const;
    return (
        <Card title={`Named values (${namedValues().length})`}>
            <Muted>
                Values signals' conditions read as state.name (mode = away): set here, by a signal's
                remember, or by an agent.
            </Muted>
            <If when={namedValues().length === 0 && !editing()}>
                <Muted>None set.</Muted>
            </If>
            <Each of={namedValues()} key={(v: NamedValue) => v.name}>
                {(v) => (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <View style={{ flex: 1 }}>
                            <Row
                                label={v().name}
                                value={`${valueText(v().value)} · by ${v().by} at ${time(v().at)}`}
                            />
                        </View>
                        <Button
                            label="Edit…"
                            onPress={() =>
                                editing.set({
                                    name: v().name,
                                    value: valueText(v().value),
                                    fixed: true,
                                })
                            }
                        />
                        <Button label="Clear…" tone="danger" onPress={() => void clear(v().name)} />
                    </View>
                )}
            </Each>
            <If
                when={editing()}
                else={
                    <View style={{ flexDirection: 'row' }}>
                        <Button
                            label="Set a value…"
                            onPress={() => editing.set({ name: '', value: '', fixed: false })}
                        />
                    </View>
                }
            >
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                    {/* Editing one: its name stays (a new name is a new value). */}
                    <If
                        when={editing()?.fixed}
                        else={
                            <Input
                                value={editing()?.name ?? ''}
                                placeholder="name (mode)"
                                onChange={({ value }) =>
                                    editing.set({ ...editing()!, name: value })
                                }
                                class="text-foreground border-input"
                                style={{ ...field, width: 160 }}
                            />
                        }
                    >
                        <Text class="text-foreground" style={{ fontSize: 12, width: 160 }}>
                            {editing()?.name ?? ''}
                        </Text>
                    </If>
                    <Input
                        value={editing()?.value ?? ''}
                        placeholder="value (away, 3, true, or JSON)"
                        onChange={({ value }) => editing.set({ ...editing()!, value })}
                        onSubmit={() => void save()}
                        submitBehavior="submit"
                        class="text-foreground border-input"
                        style={{ ...field, flex: 1 }}
                    />
                    <Button label="Cancel" onPress={() => (editing.set(null), problem.set(''))} />
                    <Button label="Save" tone="primary" onPress={() => void save()} />
                </View>
            </If>
            <If when={problem()}>
                <Text style={{ fontSize: 12, color: '#e5534b' }}>{problem()}</Text>
            </If>
        </Card>
    );
}

/** A section's heading, with its action (New signal…, New channel…). */
function Section(props: { title: string; action: string; onAction: () => void }) {
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text class="text-foreground" style={{ flex: 1, fontSize: 13, fontWeight: '600' }}>
                {props.title}
            </Text>
            <Button label={props.action} onPress={props.onAction} />
        </View>
    );
}

/** DEV: the page's scroll view, so the dev command file can show its end (Named values). */
export const page: { ref?: ScrollRef } = {};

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
            <Scroll ref={(r) => (page.ref = r)} style={{ flex: 1 }}>
                <View style={{ padding: 12, gap: 12 }}>
                    <Section
                        title={`Signals (${of('signal').length})`}
                        action="New signal…"
                        onAction={() => kindChooser.set('signal')}
                    />
                    <Each of={of('signal')} key={(c: ConnectionInfo) => c.name}>
                        {(c) => <SignalCard c={c} />}
                    </Each>
                    <Section
                        title={`Channels (${of('channel').length})`}
                        action="New channel…"
                        onAction={() => kindChooser.set('channel')}
                    />
                    <Each of={of('channel')} key={(c: ConnectionInfo) => c.name}>
                        {(c) => <ChannelCard c={c} />}
                    </Each>
                    <Card title={`Available types (${kinds().length})`}>
                        <Each of={kinds()}>
                            {(k) => (
                                <View
                                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                                >
                                    <View style={{ flex: 1 }}>
                                        <Row
                                            label={`${k().name} (${k().type})`}
                                            value={`${k().summary} · from ${k().origin} · settings: ${
                                                k()
                                                    .fields.map(
                                                        (f) =>
                                                            f.name + (f.secret ? ' (secret)' : ''),
                                                    )
                                                    .join(', ') || 'none'
                                            }`}
                                        />
                                    </View>
                                    <Button label="Add…" onPress={() => openAdd(k())} />
                                </View>
                            )}
                        </Each>
                    </Card>
                    <NamedValues />
                </View>
            </Scroll>
        </View>
    );
}
