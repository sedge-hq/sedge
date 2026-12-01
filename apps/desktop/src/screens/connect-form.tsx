// Adding and editing a channel or signal: a form built from the kind's settings (Kinds' FieldInfo)
// with the signal's own options, sent with Connect or UpdateSignal; Remove is Disconnect after a
// confirmation. The same options the agent's connect, update_signal and disconnect tools take.
// Secrets are typed into hidden fields and go to the daemon only (it puts them in the keychain);
// the app neither logs nor keeps them.
import { Scroll, signal, Text, View } from 'nsh';
import { AlertDialog, Input } from 'nsh/base';
import { addAccount } from '../accounts';
import {
    connectRequest,
    emptyForm,
    formFrom,
    isLongHelp,
    isPathField,
    missing,
    updateRequest,
    type FormValues,
} from '../connect-words';
import { chooseFolder } from '../projects';
import {
    accounts,
    agents,
    connections,
    daemon,
    kinds,
    refresh,
    refreshSettings,
    type Account,
    type ConnectionInfo,
    type FieldInfo,
    type KindInfo,
} from '../store';
import { C, R, S, SEDGE, T, z } from '../theme';
import { Button, Muted } from '../ui';
import { Switch } from './settings';

/** The open form: a new connection of `kind`, or `edit` of an existing signal. */
export const connectForm = signal<{ kind: KindInfo; edit?: ConnectionInfo } | null>(null);
/** Choosing a kind first (New signal, New channel). */
export const kindChooser = signal<'signal' | 'channel' | null>(null);

const values = signal<FormValues | null>(null);
const error = signal<string | null>(null);
const invite = signal<string | null>(null);
const saving = signal(false);

export function openAdd(kind: KindInfo) {
    kindChooser.set(null);
    values.set(
        emptyForm(
            kind,
            connections().map((c) => c.name),
        ),
    );
    error.set(null);
    invite.set(null);
    connectForm.set({ kind });
}

export function openEdit(c: ConnectionInfo) {
    const kind = kinds().find((k) => k.name === c.kind);
    if (!kind) return;
    values.set(formFrom(c));
    error.set(null);
    invite.set(null);
    connectForm.set({ kind, edit: c });
}

/** Remove: Disconnect, after the user says so. */
export async function remove(c: ConnectionInfo) {
    const { action } = await AlertDialog.show({
        title: `Remove ${c.name}?`,
        description: `The ${c.type === 'channel' ? 'channel' : 'signal'} stops, and its settings and secrets are deleted.`,
        actions: [
            { id: 'cancel', label: 'Cancel', role: 'cancel' },
            { id: 'remove', label: 'Remove', role: 'destructive' },
        ],
    });
    if (action !== 'remove') return;
    await daemon.call('Disconnect', { name: c.name }).catch((e) => console.warn(String(e)));
    await refresh();
}

const set = (change: Partial<FormValues>) => values.set({ ...values()!, ...change });
const setting = (name: string, value: string) =>
    set({ settings: { ...values()!.settings, [name]: value } });

const messageOf = (e: unknown) =>
    (
        /"message":"((?:[^"\\]|\\.)*)"/.exec(String(e))?.[1] ?? String(e).replace(/^Error: /, '')
    ).replace(/\\"/g, '"');

async function submit() {
    const form = connectForm();
    const v = values();
    if (!form || !v) return;
    saving.set(true);
    error.set(null);
    try {
        if (form.edit) {
            await daemon.call('UpdateSignal', updateRequest(form.edit, v));
            connectForm.set(null);
        } else {
            const result = await daemon.call<{ invite: string | null }>(
                'Connect',
                connectRequest(form.kind, v),
            );
            // A channel pairs your account through its invite: shown here before closing.
            if (result.invite) invite.set(result.invite);
            else connectForm.set(null);
        }
        await refreshSettings();
        await refresh();
    } catch (e) {
        error.set(messageOf(e));
    } finally {
        saving.set(false);
    }
}

const inputStyle = () =>
    ({
        fontSize: T.ui,
        paddingHorizontal: S.sm,
        paddingVertical: z(6),
        borderWidth: 1,
        borderColor: C().border,
        borderRadius: R.sm,
        color: C().fg,
        backgroundColor: C().sunken,
        placeholderColor: C().fg3,
    }) as const;

function Label(props: { text: string; optional?: boolean }) {
    return (
        <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg }}>
            {props.text}
            <Text style={{ fontWeight: '400', color: C().fg3 }}>
                {props.optional ? ' (optional)' : ''}
            </Text>
        </Text>
    );
}

function Help(props: { text: string }) {
    return <Text style={{ fontSize: T.meta, color: C().fg2 }}>{props.text}</Text>;
}

/** One of the kind's settings: a hidden field for a secret, an account picker, a folder, or text. */
function Field(props: { field: FieldInfo }) {
    const f = props.field;
    const value = () => values()?.settings[f.name] ?? '';
    const long = isLongHelp(f);
    const usable = () =>
        accounts().filter(
            (a) =>
                f.anyProvider ||
                (f.account ?? []).some((p) => a.provider.toLowerCase() === p.name.toLowerCase()),
        );
    return (
        <View style={{ gap: z(4) }}>
            <Label text={f.name} optional={f.optional || !!f.instead} />
            <If when={long || f.instead}>
                <Help
                    text={`${f.description}${f.instead ? ` Or give ${f.instead} instead.` : ''}`}
                />
            </If>
            <If
                when={f.account || f.anyProvider}
                else={
                    <View style={{ flexDirection: 'row', gap: S.sm, alignItems: 'center' }}>
                        <Input
                            value={value()}
                            masked={f.secret}
                            placeholder={long ? '' : f.description}
                            onChange={({ value: v }) => setting(f.name, v)}
                            style={{ ...inputStyle(), flex: 1 }}
                        />
                        <If when={isPathField(f)}>
                            <Button
                                label="Choose…"
                                onPress={() =>
                                    void chooseFolder(`Choose ${f.name}`).then(
                                        (path) => path && setting(f.name, path),
                                    )
                                }
                            />
                        </If>
                    </View>
                }
            >
                {/* A sign-in setting: one of your accounts, or sign in to one. */}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
                    <Each of={usable()} key={(a: Account) => a.name}>
                        {(a) => (
                            <Button
                                label={a().address ? `${a().title} · ${a().address}` : a().title}
                                tone={value() === a().name ? 'primary' : 'plain'}
                                onPress={() => setting(f.name, a().name)}
                            />
                        )}
                    </Each>
                    <Button label="Sign in…" onPress={() => addAccount()} />
                </View>
            </If>
        </View>
    );
}

function TextOption(props: {
    label: string;
    help: string;
    placeholder: string;
    get: () => string;
    set: (v: string) => void;
    required?: boolean;
}) {
    return (
        <View style={{ gap: z(4) }}>
            <Label text={props.label} optional={!props.required} />
            <Help text={props.help} />
            <Input
                value={props.get()}
                placeholder={props.placeholder}
                onChange={({ value }) => props.set(value)}
                style={inputStyle()}
            />
        </View>
    );
}

/** Which agent handles it: sedge itself, or one of its agents. */
function AgentPicker() {
    const v = () => values()!;
    return (
        <View style={{ gap: z(4) }}>
            <Label text="Handled by" />
            <Help text="The agent its events and messages go to." />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
                <Each
                    of={[
                        'main',
                        ...agents()
                            .map((a) => a.name)
                            .filter((n) => n !== 'main'),
                    ]}
                >
                    {(name) => (
                        <Button
                            label={name() === 'main' ? 'sedge' : name()}
                            tone={v().agent === name() ? 'primary' : 'plain'}
                            onPress={() => set({ agent: name() })}
                        />
                    )}
                </Each>
            </View>
        </View>
    );
}

/** A signal's own options: what to do, and which events get through. */
function SignalOptions() {
    const v = () => values()!;
    return (
        <View style={{ gap: S.md }}>
            <TextOption
                label="Instruction"
                help="What sedge should do when it fires, in your words."
                placeholder="Tell me what changed and whether it needs me"
                get={() => v().instruction}
                set={(x) => set({ instruction: x })}
            />
            <TextOption
                label="Only events matching"
                help="A word or pattern its events must contain."
                placeholder="error|failed"
                get={() => v().match}
                set={(x) => set({ match: x })}
            />
            <TextOption
                label="Ignore events matching"
                help="Events containing this never wake sedge."
                placeholder="~$|\\.tmp$"
                get={() => v().ignore}
                set={(x) => set({ ignore: x })}
            />
            <TextOption
                label="Only when"
                help="A condition on the event or your named values (state.<name>)."
                placeholder='state.mode != "away"'
                get={() => v().when}
                set={(x) => set({ when: x })}
            />
            <View style={{ flexDirection: 'row', gap: S.md }}>
                <View style={{ flex: 1 }}>
                    <TextOption
                        label="Debounce"
                        help="Wait for a quiet spell, then wake once."
                        placeholder="2m"
                        get={() => v().debounce}
                        set={(x) => set({ debounce: x })}
                    />
                </View>
                <View style={{ flex: 1 }}>
                    <TextOption
                        label="Throttle"
                        help="At most once in this long."
                        placeholder="10m"
                        get={() => v().throttle}
                        set={(x) => set({ throttle: x })}
                    />
                </View>
                <View style={{ flex: 1 }}>
                    <TextOption
                        label="Batch"
                        help="Gather events this long, then one run."
                        placeholder="5m"
                        get={() => v().batch}
                        set={(x) => set({ batch: x })}
                    />
                </View>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
                <View style={{ flex: 1, gap: z(2) }}>
                    <Label text="Triage" optional />
                    <Help text="A cheap model reads each event first and only wakes sedge when it should." />
                </View>
                <Switch on={() => v().triage} onChange={(on) => set({ triage: on })} />
            </View>
            <If when={v().triage}>
                <TextOption
                    label="Labels"
                    help="Triage gives each event one of these, comma-separated."
                    placeholder="deploy, report, noise"
                    get={() => v().labels}
                    set={(x) => set({ labels: x })}
                />
            </If>
        </View>
    );
}

export function ConnectForm() {
    const form = () => connectForm()!;
    const kind = () => form().kind;
    const editing = () => !!form().edit;
    const signalKind = () => kind().type === 'signal';
    const gaps = () => (editing() || !values() ? [] : missing(kind(), values()!));
    return (
        <View
            style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                alignItems: 'center',
                paddingTop: z(48),
                paddingBottom: z(32),
                backgroundColor: 'rgba(0,0,0,0.3)',
            }}
        >
            <View
                style={{
                    width: z(600),
                    flexShrink: 1,
                    borderRadius: z(14),
                    borderWidth: 1,
                    borderColor: C().border,
                    backgroundColor: C().raised,
                    boxShadow: '0 24px 64px rgba(0,0,0,0.35)',
                }}
            >
                <View style={{ padding: S.xl, paddingBottom: S.md, gap: z(4) }}>
                    <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                        {editing()
                            ? `Edit ${form().edit!.name}`
                            : `New ${kind().type}: ${kind().name}`}
                    </Text>
                    <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                        {`${kind().summary} · from ${kind().origin}`}
                    </Text>
                </View>
                <If when={invite()}>
                    <View style={{ paddingHorizontal: S.xl, gap: S.sm }}>
                        <Text style={{ fontSize: T.ui, color: C().fg }}>
                            Connected. Open this link to pair your account:
                        </Text>
                        <Text
                            style={{
                                fontSize: T.ui,
                                fontFamily: 'monospace',
                                color: SEDGE,
                                userSelect: 'text',
                            }}
                        >
                            {invite() ?? ''}
                        </Text>
                    </View>
                </If>
                <If when={!invite()}>
                    <Scroll style={{ flexShrink: 1 }}>
                        <View style={{ paddingHorizontal: S.xl, gap: S.md, paddingBottom: S.md }}>
                            <If when={!editing()}>
                                <TextOption
                                    label="Name"
                                    required
                                    help="What sedge and you call it."
                                    placeholder={kind().name}
                                    get={() => values()?.name ?? ''}
                                    set={(x) => set({ name: x })}
                                />
                                <Each of={kind().fields} key={(f: FieldInfo) => f.name}>
                                    {(f) => <Field field={f()} />}
                                </Each>
                            </If>
                            <If when={!editing() || signalKind()}>
                                <AgentPicker />
                            </If>
                            <If when={signalKind()}>
                                <SignalOptions />
                            </If>
                            <If when={!signalKind() && editing()}>
                                <Muted>
                                    A channel's settings change by connecting it again: remove it
                                    and add it with the new ones.
                                </Muted>
                            </If>
                        </View>
                    </Scroll>
                </If>
                <View style={{ padding: S.xl, paddingTop: S.md, gap: S.sm }}>
                    <If when={error()}>
                        <Text style={{ fontSize: T.meta, color: '#e5534b', userSelect: 'text' }}>
                            {error() ?? ''}
                        </Text>
                    </If>
                    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: S.sm }}>
                        <Button
                            label={invite() ? 'Done' : 'Cancel'}
                            tone={invite() ? 'primary' : 'plain'}
                            onPress={() => connectForm.set(null)}
                        />
                        <If when={!invite()}>
                            <Button
                                label={
                                    saving()
                                        ? editing()
                                            ? 'Saving…'
                                            : 'Connecting…'
                                        : editing()
                                          ? 'Save'
                                          : 'Connect'
                                }
                                tone="primary"
                                disabled={saving() || gaps().length > 0}
                                tooltip={
                                    gaps().length
                                        ? `Still needed: ${gaps().join(' · ')}`
                                        : undefined
                                }
                                onPress={() => void submit()}
                            />
                        </If>
                    </View>
                </View>
            </View>
        </View>
    );
}

/** New signal, New channel: the installed kinds of that type to pick from. */
export function KindChooser() {
    const type = () => kindChooser()!;
    const of = () => kinds().filter((k) => k.type === type());
    return (
        <View
            style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                alignItems: 'center',
                paddingTop: z(90),
                backgroundColor: 'rgba(0,0,0,0.3)',
            }}
            onPress={() => kindChooser.set(null)}
        >
            <View
                onPress={() => {}}
                style={{
                    width: z(480),
                    borderRadius: z(14),
                    borderWidth: 1,
                    borderColor: C().border,
                    backgroundColor: C().raised,
                    padding: S.lg,
                    gap: S.xs,
                    boxShadow: '0 24px 64px rgba(0,0,0,0.35)',
                }}
            >
                <Text
                    style={{ fontSize: T.title, fontWeight: '600', color: C().fg, padding: S.sm }}
                >
                    {`New ${type()}`}
                </Text>
                <If when={of().length === 0}>
                    <Muted>{`No ${type()} kinds are installed: Connectors lists ones to add.`}</Muted>
                </If>
                <Each of={of()} key={(k: KindInfo) => k.name}>
                    {(k) => (
                        <View
                            role="button"
                            onPress={() => openAdd(k())}
                            style={{ padding: S.sm, borderRadius: R.sm, gap: z(2) }}
                        >
                            <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                                {k().name}
                            </Text>
                            <Text style={{ fontSize: T.meta, color: C().fg2 }}>{k().summary}</Text>
                        </View>
                    )}
                </Each>
            </View>
        </View>
    );
}
