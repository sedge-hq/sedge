// An agent's page: its purpose and today's usage against its own budget, then each of its own
// settings (model, thinking, triage model, workspace, permissions, limits, tools, MCP servers,
// notifications) showing the value in force: the agent's, or "uses sedge's" with sedge's value.
// A control saves with SaveAgent (a key left out stays, null clears it, back to sedge's); Reset
// clears one. The daemon's refusal (a model you're not signed in to, a relative workspace, a core
// tool denied) shows on the page.
import { effect, Scroll, signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import {
    budgetShare,
    CORE_TOOLS,
    DEFAULT_POLICY,
    describe,
    KNOWN_TOOLS,
    modeOf,
    numberOrNull,
    shown,
    toggled,
    usageWords,
    withKey,
    withSignalKey,
    type AgentSettings,
    type AllowDeny,
    type Kinds,
    type ListMode,
    type Policy,
} from '../agent-words';
import { pickModel, pickThinking, THINKING_WORDS } from '../pickers';
import {
    agents,
    daemon,
    failure,
    models,
    ownerOf,
    refresh,
    threadLabel,
    threads,
    inbox,
    type AgentInfo,
} from '../store';
import { screen } from '../shell';
import { C, R, S, SEDGE, T, z, DANGER, DANGER_DIM, DANGER_EDGE } from '../theme';
import { Button, Header, Muted } from '../ui';
import { emojiOf } from '../apps';
import { chooseLook } from '../look-sheet';
import { selected } from './conversations';
import { ApprovalChoice } from '../approval-choice';
import { agentStatus } from './agents-page';
import { Icon } from '../glyphs';
import { loadCli } from './connectors';
import { mcpList } from './mcp';
import { longPath, shortPaths } from '../config';
import { middle } from '../plain';
import { config, Group, loadConfig, Segmented, Switch, type Setting } from './settings';

/** The agent whose page shows. */
export const agentPage = signal<string | null>(null);
const problem = signal('');
const saving = signal(false);

export function openAgent(name: string) {
    agentPage.set(name);
    problem.set('');
    screen.set('agent');
}

const current = (): AgentInfo | undefined => agents().find((a) => a.name === agentPage());

/** Saves some of its settings; the rest stay. The daemon's refusal shows on the page. */
type AgentChange = Partial<AgentSettings> & { purpose?: string };
export const save = (change: AgentChange) => saveFor(current(), change);

async function saveFor(a: AgentInfo | undefined, change: AgentChange) {
    if (!a) return;
    saving.set(true);
    problem.set('');
    try {
        await daemon.call('SaveAgent', {
            name: a.name,
            purpose: change.purpose ?? a.purpose,
            connections: null,
            ...change,
        });
        await refresh();
    } catch (error) {
        problem.set(failure(error));
    } finally {
        saving.set(false);
    }
}

const modelName = (id: string | null | undefined) =>
    id
        ? (models()?.available.find((m) => m.id === id)?.name ?? id.split('/').pop()!)
        : 'pi’s default';
const policyWords: Record<Policy, string> = {
    allow: 'runs freely',
    ask: 'asks first',
    deny: 'never',
};

/** The controls a set value gets: what changes it, and Reset back to sedge's. */
function Own(props: { own: boolean; onReset: () => void; children: any }) {
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
            {props.children}
            <If when={props.own}>
                <Button label="Reset" onPress={props.onReset} />
            </If>
        </View>
    );
}

function NumberField(props: {
    value: () => number | undefined;
    placeholder: string;
    onSave: (n: number | null) => void;
}) {
    const text = signal(props.value() === undefined ? '' : String(props.value()));
    effect(() => text.set(props.value() === undefined ? '' : String(props.value())));
    const commit = () => {
        const n = numberOrNull(text());
        if (n === 'bad') problem.set('A limit is a number, 0 or more.');
        else if (n !== (props.value() ?? null)) props.onSave(n);
    };
    return (
        <Input
            value={text()}
            onChange={({ value }) => text.set(value)}
            onSubmit={commit}
            onBlur={commit}
            placeholder={props.placeholder}
            style={{
                width: z(110),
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
    );
}

/** An allow/deny list: everything, only some, or all but some, as toggles. */
function NameList(props: {
    names: () => string[];
    list: () => AllowDeny | null | undefined;
    onSave: (list: AllowDeny | null) => void;
    core?: string[];
}) {
    const mode = () => modeOf(props.list());
    const picked = (name: string) =>
        mode() === 'only'
            ? (props.list()?.allow ?? []).includes(name)
            : mode() === 'except'
              ? !(props.list()?.deny ?? []).includes(name)
              : true;
    return (
        <View style={{ gap: S.sm, paddingHorizontal: S.md, paddingBottom: S.md }}>
            <Segmented<ListMode>
                options={[
                    ['all', 'All'],
                    ['only', 'Only these'],
                    ['except', 'All but these'],
                ]}
                value={mode}
                onChange={(m) =>
                    props.onSave(m === 'all' ? null : m === 'only' ? { allow: [] } : { deny: [] })
                }
            />
            <If when={mode() !== 'all'}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: z(6) }}>
                    <Each of={props.names()}>
                        {(name) => {
                            const core = () => (props.core ?? []).includes(name());
                            return (
                                <View
                                    role="button"
                                    accessibilityLabel={name()}
                                    onPress={() =>
                                        !(core() && mode() === 'except') &&
                                        props.onSave(toggled(props.list(), mode(), name()))
                                    }
                                    style={{
                                        paddingHorizontal: z(8),
                                        height: z(24),
                                        justifyContent: 'center',
                                        borderRadius: R.round(z(24)),
                                        borderWidth: 1,
                                        borderColor: picked(name()) ? SEDGE : C().border,
                                        backgroundColor: picked(name())
                                            ? 'rgba(87,171,90,0.14)'
                                            : 'transparent',
                                        opacity: core() && mode() === 'except' ? 0.6 : 1,
                                    }}
                                >
                                    <Text
                                        style={{
                                            fontSize: T.meta,
                                            fontFamily: 'monospace',
                                            color: picked(name()) ? C().fg : C().fg2,
                                        }}
                                    >
                                        {core() ? `${name()} (always)` : name()}
                                    </Text>
                                </View>
                            );
                        }}
                    </Each>
                </View>
                <Muted>
                    {mode() === 'only'
                        ? 'Lit ones it may use; the rest are hidden from it and refused by name.'
                        : 'Lit ones it may use; press one to take it away.'}
                </Muted>
            </If>
        </View>
    );
}

function rows(a: AgentInfo): Record<string, Setting[]> {
    // Menus can finish after the user has changed tabs. Save to the agent that opened them.
    const save = (change: AgentChange) => saveFor(a, change);
    const cfg = config();
    const row = (group: string, title: string, detail: string, control?: () => any): Setting => ({
        section: 'Agent',
        group,
        title,
        detail,
        control,
    });
    const model = shown(a.model, cfg.model as string | undefined);
    const thinking = shown(a.thinking, null as string | null);
    const triage = shown(a.triageModel, (cfg.triageModel as string | undefined) ?? null);
    const workspace = shown(
        a.workspace,
        (cfg.workspace as string | undefined) ??
            (a.workspace ? null : a.folder) ??
            'sedge’s workspace',
    );
    const policy = (key: 'bash' | 'write' | 'mcp') =>
        shown(
            a.permissions?.[key],
            (cfg.permissions?.[key] as Policy | undefined) ?? DEFAULT_POLICY[key],
        );
    const signalPolicy = (key: 'bash' | 'write' | 'mcp') =>
        shown(
            a.permissions?.signals?.[key],
            (cfg.permissions?.signals?.[key] as Policy | undefined) ?? 'ask',
        );
    const limit = (key: 'runsPerHour' | 'subagents' | 'dailyTokens' | 'dailyCost') =>
        shown(a.limits?.[key], cfg.limits?.[key] as number | undefined);
    const note = shown(a.notifications?.enabled, cfg.notifications?.enabled !== false);
    const system = shown(
        a.notifications?.system,
        (cfg.notifications?.system as string | undefined) ?? 'auto',
    );
    const kind = (k: keyof Kinds) =>
        shown(a.notifications?.kinds?.[k], cfg.notifications?.kinds?.[k] !== false);
    const policyControl =
        (s: { own: boolean; value: Policy }, set: (p: Policy | null) => void) => () => (
            <Own own={s.own} onReset={() => set(null)}>
                <Segmented<Policy>
                    options={[
                        ['allow', 'Allow'],
                        ['ask', 'Ask'],
                        ['deny', 'Deny'],
                    ]}
                    value={() => s.value}
                    onChange={(p) => set(p)}
                />
            </Own>
        );
    const limitRow = (
        key: 'runsPerHour' | 'subagents' | 'dailyTokens' | 'dailyCost',
        title: string,
        words: (n: number) => string,
    ) => {
        const s = limit(key);
        return row(
            'Limits',
            title,
            s.value === undefined
                ? s.own
                    ? ''
                    : "uses sedge's (none)"
                : describe(s as { own: boolean; value: number }, words),
            () => (
                <Own
                    own={s.own}
                    onReset={() => void save({ limits: withKey(a.limits, key, null) })}
                >
                    <NumberField
                        value={() => (s.own ? s.value : undefined)}
                        placeholder={s.value === undefined ? 'none' : String(s.value)}
                        onSave={(n) => void save({ limits: withKey(a.limits, key, n) })}
                    />
                </Own>
            ),
        );
    };
    return {
        Models: [
            row('Models', 'Model', describe(model, modelName), () => (
                <Own own={model.own} onReset={() => void save({ model: null })}>
                    <Button
                        label={`${modelName(model.value)} ▾`}
                        onPress={() =>
                            pickModel(
                                (models()?.available ?? []).map((m) => m.id),
                                a.model ?? null,
                                (id) => void save({ model: id }),
                                true,
                            )
                        }
                    />
                </Own>
            )),
            row(
                'Models',
                'Thinking',
                thinking.own
                    ? (THINKING_WORDS[thinking.value!] ?? thinking.value!)
                    : "uses the model's (sedge's default)",
                () => (
                    <Own own={thinking.own} onReset={() => void save({ thinking: null })}>
                        <Button
                            label={`${(THINKING_WORDS[thinking.value ?? ''] ?? 'Default').split(':')[0]} ▾`}
                            onPress={() =>
                                pickThinking(
                                    a.thinking ?? null,
                                    (level) => void save({ thinking: level }),
                                )
                            }
                        />
                    </Own>
                ),
            ),
            row(
                'Models',
                'Triage model',
                `Sorts its signals' events and judges its goals. ${describe(triage, modelName)}.`,
                () => (
                    <Own own={triage.own} onReset={() => void save({ triageModel: null })}>
                        <Button
                            label={`${modelName(triage.value)} ▾`}
                            onPress={() =>
                                pickModel(
                                    (models()?.available ?? []).map((m) => m.id),
                                    a.triageModel ?? null,
                                    (id) => void save({ triageModel: id }),
                                    true,
                                )
                            }
                        />
                    </Own>
                ),
            ),
        ],
        Workspace: [
            row(
                'Workspace',
                'Where it works',
                shortPaths(
                    `${describe(workspace, (w) => w ?? '')}. Its runs that don't come from a terminal work in ${a.folder ?? workspace.value}.`,
                ),
                () => {
                    // Shown from ~ (as the terminal writes it), saved in full.
                    const text = signal(shortPaths(a.workspace ?? ''));
                    const commit = () => {
                        const v = longPath(text().trim());
                        if (v !== (a.workspace ?? '')) void save({ workspace: v || null });
                    };
                    return (
                        <Own own={workspace.own} onReset={() => void save({ workspace: null })}>
                            <Input
                                value={text()}
                                onChange={({ value }) => text.set(value)}
                                onSubmit={commit}
                                onBlur={commit}
                                placeholder={middle(
                                    shortPaths(workspace.value ?? '~/projects/…'),
                                    34,
                                )}
                                style={{
                                    width: z(260),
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
                        </Own>
                    );
                },
            ),
        ],
        Permissions: [
            {
                ...row(
                    'Permissions',
                    'Approvals',
                    a.permissions?.mode
                        ? 'This agent uses its own approval mode.'
                        : 'This agent follows the background default.',
                ),
                below: () => (
                    <View
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: S.sm,
                            flexWrap: 'wrap',
                        }}
                    >
                        <ApprovalChoice
                            scope="mode"
                            value={() => a.permissions?.mode ?? cfg.permissions?.mode ?? 'ask'}
                            change={(value) =>
                                void save({ permissions: withKey(a.permissions, 'mode', value) })
                            }
                        />
                        <If when={!!a.permissions?.mode}>
                            <Button
                                label="Use default"
                                onPress={() =>
                                    void save({ permissions: withKey(a.permissions, 'mode', null) })
                                }
                            />
                        </If>
                    </View>
                ),
            },
            ...(['bash', 'write', 'mcp'] as const).map((key) => {
                const s = policy(key);
                const title = { bash: 'Shell commands', write: 'Writing files', mcp: 'MCP tools' }[
                    key
                ];
                return row(
                    'Permissions',
                    title,
                    `When nobody's watching: ${describe(s, (p) => policyWords[p])}.`,
                    policyControl(
                        s,
                        (p) => void save({ permissions: withKey(a.permissions ?? null, key, p) }),
                    ),
                );
            }),
            ...(['bash', 'write', 'mcp'] as const).map((key) => {
                const s = signalPolicy(key);
                const title = {
                    bash: 'Shell, after outside content',
                    write: 'Writing, after outside content',
                    mcp: 'MCP, after outside content',
                }[key];
                return row(
                    'Permissions',
                    title,
                    `In runs a signal or a web page woke (the stricter applies): ${describe(s, (p) => policyWords[p])}.`,
                    policyControl(
                        s,
                        (p) => void save({ permissions: withSignalKey(a.permissions, key, p) }),
                    ),
                );
            }),
        ],
        Limits: [
            limitRow('runsPerHour', 'Runs an hour', (n) => `${n} an hour`),
            limitRow('subagents', 'Subagents at once', (n) => `${n} at once`),
            limitRow(
                'dailyTokens',
                'Tokens a day',
                (n) => `${n.toLocaleString('en-US')} a day, its own budget`,
            ),
            limitRow(
                'dailyCost',
                'Spend a day (USD)',
                (n) => `$${n.toFixed(2)} a day, its own budget`,
            ),
        ],
        Notifications: [
            row(
                'Notifications',
                'Notifications',
                describe(note, (v) => (v ? 'on' : 'off')),
                () => (
                    <Own
                        own={note.own}
                        onReset={() =>
                            void save({
                                notifications: withKey(a.notifications ?? null, 'enabled', null),
                            })
                        }
                    >
                        <Switch
                            on={() => note.value}
                            onChange={(v) =>
                                void save({
                                    notifications: withKey(a.notifications ?? null, 'enabled', v),
                                })
                            }
                        />
                    </Own>
                ),
            ),
            row(
                'Notifications',
                'Where they pop up',
                describe(
                    system,
                    (v) =>
                        ({ auto: 'automatic', always: 'from sedge', never: 'from this app' })[
                            v as 'auto'
                        ] ?? v,
                ),
                () => (
                    <Own
                        own={system.own}
                        onReset={() =>
                            void save({
                                notifications: withKey(a.notifications ?? null, 'system', null),
                            })
                        }
                    >
                        <Segmented
                            options={[
                                ['auto', 'Automatic'],
                                ['always', 'sedge'],
                                ['never', 'This app'],
                            ]}
                            value={() => system.value}
                            onChange={(v) =>
                                void save({
                                    notifications: withKey(a.notifications ?? null, 'system', v),
                                })
                            }
                        />
                    </Own>
                ),
            ),
            ...(
                [
                    ['approval', 'Approvals'],
                    ['message', 'Messages'],
                    ['finished', 'Finished work'],
                    ['goal', 'Goals'],
                    ['problem', 'Problems'],
                ] as Array<[keyof Kinds, string]>
            ).map(([k, title]) => {
                const s = kind(k);
                const setKind = (v: boolean | null) =>
                    void save({
                        notifications: withKey(
                            a.notifications ?? null,
                            'kinds',
                            withKey(a.notifications?.kinds ?? null, k, v),
                        ),
                    });
                return row(
                    'Notifications',
                    title,
                    k === 'approval'
                        ? `${describe(s, (v) => (v ? 'on' : 'off'))}. Held calls still reach this app when it's off.`
                        : describe(s, (v) => (v ? 'on' : 'off')),
                    () => (
                        <Own own={s.own} onReset={() => setKind(null)}>
                            <Switch on={() => s.value} onChange={(v) => setKind(v)} />
                        </Own>
                    ),
                );
            }),
        ],
    };
}

export function AgentPage() {
    effect(() => {
        if (daemon.status() === 'connected') {
            void loadConfig();
            if (!mcpList().length) void loadCli();
        }
    });
    const purpose = signal('');
    effect(() => purpose.set(current()?.purpose ?? ''));
    return (
        <View style={{ flex: 1 }}>
            <Header
                back={{ label: 'All agents', onPress: () => screen.set('agents') }}
                title={agentPage() === 'main' ? 'sedge' : (agentPage() ?? 'Agent')}
                summary={
                    current() ? `${agentStatus(current()!)} · ${current()!.purpose}` : undefined
                }
                glyph={emojiOf(current()?.icon ?? undefined)}
                glyphColor={current()?.color ?? undefined}
                icon="agent"
                onGlyph={() => agentPage() && chooseLook('agent', agentPage()!)}
            >
                <Button
                    label="Open conversation"
                    onPress={() => {
                        const name = agentPage();
                        if (!name) return;
                        selected.set(name === 'main' ? 'main' : `agent:${name}`);
                        screen.set('conversations');
                    }}
                />
            </Header>
            <If
                when={current()}
                else={
                    <Muted>
                        {agentPage() === 'main'
                            ? "sedge's own settings are in Settings."
                            : 'No such agent.'}
                    </Muted>
                }
            >
                <Scroll style={{ flex: 1 }}>
                    {() => {
                        const a = current()!;
                        const r = rows(a);
                        const share = budgetShare(a.today, a.limits);
                        const mcpNames = mcpList().map((m) => m.name);
                        return (
                            <View
                                style={{
                                    padding: S.xl,
                                    gap: S.lg,
                                    width: '100%',
                                    alignSelf: 'center',
                                }}
                            >
                                <AgentConversations name={a.name} />
                                <View style={{ gap: S.sm }}>
                                    <Text
                                        style={{
                                            fontSize: T.meta,
                                            fontWeight: '600',
                                            color: C().fg3,
                                        }}
                                    >
                                        Purpose
                                    </Text>
                                    <Input
                                        multiline
                                        value={purpose()}
                                        onChange={({ value }) => purpose.set(value)}
                                        onBlur={() =>
                                            purpose().trim() !== a.purpose &&
                                            void save({ purpose: purpose().trim() })
                                        }
                                        style={{
                                            minHeight: z(56),
                                            fontSize: T.ui,
                                            padding: S.sm,
                                            borderWidth: 1,
                                            borderColor: C().border,
                                            borderRadius: R.sm,
                                            color: C().fg,
                                            backgroundColor: C().raised,
                                        }}
                                    />
                                </View>
                                <View
                                    style={{
                                        gap: z(6),
                                        padding: S.md,
                                        borderRadius: R.md,
                                        borderWidth: 1,
                                        borderColor: C().border,
                                        backgroundColor: C().raised,
                                    }}
                                >
                                    <Text
                                        style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}
                                    >
                                        Today
                                    </Text>
                                    <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                                        {usageWords(a.today, a.limits)}
                                    </Text>
                                    <If when={share !== null}>
                                        <View
                                            style={{
                                                height: z(6),
                                                borderRadius: R.round(z(6)),
                                                backgroundColor: C().sunken,
                                                overflow: 'hidden',
                                            }}
                                        >
                                            <View
                                                style={{
                                                    width: `${Math.round((share ?? 0) * 100)}%`,
                                                    height: '100%',
                                                    backgroundColor:
                                                        (share ?? 0) >= 1
                                                            ? DANGER
                                                            : (share ?? 0) > 0.8
                                                              ? '#d29922'
                                                              : SEDGE,
                                                }}
                                            />
                                        </View>
                                        <Muted>
                                            {(share ?? 0) >= 1
                                                ? 'Its budget is spent: its automated work waits until tomorrow; your messages still go through.'
                                                : 'Its own budget, on top of sedge’s.'}
                                        </Muted>
                                    </If>
                                    <If when={share === null}>
                                        <Muted>No budget of its own: set one under Limits.</Muted>
                                    </If>
                                </View>
                                <If when={problem()}>
                                    <View
                                        style={{
                                            padding: S.sm + 2,
                                            borderRadius: R.sm,
                                            borderWidth: 1,
                                            borderColor: DANGER_EDGE,
                                            backgroundColor: DANGER_DIM,
                                        }}
                                    >
                                        <Text
                                            style={{
                                                fontSize: T.meta,
                                                color: DANGER,
                                                userSelect: 'text',
                                            }}
                                        >
                                            {problem()}
                                        </Text>
                                    </View>
                                </If>
                                <Group title="Models" items={() => r.Models!} />
                                <Group title="Workspace" items={() => r.Workspace!} />
                                <Group title="Permissions" items={() => r.Permissions!} />
                                <Group title="Limits" items={() => r.Limits!} />
                                <View style={{ gap: S.sm }}>
                                    <Text
                                        style={{
                                            fontSize: T.meta,
                                            fontWeight: '600',
                                            color: C().fg3,
                                            marginLeft: S.xs,
                                        }}
                                    >
                                        Tools
                                    </Text>
                                    <View
                                        style={{
                                            borderWidth: 1,
                                            borderColor: C().border,
                                            borderRadius: R.md,
                                            backgroundColor: C().raised,
                                            paddingTop: S.md,
                                        }}
                                    >
                                        <NameList
                                            names={() => KNOWN_TOOLS}
                                            core={CORE_TOOLS}
                                            list={() => a.tools}
                                            onSave={(list) => void save({ tools: list })}
                                        />
                                    </View>
                                </View>
                                <View style={{ gap: S.sm }}>
                                    <Text
                                        style={{
                                            fontSize: T.meta,
                                            fontWeight: '600',
                                            color: C().fg3,
                                            marginLeft: S.xs,
                                        }}
                                    >
                                        MCP servers
                                    </Text>
                                    <View
                                        style={{
                                            borderWidth: 1,
                                            borderColor: C().border,
                                            borderRadius: R.md,
                                            backgroundColor: C().raised,
                                            paddingTop: S.md,
                                        }}
                                    >
                                        <If
                                            when={mcpNames.length}
                                            else={
                                                <View style={{ padding: S.md }}>
                                                    <Muted>
                                                        No MCP servers yet: add them in Connectors.
                                                    </Muted>
                                                </View>
                                            }
                                        >
                                            <NameList
                                                names={() => mcpNames}
                                                list={() => a.mcp}
                                                onSave={(list) => void save({ mcp: list })}
                                            />
                                        </If>
                                    </View>
                                </View>
                                <Group title="Notifications" items={() => r.Notifications!} />
                                <If when={saving()}>
                                    <Muted>Saving…</Muted>
                                </If>
                            </View>
                        );
                    }}
                </Scroll>
            </If>
        </View>
    );
}

/** When a conversation last had something: its newest inbox item. */
const lastAt = (thread: string) =>
    Math.max(
        0,
        ...inbox()
            .filter((e) => e.thread === thread)
            .map((e) => e.createdAt),
    );
const when = (at: number) =>
    at
        ? new Date(at).toLocaleString([], {
              month: 'short',
              day: 'numeric',
              hour: 'numeric',
              minute: '2-digit',
          })
        : '';

/**
 * Its other conversations (its own is Open conversation, above): one row per signal, workflow or
 * subagent, the newest first, with how many runs it had. A row opens the newest; its chevron lists
 * each run, with when it was.
 */
function AgentConversations(props: { name: string }) {
    const base = () => (props.name === 'main' ? 'main' : `agent:${props.name}`);
    const opened = signal<string | null>(null);
    const groups = () => {
        const by = new Map<string, string[]>();
        for (const t of threads()) {
            if (t === base() || !t.includes('#') || ownerOf(t) !== props.name) continue;
            const label = threadLabel(t);
            by.set(label, [...(by.get(label) ?? []), t]);
        }
        return [...by.entries()]
            .map(([label, list]) => {
                const runs = list
                    .map((t) => ({ thread: t, at: lastAt(t) }))
                    .sort((a, b) => b.at - a.at);
                return { label, runs, sub: list[0]!.includes('#sub:') };
            })
            .sort((a, b) => b.runs[0]!.at - a.runs[0]!.at);
    };
    const go = (thread: string) => (selected.set(thread), screen.set('conversations'));
    const row = { flexDirection: 'row', alignItems: 'center', gap: S.sm, height: z(34) } as const;
    return (
        <If when={groups().length}>
            <View style={{ gap: S.xs }}>
                <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg3 }}>
                    Its signals' and subagents' conversations
                </Text>
                <View
                    style={{
                        borderWidth: 1,
                        borderColor: C().border,
                        borderRadius: R.md,
                        overflow: 'hidden',
                    }}
                >
                    <Each of={groups()} key={(g: ReturnType<typeof groups>[number]) => g.label}>
                        {(g, i) => (
                            <View style={{ borderTopWidth: i() ? 1 : 0, borderColor: C().border }}>
                                <View
                                    role="button"
                                    onPress={() => go(g().runs[0]!.thread)}
                                    hoverStyle={{ backgroundColor: C().hover }}
                                    style={{ ...row, paddingHorizontal: S.md }}
                                >
                                    <Icon
                                        name={g().sub ? 'thread' : 'signal'}
                                        size={13}
                                        color={C().fg2}
                                    />
                                    <Text
                                        style={{
                                            flex: 1,
                                            fontSize: T.ui,
                                            color: C().fg,
                                            numberOfLines: 1,
                                            textOverflow: 'ellipsis',
                                        }}
                                    >
                                        {g().label}
                                    </Text>
                                    <Text style={{ fontSize: T.meta, color: C().fg3 }}>
                                        {g().runs.length > 1
                                            ? `${g().runs.length} runs · ${when(g().runs[0]!.at)}`
                                            : when(g().runs[0]!.at)}
                                    </Text>
                                    <If when={g().runs.length > 1}>
                                        <View
                                            role="button"
                                            accessibilityLabel="Each run"
                                            onPress={() =>
                                                opened.set(
                                                    opened() === g().label ? null : g().label,
                                                )
                                            }
                                            style={{ padding: z(4) }}
                                        >
                                            <Icon
                                                name={
                                                    opened() === g().label
                                                        ? 'chevronDown'
                                                        : 'chevronRight'
                                                }
                                                size={11}
                                                color={C().fg3}
                                            />
                                        </View>
                                    </If>
                                </View>
                                <If when={opened() === g().label}>
                                    <Each of={g().runs}>
                                        {(r) => (
                                            <View
                                                role="button"
                                                onPress={() => go(r().thread)}
                                                hoverStyle={{ backgroundColor: C().hover }}
                                                style={{
                                                    ...row,
                                                    height: z(28),
                                                    paddingLeft: S.md + z(21),
                                                    paddingRight: S.md,
                                                }}
                                            >
                                                <Text
                                                    style={{
                                                        fontSize: T.meta,
                                                        color: C().fg2,
                                                    }}
                                                >
                                                    {when(r().at) || 'Run'}
                                                </Text>
                                            </View>
                                        )}
                                    </Each>
                                </If>
                            </View>
                        )}
                    </Each>
                </View>
            </View>
        </If>
    );
}
