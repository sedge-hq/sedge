// Every editable setting of config.json, grouped as docs/configuration.md groups them, each with
// its description from the docs and a control that fits it. Reads with ReadConfig, saves the
// changed keys as one JSON Merge Patch with UpdateConfig (the daemon validates it), and offers a
// restart when a change needs one. Connections, agents and accounts have their own places; no
// secret is ever shown here.
import { effect, Scroll, signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import { pickModel, pickThinking, THINKING_LEVELS } from '../pickers';
import { daemon, models, refreshSettings } from '../store';
import { C, R, S, SEDGE, T, z, DANGER } from '../theme';
import { Button, Card, Header, Muted } from '../ui';

type Config = Record<string, any>;
const loaded = signal<{ config: Config; editable: string[]; onRestart: string[] } | null>(null);
/** The edits not saved yet, as a merge patch: `null` clears a setting. */
const patch = signal<Config>({});
const message = signal<{ text: string; tone: 'ok' | 'error' } | null>(null);
const restartNeeded = signal<string[]>([]);

async function load() {
    loaded.set(await daemon.call('ReadConfig'));
    patch.set({});
    void refreshSettings();
}

/** A value with the edits applied: `path` like "limits.dailyCost". */
function get(path: string): any {
    const walk = (o: any) => path.split('.').reduce((v, k) => (v == null ? undefined : v[k]), o);
    const edited = walk(patch());
    return edited !== undefined ? (edited === null ? undefined : edited) : walk(loaded()?.config);
}

function set(path: string, value: any) {
    const keys = path.split('.');
    const next = JSON.parse(JSON.stringify(patch())) as Config;
    let at = next;
    for (const k of keys.slice(0, -1))
        at = at[k] = typeof at[k] === 'object' && at[k] !== null ? at[k] : {};
    at[keys.at(-1)!] = value === '' || value === undefined ? null : value;
    patch.set(next);
    message.set(null);
}

async function save() {
    try {
        const { restart } = await daemon.call<{ restart: string[] }>('UpdateConfig', {
            changes: patch(),
        });
        restartNeeded.set(restart);
        message.set({
            text: restart.length
                ? `Saved. ${restart.join(', ')} take effect after a restart.`
                : 'Saved.',
            tone: 'ok',
        });
        await load();
    } catch (e) {
        // The daemon says what's wrong in words (AgentError's message).
        const text = String(e).replace(/^Error: /, '');
        const m = /"message":"([^"]+)"/.exec(text);
        message.set({ text: m ? m[1]! : "Couldn't save that.", tone: 'error' });
    }
}

function Field(props: { label: string; help: string; children: any }) {
    return (
        <View
            style={{
                flexDirection: 'row',
                gap: S.lg,
                paddingVertical: S.sm,
                borderTopWidth: 1,
                borderColor: C().border,
            }}
        >
            <View style={{ width: z(220), gap: z(2) }}>
                <Text style={{ fontSize: T.ui, color: C().fg }}>{props.label}</Text>
                <Text style={{ fontSize: T.meta, color: C().fg3, lineHeight: z(15) }}>
                    {props.help}
                </Text>
            </View>
            <View
                style={{
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: S.sm,
                    flexWrap: 'wrap',
                }}
            >
                {props.children}
            </View>
        </View>
    );
}

function ModelField(props: { path: string; label: string; help: string }) {
    const value = () => get(props.path) as string | undefined;
    const id = () => value()?.replace(new RegExp(`:(${THINKING_LEVELS.join('|')})$`), '');
    const level = () => (value() && value() !== id() ? value()!.slice(id()!.length + 1) : null);
    const name = () =>
        id() ? (models()?.available.find((m) => m.id === id())?.name ?? id()) : 'Default';
    return (
        <Field label={props.label} help={props.help}>
            <Button
                label={`${name()} ▾`}
                onPress={() =>
                    pickModel(
                        (models()?.available ?? []).map((m) => m.id),
                        id() ?? null,
                        (m) => set(props.path, m ? `${m}${level() ? `:${level()}` : ''}` : null),
                        true,
                    )
                }
            />
            <If when={props.path === 'model'}>
                <Button
                    label={`Thinking: ${level() ?? 'default'} ▾`}
                    onPress={() =>
                        id() && pickThinking(level(), (l) => set(props.path, `${id()}:${l}`))
                    }
                />
            </If>
        </Field>
    );
}

function NumberField(props: { path: string; label: string; help: string; unit?: string }) {
    return (
        <Field label={props.label} help={props.help}>
            <Input
                value={get(props.path) === undefined ? '' : String(get(props.path))}
                onChange={({ value }) =>
                    set(
                        props.path,
                        value.trim() === ''
                            ? null
                            : Number.isFinite(Number(value))
                              ? Number(value)
                              : value,
                    )
                }
                keyboardType="decimal-pad"
                placeholder="No limit"
                style={{
                    width: z(120),
                    fontSize: T.ui,
                    paddingHorizontal: S.sm,
                    height: z(28),
                    borderWidth: 1,
                    borderColor: C().border,
                    borderRadius: R.sm,
                    color: C().fg,
                    backgroundColor: C().sunken,
                    placeholderColor: C().fg3,
                }}
            />
            <If when={props.unit}>
                <Muted>{props.unit!}</Muted>
            </If>
            <If when={get(props.path) !== undefined && !Number.isFinite(Number(get(props.path)))}>
                <Text style={{ fontSize: T.meta, color: DANGER }}>Enter a number</Text>
            </If>
        </Field>
    );
}

function Choice(props: {
    path: string;
    label: string;
    help: string;
    options: string[];
    fallback: string;
}) {
    return (
        <Field label={props.label} help={props.help}>
            {props.options.map((o) => (
                <Button
                    label={o}
                    tone={(get(props.path) ?? props.fallback) === o ? 'primary' : 'plain'}
                    onPress={() =>
                        set(
                            props.path,
                            o === props.fallback && get(props.path) === undefined ? null : o,
                        )
                    }
                />
            ))}
        </Field>
    );
}

function Toggle(props: { path: string; label: string; help: string; fallback: boolean }) {
    const on = () => (get(props.path) ?? props.fallback) as boolean;
    return (
        <Field label={props.label} help={props.help}>
            <View
                role="switch"
                onPress={() => set(props.path, !on())}
                style={{
                    width: z(36),
                    height: z(20),
                    borderRadius: R.round(z(20)),
                    padding: z(2),
                    backgroundColor: on() ? SEDGE : C().selected,
                    alignItems: on() ? 'flex-end' : 'flex-start',
                }}
            >
                <View
                    style={{
                        width: z(16),
                        height: z(16),
                        borderRadius: R.round(z(16)),
                        backgroundColor: '#fff',
                    }}
                />
            </View>
            <Muted>{on() ? 'On' : 'Off'}</Muted>
        </Field>
    );
}

function ListField(props: { path: string; label: string; help: string; placeholder: string }) {
    const text = () => ((get(props.path) as string[] | undefined) ?? []).join('\n');
    return (
        <Field label={props.label} help={props.help}>
            <Input
                multiline
                value={text()}
                onChange={({ value }) =>
                    set(
                        props.path,
                        value
                            .split('\n')
                            .map((l) => l.trim())
                            .filter(Boolean),
                    )
                }
                placeholder={props.placeholder}
                style={{
                    flex: 1,
                    minWidth: z(240),
                    height: z(64),
                    fontSize: T.ui,
                    padding: S.sm,
                    borderWidth: 1,
                    borderColor: C().border,
                    borderRadius: R.sm,
                    color: C().fg,
                    backgroundColor: C().sunken,
                    placeholderColor: C().fg3,
                }}
            />
        </Field>
    );
}

function TextField(props: { path: string; label: string; help: string; placeholder: string }) {
    return (
        <Field label={props.label} help={props.help}>
            <Input
                value={get(props.path) ?? ''}
                onChange={({ value }) => set(props.path, value)}
                placeholder={props.placeholder}
                style={{
                    flex: 1,
                    minWidth: z(240),
                    fontSize: T.ui,
                    paddingHorizontal: S.sm,
                    height: z(28),
                    borderWidth: 1,
                    borderColor: C().border,
                    borderRadius: R.sm,
                    color: C().fg,
                    backgroundColor: C().sunken,
                    placeholderColor: C().fg3,
                }}
            />
        </Field>
    );
}

const POLICY = ['allow', 'ask', 'deny'];

export function Configuration() {
    effect(() => {
        if (daemon.status() === 'connected')
            void load().catch((e) => message.set({ text: String(e), tone: 'error' }));
    });
    const dirty = () => Object.keys(patch()).length > 0;
    return (
        <View style={{ flex: 1 }}>
            <Header title="Configuration">
                <If when={message()}>
                    <Text
                        style={{
                            fontSize: T.meta,
                            color: message()?.tone === 'error' ? DANGER : C().fg2,
                            numberOfLines: 1,
                            textOverflow: 'ellipsis',
                            flexShrink: 1,
                        }}
                    >
                        {message()?.text ?? ''}
                    </Text>
                </If>
                <If when={restartNeeded().length > 0}>
                    <Button
                        label="Restart sedge to apply"
                        onPress={() =>
                            void daemon
                                .call('Shutdown', { restart: true })
                                .then(() => restartNeeded.set([]))
                        }
                    />
                </If>
                <Button
                    label="Revert"
                    disabled={!dirty()}
                    onPress={() => (patch.set({}), message.set(null))}
                />
                <Button
                    label="Save"
                    tone="primary"
                    disabled={!dirty()}
                    onPress={() => void save()}
                />
            </Header>
            <Scroll style={{ flex: 1 }}>
                <View style={{ alignItems: 'center', padding: S.xl }}>
                    <View style={{ width: '100%', gap: S.lg }}>
                        <Card title="Models">
                            <ModelField
                                path="model"
                                label="Default model"
                                help="The model the daemon's runs use, with a thinking level."
                            />
                            <ModelField
                                path="triageModel"
                                label="Triage model"
                                help="Triages signals with triage on."
                            />
                            <ModelField
                                path="titleModel"
                                label="Title model"
                                help="Names chats from their first message."
                            />
                            <Muted>
                                Agents and connections choose their own models in Settings.
                            </Muted>
                        </Card>
                        <Card title="Limits">
                            <NumberField
                                path="limits.runsPerHour"
                                label="Runs per hour"
                                help="For each agent with its subagents."
                            />
                            <NumberField
                                path="limits.dailyTokens"
                                label="Tokens per day"
                                help="Across all agents today, triage included."
                            />
                            <NumberField
                                path="limits.dailyCost"
                                label="Money per day"
                                help="At the models' listed prices."
                                unit="USD"
                            />
                            <NumberField
                                path="limits.subagents"
                                label="Subagents at once"
                                help="That one agent can have working."
                            />
                        </Card>
                        <Card title="Permissions">
                            <Choice
                                path="permissions.bash"
                                label="Shell commands"
                                help="In runs nobody watches."
                                options={POLICY}
                                fallback="ask"
                            />
                            <Choice
                                path="permissions.write"
                                label="File writes"
                                help="Writes and edits in runs nobody watches."
                                options={POLICY}
                                fallback="allow"
                            />
                            <Choice
                                path="permissions.mcp"
                                label="MCP and other tools"
                                help="In runs nobody watches."
                                options={POLICY}
                                fallback="ask"
                            />
                            <Choice
                                path="permissions.signals.bash"
                                label="Shell, woken by a signal"
                                help="Runs woken by outside content; the stricter rule applies."
                                options={POLICY}
                                fallback="ask"
                            />
                            <Choice
                                path="permissions.signals.write"
                                label="Writes, woken by a signal"
                                help="The same, for file writes."
                                options={POLICY}
                                fallback="ask"
                            />
                            <Choice
                                path="permissions.signals.mcp"
                                label="Tools, woken by a signal"
                                help="The same, for MCP and other tools."
                                options={POLICY}
                                fallback="ask"
                            />
                        </Card>
                        <Card title="Sandbox">
                            <Toggle
                                path="sandbox.enabled"
                                label="Run commands in the sandbox"
                                help="The operating system's sandbox for the daemon's commands."
                                fallback={false}
                            />
                            <Toggle
                                path="sandbox.network"
                                label="Network inside the sandbox"
                                help="Whether commands may connect anywhere."
                                fallback={true}
                            />
                            <ListField
                                path="sandbox.writable"
                                label="Also writable"
                                help="More folders it may write to, one per line."
                                placeholder="~/Projects"
                            />
                            <ListField
                                path="sandbox.hidden"
                                label="Hidden"
                                help="Files and folders nothing in it may read, one per line."
                                placeholder="~/.ssh"
                            />
                        </Card>
                        <Card title="Everything else">
                            <Toggle
                                path="dreaming"
                                label="Dreaming"
                                help="The nightly review that keeps memory accurate."
                                fallback={true}
                            />
                            <TextField
                                path="workspace"
                                label="Workspace"
                                help="Where unwatched runs work. Takes effect after a restart."
                                placeholder="~/.sedge/workspace"
                            />
                            <ListField
                                path="piExtensions"
                                label="Extensions"
                                help="Extensions to load in the daemon's runs, by name or package, one per line."
                                placeholder="@scope/extension"
                            />
                        </Card>
                    </View>
                </View>
            </Scroll>
        </View>
    );
}
