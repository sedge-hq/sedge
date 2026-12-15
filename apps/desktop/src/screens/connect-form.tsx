// Adding and editing a channel or signal: a form built from the kind's settings (Kinds' FieldInfo)
// with the signal's own options, sent with Connect or UpdateSignal; Remove is Disconnect after a
// confirmation. The same options the agent's connect, update_signal and disconnect tools take.
// Secrets are typed into hidden fields and go to the daemon only (it puts them in the keychain);
// the app neither logs nor keeps them.
import { effect, Image, Scroll, signal, Text, View, windowSize } from 'nsh';
import { isMac } from '../prefs';
import { AlertDialog, Input } from 'nsh/base';
import { addAccount } from '../accounts';
import { accountAccess } from '../builtin-providers';
import { showToast } from '../chatmeta';
import {
    connectRequest,
    customRequest,
    emptyForm,
    formFrom,
    isLongHelp,
    isPathField,
    mainSetting,
    setupFields,
    setSetting,
    simpleResponse,
    missing,
    updateRequest,
    type FormValues,
} from '../connect-words';
import { kindMark, markSource } from '../brand';
import { fuzzyFilter } from '../fuzzy';
import { Icon } from '../glyphs';
import { bindKeys } from '../keys';
import { listScroller } from '../list-scroll';
import {
    type KindChoice,
    kindChoices,
    officialKind,
    settingLabel,
    searchConnectors,
    OFFICIAL_KINDS,
} from '../official-kinds';
import { chooseFolder } from '../projects';
import {
    accounts,
    agents,
    connections,
    daemon,
    kinds,
    refresh,
    refreshSettings,
    type ConnectionInfo,
    type FieldInfo,
    type KindInfo,
} from '../store';
import { Popup } from '../popup';
import { C, R, S, SEDGE, T, z, DANGER } from '../theme';
import { Button, Muted } from '../ui';
import { Sprout } from '../sprout';
import { startChat } from './chat';
import { run } from './connectors';
import { askNewAgent } from './new-agent';
import { PickerButton } from '../picker-button';
import { Segmented, Switch } from './settings';

/** The open form: a new connection of `kind`, or `edit` of an existing signal. */
export const connectForm = signal<{ kind: KindInfo; edit?: ConnectionInfo } | null>(null);
/** Choosing a kind first (New signal, New channel). */
export const kindChooser = signal<'signal' | 'channel' | null>(null);

const values = signal<FormValues | null>(null);
const error = signal<string | null>(null);
const invite = signal<string | null>(null);
const saving = signal(false);
/** Whether the settings few need show. */
const more = signal(false);

export function openAdd(kind: KindInfo, search = '') {
    more.set(false);
    kindChooser.set(null);
    values.set(
        emptyForm(
            kind,
            connections().map((c) => c.name),
            search,
        ),
    );
    error.set(null);
    invite.set(null);
    connectForm.set({ kind });
}

export function openEdit(c: ConnectionInfo) {
    more.set(true);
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
        description:
            c.type === 'signal'
                ? 'This deletes the signal, its settings, credentials and event log. Turn it off instead to keep your place.'
                : 'This deletes its settings, credentials and pairings. If you add it again, pair your accounts again.',
        actions: [
            { id: 'cancel', label: 'Cancel', role: 'cancel' },
            { id: 'remove', label: 'Remove', role: 'destructive' },
        ],
    });
    if (action !== 'remove') return;
    try {
        await daemon.call('Disconnect', { name: c.name });
        showToast(`Removed ${c.name}.`);
    } catch (e) {
        showToast(`Couldn’t remove ${c.name}. ${messageOf(e)}`);
    }
    await refresh();
}

function closeForm() {
    connectForm.set(null);
    values.set(null);
    invite.set(null);
    error.set(null);
}

const set = (change: Partial<FormValues>) => values.set({ ...values()!, ...change });
const setting = (name: string, value: string) =>
    set({ settings: setSetting(connectForm()!.kind, values()!.settings, name, value) });

/** Fills in settings of the open form (the dev build's screenshots). */
export const presetSettings = (settings: Record<string, string>) => {
    for (const [name, value] of Object.entries(settings)) setting(name, value);
};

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
            closeForm();
        } else {
            const result = await daemon.call<{ invite: string | null }>(
                'Connect',
                connectRequest(form.kind, v),
            );
            // A channel pairs your account through its invite: shown here before closing.
            if (result.invite) {
                invite.set(result.invite);
                set({ settings: {} });
            } else closeForm();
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

// The `mcp` signal's server and tool, picked from what the daemon connected.
type McpServer = { name: string; status: string };
type McpTool = { name: string; description: string };
const mcpServers = signal<McpServer[] | null>(null);
const mcpTools = signal<{ server: string; tools: McpTool[] | string } | null>(null);

effect(() => {
    if (connectForm()?.kind.name !== 'mcp') return;
    void daemon.call<McpServer[]>('McpServers').then(
        (servers) => mcpServers.set(servers),
        () => mcpServers.set([]),
    );
});
effect(() => {
    const server = connectForm()?.kind.name === 'mcp' ? values()?.settings.server?.trim() : '';
    if (!server || !mcpServers()?.some((s) => s.name === server)) return mcpTools.set(null);
    if (mcpTools()?.server === server) return;
    void daemon.call<McpTool[]>('McpTools', { server }).then(
        (tools) => mcpTools.set({ server, tools }),
        (e: unknown) => mcpTools.set({ server, tools: e instanceof Error ? e.message : String(e) }),
    );
});

/** The `mcp` signal's server or tool, from the shared chooser: your servers, or that server's tools. */
function McpChoices(props: { field: 'server' | 'tool'; value: string }) {
    const toolsProblem = () => {
        const t = mcpTools()?.tools;
        return typeof t === 'string' ? t : '';
    };
    const tools = () => {
        const t = mcpTools()?.tools;
        return Array.isArray(t)
            ? t.map((x) => ({ value: x.name, label: x.name, detail: x.description.split('\n')[0] }))
            : [];
    };
    const servers = () =>
        (mcpServers() ?? []).map((m) => ({
            value: m.name,
            label: m.name,
            detail: m.status,
            dim: !m.status.startsWith('ready'),
        }));
    return (
        <If
            when={props.field === 'server'}
            else={
                <If
                    when={typeof mcpTools()?.tools === 'string'}
                    else={
                        <If when={tools().length > 0}>
                            <PickerButton
                                title="A tool of this server"
                                options={tools}
                                value={props.value || undefined}
                                placeholder={`Choose one of its ${tools().length} tools`}
                                onPick={(v) => setting('tool', v)}
                            />
                        </If>
                    }
                >
                    <Help text={`Its tools can't be listed: ${toolsProblem()}`} />
                </If>
            }
        >
            <If
                when={servers().length > 0}
                else={
                    <Help text="sedge has no MCP servers yet: add one in Connectors › MCP servers, then restart sedge (Settings › Restart)." />
                }
            >
                <PickerButton
                    title="One of your MCP servers"
                    options={servers}
                    value={props.value || undefined}
                    placeholder="Choose a server"
                    onPick={(v) => setting('server', v)}
                />
            </If>
        </If>
    );
}

function SettingInput(props: { field: FieldInfo; kind: string; placeholder: string }) {
    const f = props.field;
    const value = () => values()?.settings[f.name] ?? '';
    const pick = (v: string) => setting(f.name, v);
    if (f.input === 'flag') {
        const flags: Array<[string, string]> = [
            ['true', 'Yes'],
            ['false', 'No'],
        ];
        if (f.optional) flags.unshift(['', 'Default']);
        return (
            <View style={{ alignSelf: 'flex-start' }}>
                <Segmented options={flags} value={value} onChange={pick} />
            </View>
        );
    }
    if (f.choices?.length) {
        return (
            <PickerButton
                title={'Choose ' + settingLabel(f.name, props.kind).toLowerCase()}
                options={() => [
                    ...(f.optional ? [{ value: '', label: 'Use default' }] : []),
                    ...(f.choices ?? []).map((x) => ({ value: x, label: x })),
                ]}
                placeholder={f.optional ? 'Use default' : 'Choose…'}
                value={value() || undefined}
                onPick={pick}
            />
        );
    }
    return (
        <View style={{ flexDirection: 'row', gap: S.sm, alignItems: 'center' }}>
            <Input
                accessibilityLabel={settingLabel(f.name, props.kind)}
                value={value()}
                masked={f.secret}
                placeholder={f.input === 'list' ? 'Separate items with commas' : props.placeholder}
                onChange={({ value: v }) => pick(v)}
                style={{ ...inputStyle(), flex: 1 }}
            />
            <If when={isPathField(props.kind, f)}>
                <Button
                    label="Choose"
                    onPress={() =>
                        void chooseFolder('Choose ' + f.name).then((path) => path && pick(path))
                    }
                />
            </If>
        </View>
    );
}

/** One of the kind's settings: a hidden field for a secret, an account picker, a folder, or text. */
function Field(props: { field: FieldInfo }) {
    const f = props.field;
    const value = () => values()?.settings[f.name] ?? '';
    const kind = connectForm()?.kind.name ?? '';
    const mailbox = kind === 'mailbox' && f.name === 'folder';
    const mailSignIn = (kind === 'email' || kind === 'mailbox') && f.name === 'account';
    const long = isLongHelp(f) || !!f.choices || f.input === 'flag' || f.input === 'list';
    const usable = () => accounts().filter((a) => accountAccess(a, f) === 'ready');
    const needsAccess = () => accounts().filter((a) => accountAccess(a, f) === 'missing');
    const signIn = (again?: { name: string; provider: string }) => {
        const form = connectForm();
        if (!form) return;
        addAccount(again, {
            kind: form.kind.name,
            field: f,
            use: (account) => {
                if (connectForm() === form) setting(f.name, account);
            },
        });
    };
    return (
        <View style={{ gap: z(4) }}>
            <Label
                text={settingLabel(f.name, kind)}
                optional={!mailSignIn && (f.optional || !!f.instead)}
            />
            <If when={mailSignIn}>
                <Help text="Sign in with Google or Microsoft. For an app password, open More settings." />
            </If>
            <If when={mailbox}>
                <Help text="Enter a mail folder or Gmail label. Leave this blank to watch your inbox. This choice only limits what this signal watches." />
            </If>
            <If when={!mailbox && !mailSignIn && (long || f.instead)}>
                <Help
                    text={`${f.description}${f.instead ? ` Or give ${f.instead} instead.` : ''}`}
                />
            </If>
            <If
                when={f.account || f.anyProvider}
                else={
                    <SettingInput
                        kind={kind}
                        field={f}
                        placeholder={mailbox ? 'INBOX' : long ? '' : f.description}
                    />
                }
            >
                {/* A sign-in setting: one of your accounts, or sign in to one. */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                    <If when={usable().length > 0}>
                        <View style={{ flex: 1 }}>
                            <PickerButton
                                title={`An account for ${f.name}`}
                                options={() =>
                                    usable().map((a) => ({
                                        value: a.name,
                                        label: a.address ?? a.name,
                                        detail: a.title + ' · ' + a.name,
                                    }))
                                }
                                value={value() || undefined}
                                placeholder="Choose an account"
                                onPick={(v) => setting(f.name, v)}
                            />
                        </View>
                    </If>
                    <Button label="Sign in" onPress={() => signIn()} />
                </View>
                {() =>
                    needsAccess().map((a) => (
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                            <View style={{ flex: 1 }}>
                                <Muted>{`${a.address ?? a.name} needs more access to connect.`}</Muted>
                            </View>
                            <Button label="Add access" onPress={() => signIn(a)} />
                        </View>
                    ))
                }
            </If>
            <If
                when={
                    connectForm()?.kind.name === 'mcp' && (f.name === 'server' || f.name === 'tool')
                }
            >
                <McpChoices field={f.name as 'server' | 'tool'} value={value()} />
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
                accessibilityLabel={props.label}
                placeholder={props.placeholder}
                onChange={({ value }) => props.set(value)}
                style={inputStyle()}
            />
        </View>
    );
}

/** Which agent handles it: sedge itself, one of its agents, or a new one made here. */
function AgentPicker() {
    const v = () => values()!;
    return (
        <View style={{ gap: z(4) }}>
            <Label text={v().response === 'alert' ? 'Send as' : 'Handled by'} />
            <Help
                text={
                    v().response === 'alert'
                        ? 'Use this agent’s usual notification route.'
                        : 'The agent its events and messages go to.'
                }
            />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                <View style={{ flex: 1 }}>
                    <PickerButton
                        title="The agent that handles it"
                        options={() => [
                            { value: 'main', label: 'sedge', detail: 'sedge itself' },
                            ...agents()
                                .filter((a) => a.name !== 'main')
                                .map((a) => ({ value: a.name, label: a.name, detail: a.purpose })),
                        ]}
                        value={v().agent || 'main'}
                        onPick={(name) => set({ agent: name })}
                    />
                </View>
                <Button
                    label="New agent"
                    icon="plus"
                    onPress={() => askNewAgent((name) => set({ agent: name }))}
                />
            </View>
        </View>
    );
}

/** A signal's own options: what to do, and which events get through. */
function SignalOptions() {
    const v = () => values()!;
    return (
        <View style={{ gap: S.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
                <View style={{ flex: 1, gap: z(2) }}>
                    <Label text="Stop after the first match" />
                    <Help text="Keep the signal so you can turn it on again later." />
                </View>
                <Switch on={() => v().once} onChange={(on) => set({ once: on })} />
            </View>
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
                <If when={v().response !== 'alert'}>
                    <View style={{ flex: 1 }}>
                        <TextOption
                            label="Debounce"
                            help="Wait for a quiet spell, then wake once."
                            placeholder="2m"
                            get={() => v().debounce}
                            set={(x) => set({ debounce: x })}
                        />
                    </View>
                </If>
                <View style={{ flex: 1 }}>
                    <TextOption
                        label="Throttle"
                        help="At most once in this long."
                        placeholder="10m"
                        get={() => v().throttle}
                        set={(x) => set({ throttle: x })}
                    />
                </View>
                <If when={v().response !== 'alert'}>
                    <View style={{ flex: 1 }}>
                        <TextOption
                            label="Batch"
                            help="Gather events this long, then one run."
                            placeholder="5m"
                            get={() => v().batch}
                            set={(x) => set({ batch: x })}
                        />
                    </View>
                </If>
            </View>
            <If when={v().response !== 'alert'}>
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
            </If>
        </View>
    );
}

export function ConnectForm() {
    const form = () => connectForm()!;
    const kind = () => form().kind;
    const editing = () => !!form().edit;
    const signalKind = () => kind().type === 'signal';
    const fields = () => setupFields(kind(), values()?.settings ?? {});
    const isNeeded = (f: FieldInfo) => mainSetting(kind().name, f, values()?.settings.events);
    const needed = () => fields().filter(isNeeded);
    const rare = () => fields().filter((f) => !isNeeded(f));
    const title = () =>
        editing()
            ? `Edit ${form().edit!.name}`
            : `New ${kind().type}: ${OFFICIAL_KINDS.find((k) => k.name === kind().name && k.type === kind().type)?.title ?? kind().name}`;
    const alert = () => values()?.response === 'alert';
    const gaps = () =>
        !values()
            ? []
            : editing()
              ? alert() && !values()?.alert.trim()
                  ? ['Enter a message to send.']
                  : []
              : missing(kind(), values()!);
    return (
        <Popup
            label={title()}
            onClose={() => {
                if (!saving()) closeForm();
            }}
            width={600}
            top={48}
            bottom={32}
            backdropCloses={false}
        >
            <View style={{ padding: S.xl, paddingBottom: S.md, gap: z(4) }}>
                <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                    {title()}
                </Text>
                <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                    {`${kind().summary.replace(/^./, (c) => c.toUpperCase())} · from ${kind().origin}`}
                </Text>
            </View>
            <If when={invite()}>
                <View style={{ paddingHorizontal: S.xl, gap: S.sm }}>
                    <Text style={{ fontSize: T.ui, color: C().fg }}>
                        Finish pairing in your messaging app. Keep this invitation private.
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
                            <Each
                                of={needed()}
                                key={(f: FieldInfo) =>
                                    f.name + ':' + f.optional + ':' + f.description
                                }
                            >
                                {(f) => <Field field={f()} />}
                            </Each>
                        </If>
                        <If when={signalKind()}>
                            <If when={simpleResponse(form().edit)}>
                                <View style={{ gap: S.xs, alignSelf: 'flex-start' }}>
                                    <Label text="When it happens" />
                                    <Segmented
                                        options={[
                                            ['ask', 'Ask sedge'],
                                            ['alert', 'Send a fixed alert'],
                                        ]}
                                        value={() => values()?.response ?? 'ask'}
                                        onChange={(response) => set({ response })}
                                    />
                                </View>
                            </If>
                            <If when={alert()}>
                                <TextOption
                                    label="Alert message"
                                    required
                                    help={
                                        connections().some(
                                            (c) => c.type === 'channel' && c.enabled !== false,
                                        )
                                            ? 'Saves your message in Inbox and sends it to your usual channel. No model needed.'
                                            : 'Saves your message in Inbox. No model or messaging app needed.'
                                    }
                                    placeholder={
                                        kind().name === 'weather'
                                            ? 'Check the forecast before you leave'
                                            : 'I have an update for you'
                                    }
                                    get={() => values()?.alert ?? ''}
                                    set={(x) => set({ alert: x })}
                                />
                            </If>
                            <If
                                when={
                                    !alert() &&
                                    !form().edit?.remember &&
                                    (!form().edit?.reaction ||
                                        !!form().edit?.reaction?.wake ||
                                        simpleResponse(form().edit))
                                }
                            >
                                <TextOption
                                    label="Instruction"
                                    help="What sedge should do when it fires, in your words."
                                    placeholder={
                                        officialKind(kind().name)?.example ??
                                        'Tell me what changed and whether it needs me'
                                    }
                                    get={() => values()?.instruction ?? ''}
                                    set={(x) => set({ instruction: x })}
                                />
                            </If>
                        </If>
                        <If
                            when={
                                (!editing() || signalKind()) &&
                                (!alert() || values()?.agent !== 'main')
                            }
                        >
                            <AgentPicker />
                        </If>
                        <If when={signalKind() || rare().length > 0}>
                            <View
                                role="button"
                                onPress={() => more.set(!more())}
                                style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    alignSelf: 'flex-start',
                                    gap: S.sm,
                                    height: z(28),
                                }}
                            >
                                <Icon name={more() ? 'chevronDown' : 'chevronRight'} size={12} />
                                <Text style={{ fontSize: T.ui, color: C().fg2 }}>
                                    {more() ? 'Fewer settings' : 'More settings'}
                                </Text>
                            </View>
                        </If>
                        <If when={more() && !editing()}>
                            <Each of={rare()} key={(f: FieldInfo) => f.name}>
                                {(f) => <Field field={f()} />}
                            </Each>
                        </If>
                        <If when={more() && signalKind()}>
                            <SignalOptions />
                        </If>
                        <If when={!signalKind() && editing()}>
                            <Muted>
                                A channel's settings change by connecting it again: remove it and
                                add it with the new ones. You’ll need to pair it again.
                            </Muted>
                        </If>
                    </View>
                </Scroll>
            </If>
            <View style={{ padding: S.xl, paddingTop: S.md, gap: S.sm }}>
                <If when={error()}>
                    <Text style={{ fontSize: T.meta, color: DANGER, userSelect: 'text' }}>
                        {error() ?? ''}
                    </Text>
                </If>
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: S.sm }}>
                    <Button
                        disabled={saving()}
                        label={invite() ? 'Done' : 'Cancel'}
                        tone={invite() ? 'primary' : 'plain'}
                        onPress={() => closeForm()}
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
                                gaps().length ? `Still needed: ${gaps().join(' · ')}` : undefined
                            }
                            onPress={() => void submit()}
                        />
                    </If>
                </View>
            </View>
        </Popup>
    );
}

const query = signal('');
/** The highlighted row: a kind's place in the list, or the one after them, Custom. */
const at = signal(0);
/** A row's height: its name, and a line on what it does. */
const ROW = () => z(50);

/** The kind being installed before its form opens, and why it couldn't be. */
const adding = signal<string | null>(null);
const addError = signal('');

type Choice = KindChoice<KindInfo>;
/** Opens a kind's form. One that isn't here yet is installed first: you only said what you want. */
export async function chooseKind(choice: Choice, type: 'channel' | 'signal', search = '') {
    if (adding()) return;
    if (choice.name === 'imessage' && !isMac && !choice.kind)
        return showToast('iMessage requires a Mac.');
    if (choice.kind) return openAdd(choice.kind, search);
    kindChooser.set(type);
    adding.set(choice.name);
    addError.set('');
    const problem = await run(`Installing ${choice.title}`, [
        'install',
        '@sedge-hq/' + choice.package!,
    ]);
    adding.set(null);
    const kind = kinds().find(
        (k) =>
            k.type === type && k.name === choice.name && k.origin === '@sedge-hq/' + choice.package,
    );
    if (problem || !kind)
        return addError.set(`${choice.title} couldn't be installed: ${problem ?? 'try again.'}`);
    // Closed meanwhile: it's installed, and you went on to something else.
    if (kindChooser()) openAdd(kind, search);
}

function KindRow(props: {
    name: string;
    mark?: string;
    title: string;
    summary: string;
    index: number;
    onPress: () => void;
}) {
    return (
        <View
            role="button"
            onPress={props.onPress}
            onMouseEnter={() => at.set(props.index)}
            style={{
                height: ROW(),
                flexShrink: 0,
                flexDirection: 'row',
                alignItems: 'center',
                paddingHorizontal: S.md,
                borderRadius: R.sm,
                gap: S.md,
                backgroundColor: at() === props.index ? C().selected : 'transparent',
            }}
        >
            <If
                when={adding() === props.name}
                else={
                    <Image
                        src={markSource(props.mark ?? kindMark(props.name), C().fg)}
                        style={{ width: z(18), height: z(18), flexShrink: 0 }}
                    />
                }
            >
                <Sprout size={18} />
            </If>
            <View style={{ flex: 1, minWidth: 0, gap: z(2) }}>
                <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                    {props.title}
                </Text>
                <Text
                    style={{
                        fontSize: T.meta,
                        color: C().fg2,
                        numberOfLines: 1,
                        textOverflow: 'ellipsis',
                    }}
                >
                    {adding() === props.name
                        ? 'Installing… its settings open in a moment.'
                        : props.summary.replace(/^./, (c) => c.toUpperCase())}
                </Text>
            </View>
        </View>
    );
}

/**
 * New signal, New channel: every kind of that type, sedge's own whether installed or not and the ones
 * you added, to search and pick from; and Custom, which asks sedge to write one. ↑↓ (Page Up/Down, Home, End) move the highlight, Return picks it.
 */
export function KindChooser() {
    const type = () => kindChooser()!;
    query.set('');
    at.set(0);
    addError.set('');
    const all = () => kindChoices(type(), kinds());
    const found = () => {
        const choices = all();
        const text = query().trim();
        if (!text) return choices;
        const exact = searchConnectors(text, type())
            .map((k) => choices.find((c) => c.name === k.name))
            .filter((x): x is Choice => !!x);
        // Keep locally installed alternatives reachable. A loose match for an official
        // entry should never crowd out a task we recognised.
        const candidates = exact.length
            ? choices.filter((c) => {
                  const own = officialKind(c.name);
                  return !own || (c.kind?.origin && c.kind.origin !== '@sedge-hq/' + own.package);
              })
            : choices;
        return [
            ...new Set([
                ...exact,
                ...fuzzyFilter(candidates, text, (k) => [k.title, k.name, k.summary]),
            ]),
        ];
    };
    const custom = () => {
        const text = customRequest(type(), query());
        kindChooser.set(null);
        startChat(text);
    };
    const pick = () =>
        at() < found().length ? void chooseKind(found()[at()]!, type(), query()) : custom();
    // Room for the title, the search and Custom, and the window's edge below.
    const listHeight = () => Math.max(ROW() * 2, windowSize().height - z(90) - z(230));
    const list = listScroller(listHeight);
    const move = (to: number) => {
        at.set(Math.max(0, Math.min(found().length, to)));
        // Custom is under the list, always in view: the list shows its end then.
        const row = Math.min(at(), found().length - 1);
        if (row >= 0) list.show(row * ROW(), ROW());
    };
    bindKeys(
        {
            up: () => move(at() - 1),
            down: () => move(at() + 1),
            home: () => move(0),
            end: () => move(found().length),
            pageup: () => move(at() - list.rows(ROW())),
            pagedown: () => move(at() + list.rows(ROW())),
            enter: pick,
        },
        { when: 'always' },
    );
    return (
        <Popup
            label={`New ${type()}`}
            onClose={() => kindChooser.set(null)}
            width={520}
            top={90}
            style={{ padding: S.sm, gap: S.xs }}
        >
            <Text
                style={{
                    fontSize: T.title,
                    fontWeight: '600',
                    color: C().fg,
                    paddingHorizontal: S.md,
                    paddingTop: S.md,
                    paddingBottom: S.xs,
                }}
            >
                {`New ${type()}`}
            </Text>
            <Input
                autoFocus
                value={query()}
                onChange={({ value }) => (query.set(value), at.set(0), list.top())}
                submitBehavior="submit"
                accessibilityLabel={`Search the ${type()} kinds`}
                placeholder={
                    type() === 'channel'
                        ? 'Search messaging apps'
                        : 'Try “rain”, “price drop” or “calendar”'
                }
                style={{ ...inputStyle(), marginHorizontal: S.md, marginBottom: S.xs }}
            />
            <If when={found().length === 0}>
                <View style={{ paddingHorizontal: S.md, paddingVertical: S.sm }}>
                    <Muted>{`No ${type()} matches “${query().trim()}”. sedge can make one.`}</Muted>
                </View>
            </If>
            <Scroll
                ref={list.ref}
                onScroll={list.onScroll}
                style={{ maxHeight: listHeight(), flexShrink: 1 }}
            >
                <Each
                    of={found()}
                    key={(k: Choice) => k.name + '@' + (k.kind?.origin ?? k.package)}
                >
                    {(k, i) => (
                        <KindRow
                            name={k().name}
                            title={k().title}
                            summary={k().summary}
                            index={i()}
                            onPress={() => void chooseKind(k(), type(), query())}
                        />
                    )}
                </Each>
            </Scroll>
            <If when={addError()}>
                <Text
                    style={{
                        fontSize: T.meta,
                        color: DANGER,
                        userSelect: 'text',
                        paddingHorizontal: S.md,
                        paddingVertical: S.xs,
                    }}
                >
                    {addError()}
                </Text>
            </If>
            <View style={{ height: 1, flexShrink: 0, backgroundColor: C().border }} />
            <KindRow
                name="custom"
                mark="sparkle"
                title="Something else"
                summary={
                    query().trim()
                        ? `Ask sedge to make a ${type()} for "${query().trim()}"`
                        : `Ask sedge to make a ${type()} of your own`
                }
                index={found().length}
                onPress={custom}
            />
        </Popup>
    );
}
