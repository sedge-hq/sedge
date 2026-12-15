// Signals: what wakes sedge and how each is doing (Connections), New, Edit (UpdateSignal) and
// Remove (Disconnect) (connect-form.tsx), its recent verdicts (SignalEvents), a dry run
// (TestSignal), a manual event (Emit), on/off (UpdateSignal), and the named values its conditions
// read (State). Channels have their own screen (channels.tsx).
import { cleanup, effect, Scroll, signal, Text, View, type ScrollRef } from 'nsh';
import { Input } from 'nsh/base';
import { C, S, T, z, DANGER, R } from '../theme';
import {
    kinds,
    connections,
    daemon,
    namedValues,
    refresh,
    refreshSettings,
    type ConnectionInfo,
    type NamedValue,
} from '../store';
import { Button, Card, Dot, Empty, Header, Muted, Row, time } from '../ui';
import { parseValue, testExample, validValueName, valueText } from '../connect-words';
import { AlertDialog } from 'nsh/base';
import { kindChoices, connectorStatus } from '../official-kinds';
import { Icon, type IconName } from '../glyphs';
import { Working } from '../sprout';
import { ReloadKinds, unknown, UnknownCards } from './channels';
import { chooseKind, kindChooser, openEdit, remove } from './connect-form';
import { openSignalAsWorkflow } from './workflows';
import { screen } from '../shell';

type Verdict = { at: number; text: string; outcome: string; result?: string | null };

/** An outcome's colour by how it starts: it went through, it was held back, it was stopped, it failed. */
const outcomeColor = (outcome: string) =>
    /^(woke|reacted|sent|remembered)/.test(outcome)
        ? '#57ab5a'
        : /^(throttled|debounced|unchanged)/.test(outcome)
          ? '#d29922'
          : /fail|error/i.test(outcome)
            ? DANGER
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
                <Text style={{ fontSize: T.meta, color: DANGER, userSelect: 'text' }}>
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
                                borderRadius: R.round(z(7)),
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
    const busy = signal('');
    const run = async <A,>(action: string, what: () => Promise<A>, show: (a: A) => string) => {
        if (busy()) return;
        busy.set(action);
        output.set('');
        try {
            output.set(show(await what()));
        } catch (error) {
            output.set(String(error));
        } finally {
            busy.set('');
        }
        void refresh();
    };
    return (
        <Card>
            <View
                style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: S.sm }}
            >
                <View style={{ flex: 1, minWidth: z(160) }}>
                    <Dot
                        on={connectorStatus(c()) === 'Connected'}
                        label={`${c().name} · ${c().kind}${c().enabled === false ? ' · off' : ''}`}
                    />
                </View>
                <Button
                    label={c().enabled === false ? 'Turn on' : 'Turn off'}
                    onPress={() =>
                        void run(
                            'Saving…',
                            () =>
                                daemon.call('UpdateSignal', {
                                    name: c().name,
                                    enabled: c().enabled === false,
                                }),
                            () => 'Signal updated.',
                        )
                    }
                />
                <Button
                    label={showLog() ? 'Hide events' : 'Event log'}
                    onPress={() => logFor.set(showLog() ? null : c().name)}
                />
                <Button
                    label="Open as workflow"
                    onPress={() => (openSignalAsWorkflow(c()), screen.set('workflows'))}
                />
                <Button label="Edit" onPress={() => openEdit(c())} />
                <Button label="Remove" tone="danger" onPress={() => void remove(c())} />
            </View>
            <Row label="status" value={c().status} />
            <Row
                label="handled by"
                value={c().agent && c().agent !== 'main' ? c().agent! : 'sedge'}
            />
            <If when={c().remember}>
                <Row label="save as" value={'state.' + (c().remember ?? '')} />
            </If>
            <If when={c().reaction?.send}>
                <Row label="fixed alert" value={c().reaction?.send ?? ''} />
            </If>
            <If when={!c().remember && (!c().reaction || !!c().reaction?.wake)}>
                <Row label="instruction" value={c().instruction ?? 'Let sedge decide'} />
            </If>
            <Row
                label="filters"
                value={
                    [
                        c().match && `match ${c().match}`,
                        c().ignore && `ignore ${c().ignore}`,
                        c().once && 'stop after one match',
                        c().when && `when ${c().when}`,
                        c().throttle && `throttle ${c().throttle}`,
                        c().debounce && `debounce ${c().debounce}`,
                    ]
                        .filter(Boolean)
                        .join(' · ') || 'none'
                }
            />
            <If when={!c().remember && (!c().reaction || !!c().reaction?.wake)}>
                <Row
                    label="conversation"
                    value={
                        c().thread === 'own'
                            ? 'Separate conversation'
                            : c().thread === 'each'
                              ? 'One conversation per event'
                              : 'Agent’s conversation'
                    }
                />
            </If>
            <Text style={{ fontSize: T.ui, color: C().fg2 }}>
                Preview checks the filters. Send event runs the signal and can start work.
            </Text>
            <View
                style={{ flexDirection: 'row', gap: S.sm, flexWrap: 'wrap', alignItems: 'center' }}
            >
                <Input
                    value={text()}
                    placeholder={testExample(c().kind)}
                    onChange={({ value }) => text.set(value)}
                    class="text-foreground border-input"
                    style={{
                        flex: 1,
                        minWidth: z(130),
                        fontSize: T.ui,
                        color: C().fg,
                        paddingHorizontal: S.md,
                        height: z(32),
                        borderWidth: 1,
                        borderColor: C().border,
                        borderRadius: R.sm,
                        backgroundColor: C().sunken,
                        placeholderColor: C().fg2,
                    }}
                />
                <Button
                    label="Preview"
                    disabled={!!busy()}
                    onPress={() =>
                        void run(
                            'Checking filters…',
                            () =>
                                daemon.call<string[]>('TestSignal', {
                                    name: c().name,
                                    text: event(),
                                }),
                            (steps) => steps.join('\n'),
                        )
                    }
                />
                <Button
                    label="Send event"
                    disabled={!!busy()}
                    onPress={() =>
                        void run(
                            'Sending event…',
                            () => daemon.call('Emit', { name: c().name, text: event() }),
                            () => 'Event sent. Open the event log to see what happened.',
                        )
                    }
                />
            </View>
            <If when={!!busy()}>
                <Working label={busy()} />
            </If>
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
        borderRadius: R.sm,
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
                            label="Edit"
                            onPress={() =>
                                editing.set({
                                    name: v().name,
                                    value: valueText(v().value),
                                    fixed: true,
                                })
                            }
                        />
                        <Button label="Clear" tone="danger" onPress={() => void clear(v().name)} />
                    </View>
                )}
            </Each>
            <If
                when={editing()}
                else={
                    <View style={{ flexDirection: 'row' }}>
                        <Button
                            label="Set a value"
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
                <Text style={{ fontSize: 12, color: DANGER }}>{problem()}</Text>
            </If>
        </Card>
    );
}

/** DEV: the page's scroll view, so the dev command file can show its end (Named values). */
export const page: { ref?: ScrollRef } = {};

const examples: Array<[string, string, string, IconName]> = [
    ['web-page', 'Watch a web page', 'Get an update when a page you follow changes.', 'globe'],
    ['files', 'Watch a folder', 'Do something when a file arrives or changes.', 'folder'],
    ['feed', 'Follow a feed', 'Get new posts from a blog or news site.', 'signal'],
];

function SignalIdeas() {
    const connect = (name: string) => {
        const choice = kindChoices('signal', kinds()).find((k) => k.name === name);
        if (choice) void chooseKind(choice, 'signal');
    };
    return (
        <View style={{ gap: S.md }}>
            <Text style={{ fontSize: z(21), fontWeight: '600', color: C().fg }}>
                What should sedge watch for?
            </Text>
            <Text style={{ fontSize: T.body, lineHeight: z(20), color: C().fg2 }}>
                Choose a source to set up a signal. Then decide which changes matter and who should
                handle them.
            </Text>
            {examples.map(([kind, title, summary, icon]) => (
                <View
                    style={{
                        flexDirection: 'row',
                        gap: S.lg,
                        padding: S.lg,
                        alignItems: 'center',
                        backgroundColor: C().raised,
                        borderRadius: R.md,
                        borderWidth: 1,
                        borderColor: C().border,
                    }}
                >
                    <Icon name={icon} size={20} color={C().fg2} />
                    <View style={{ flex: 1, gap: S.xs }}>
                        <Text style={{ fontSize: T.body, fontWeight: '600', color: C().fg }}>
                            {title}
                        </Text>
                        <Text style={{ fontSize: T.ui, color: C().fg2 }}>{summary}</Text>
                    </View>
                    <Button label="Set up" onPress={() => connect(kind)} tooltip={title} />
                </View>
            ))}
            <View style={{ alignSelf: 'flex-start' }}>
                <Button
                    label="Browse all sources"
                    icon="plus"
                    onPress={() => kindChooser.set('signal')}
                />
            </View>
        </View>
    );
}

export function Signals() {
    void refreshSettings();
    const signals = () => connections().filter((c) => c.type === 'signal');
    return (
        <View style={{ flex: 1 }}>
            <Header
                title="Signals"
                summary="Bring changes from your apps, files and the web to your agents."
            >
                <ReloadKinds />
                <Button
                    label="New signal"
                    icon="plus"
                    tone="primary"
                    onPress={() => kindChooser.set('signal')}
                />
            </Header>
            <Scroll ref={(r) => (page.ref = r)} style={{ flex: 1 }}>
                <View
                    style={{
                        padding: S.xl,
                        gap: S.lg,
                        maxWidth: z(1024),
                        width: '100%',
                        alignSelf: 'center',
                    }}
                >
                    <If when={signals().length + unknown().length === 0}>
                        <SignalIdeas />
                    </If>
                    <Each of={signals()} key={(c: ConnectionInfo) => c.name}>
                        {(c) => <SignalCard c={c} />}
                    </Each>
                    <UnknownCards />
                    <NamedValues />
                </View>
            </Scroll>
        </View>
    );
}
