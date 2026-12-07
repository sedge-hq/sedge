// The daemon's conversations (sedge itself, agents, signals' own threads, subagents), in the same
// chat look as Chat: the user's messages as bubbles, replies as Markdown, events as compact
// cards, hover actions, and the same composer. Messages go in through the daemon's `Post` RPC;
// the model and thinking chips set that agent's or connection's model (`SetModel`). Rewind and
// branch are hidden here: the daemon has no RPC to fork or rewind a thread.
import { Clipboard, effect, Scroll, signal, Text, View, type ScrollRef } from 'nsh';
import { TextView } from 'nsh/base';
import { Menu } from 'nsh/desktop';
import { chooseOption } from '../modelpicker';
import { bindDraft } from '../drafts';
import { problemWith, readDropped, splitSent, toPost, type Attachment } from '../attachments';
import { AttachmentChip } from './chat';
import { showToast } from '../chatmeta';
import { ApprovalList } from '../approvals';
import { openAgent } from './agent';
import { clock, relative } from '../chats';
import { Icon, type IconName } from '../glyphs';
import { pickModel, pickThinking, THINKING_LEVELS } from '../pickers';
import {
    agents,
    approvals,
    connections,
    daemon,
    inbox,
    models,
    outbox,
    ownerOf,
    refresh,
    refreshSettings,
    threadLabel,
    type InboxEntry,
    renameThread,
} from '../store';
import { emojiOf } from '../apps';
import { chooseLook } from '../look-sheet';

/** The agent a conversation is with (sedge for its own), for its emoji and colour. */
const agentOf = (thread: string) => agents().find((a) => a.name === ownerOf(thread));
import { screen } from '../shell';
import { C, R, S, SEDGE, T, z, DANGER } from '../theme';
import { Button, Chip, Composer, Header, IconButton, Suggestions, tip } from '../ui';
import { suggestionsFor } from '../suggestions';
import { words } from '../prefs';

export const selected = signal('main');
const COLUMN = 760;

type Line =
    | { kind: 'user'; id: string; at: number; text: string; source: string }
    | {
          kind: 'event';
          id: string;
          at: number;
          icon: IconName;
          title: string;
          body: string;
          detail?: string;
      }
    | { kind: 'reply'; id: string; at: number; text: string; failed?: boolean }
    | { kind: 'working'; id: string; at: number };

const SIGNAL =
    /^The signal "([^"]+)" fired\. What the user wants done when it does: ([\s\S]*?)\n\nWhat happened[^\n]*\n<signal name="[^"]+">\n?([\s\S]*?)\n?<\/signal>/;

/** What an inbox entry was, for people: the user's words, or an event of some kind. */
function inLine(e: InboxEntry): Line {
    const at = e.createdAt;
    const id = `${e.id}:in`;
    const signal = SIGNAL.exec(e.prompt);
    if (signal)
        return {
            kind: 'event',
            id,
            at,
            icon: 'signal',
            title: `${signal[1]} fired`,
            body: signal[3]!.trim(),
            detail: `Instruction: ${signal[2]!.trim()}`,
        };
    if (e.source.startsWith('subagent:'))
        return {
            kind: 'event',
            id,
            at,
            icon: 'thread',
            title: 'Subagent answered',
            body: e.prompt.replace(/^Subagent \w+ answered:\s*/, ''),
        };
    if (e.source === 'approval')
        return {
            kind: 'event',
            id,
            at,
            icon: 'check',
            title: /approved/.test(e.prompt) ? 'You approved' : 'You denied',
            body: (/\(([^)]*)\)/.exec(e.prompt)?.[1] ?? e.prompt).trim(),
        };
    if (e.source.startsWith('agent:'))
        return {
            kind: 'event',
            id,
            at,
            icon: 'agent',
            title: `Task from ${threadLabel(e.source)}`,
            body: e.prompt,
        };
    if (['timer', 'goal', 'dream', 'background'].some((s) => e.source.startsWith(s)))
        return { kind: 'event', id, at, icon: 'retry', title: e.source, body: e.prompt };
    if (connections().some((c) => c.name === e.source && c.type === 'signal'))
        return {
            kind: 'event',
            id,
            at,
            icon: 'signal',
            title: `${e.source} fired`,
            body: e.prompt,
        };
    return { kind: 'user', id, at, text: e.prompt, source: e.source };
}

function linesOf(thread: string): Line[] {
    const lines: Line[] = [];
    for (const e of inbox().filter((e) => e.thread === thread)) {
        lines.push(inLine(e));
        if (e.result || e.error)
            lines.push({
                kind: 'reply',
                id: `${e.id}:out`,
                at: e.finishedAt ?? e.createdAt,
                text: e.error ?? e.result ?? '',
                failed: !!e.error,
            });
        else if (e.status === 'pending' || e.status === 'running')
            lines.push({ kind: 'working', id: `${e.id}:wait`, at: e.createdAt });
    }
    for (const m of outbox().filter((m) => m.thread === thread && m.kind === 'approval'))
        lines.push({
            kind: 'event',
            id: m.id,
            at: m.createdAt,
            icon: 'terminal',
            title: 'Asked for your approval',
            body: m.text.replace(/^Sedge wants to run:\s*/, ''),
        });
    return lines.sort((a, b) => a.at - b.at).slice(-80);
}

const tick = signal(0);
setInterval(() => tick.set((tick() + 1) % 3), 380);

function LineView(props: { line: () => Line }) {
    const kind = props.line().kind;
    const l = () => props.line() as Line & Record<string, any>;
    const hover = signal(false);
    const open = signal(false);
    const copy = () => void Clipboard.writeText(String(l().text ?? l().body ?? ''));
    const hoverable = {
        onMouseEnter: () => hover.set(true),
        onMouseLeave: () => hover.set(false),
        onContextMenu: (e: { pagePosition: { x: number; y: number } }) =>
            void Menu.popup([{ label: 'Copy', onSelect: copy }], e.pagePosition),
    };
    const actions = (align: 'flex-start' | 'flex-end') => (
        <View
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: z(2),
                alignSelf: align,
                height: z(28),
                opacity: hover() ? 1 : 0,
                marginLeft: align === 'flex-start' ? -6 : 0,
            }}
        >
            <View tooltip={tip('Copy')}>
                <IconButton name="copy" label="Copy" size={15} onPress={copy} />
            </View>
            <Text style={{ fontSize: T.meta, color: C().fg3, marginLeft: S.xs }}>
                {relative(l().at, clock())}
            </Text>
        </View>
    );
    switch (kind) {
        case 'user':
            return (
                <View {...hoverable} style={{ alignItems: 'flex-end', gap: z(2), marginTop: S.sm }}>
                    <If
                        when={[...(sentFiles()[l().id] ?? []), ...splitSent(l().text).files].length}
                    >
                        <View
                            style={{
                                flexDirection: 'row',
                                flexWrap: 'wrap',
                                gap: S.xs,
                                justifyContent: 'flex-end',
                                maxWidth: '82%',
                            }}
                        >
                            <Each
                                of={[...(sentFiles()[l().id] ?? []), ...splitSent(l().text).files]}
                            >
                                {(f) => (
                                    <View
                                        style={{
                                            flexDirection: 'row',
                                            alignItems: 'center',
                                            gap: S.xs,
                                            height: z(26),
                                            paddingHorizontal: S.sm,
                                            borderRadius: R.md,
                                            borderWidth: 1,
                                            borderColor: C().border,
                                            backgroundColor: C().raised,
                                        }}
                                    >
                                        <Icon name="file" size={12} color={C().fg2} />
                                        <Text style={{ fontSize: T.meta, color: C().fg }}>
                                            {f()}
                                        </Text>
                                    </View>
                                )}
                            </Each>
                        </View>
                    </If>
                    <If when={splitSent(l().text).text}>
                        <View
                            style={{
                                maxWidth: '82%',
                                backgroundColor: SEDGE,
                                borderRadius: R.lg,
                                paddingHorizontal: S.lg,
                                paddingVertical: S.sm + 2,
                            }}
                        >
                            <Text
                                style={{
                                    color: C().onAccent,
                                    fontSize: T.body,
                                    lineHeight: z(21),
                                    userSelect: 'text',
                                }}
                            >
                                {splitSent(l().text).text}
                            </Text>
                        </View>
                    </If>
                    {actions('flex-end')}
                </View>
            );
        case 'event':
            return (
                <View
                    {...hoverable}
                    style={{
                        borderWidth: 1,
                        borderColor: C().border,
                        borderRadius: R.md,
                        backgroundColor: C().raised,
                        paddingHorizontal: S.md,
                        paddingVertical: S.sm + 2,
                        gap: S.xs + 2,
                    }}
                >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                        <Icon name={l().icon} size={14} color={SEDGE} />
                        <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                            {l().title}
                        </Text>
                        <Text style={{ fontSize: T.meta, color: C().fg3, flex: 1 }}>
                            {relative(l().at, clock())}
                        </Text>
                        <If when={l().detail}>
                            <View role="button" onPress={() => open.set(!open())}>
                                <Icon
                                    name={open() ? 'chevronDown' : 'chevronRight'}
                                    size={12}
                                    color={C().fg3}
                                />
                            </View>
                        </If>
                    </View>
                    <Text
                        style={{
                            fontSize: T.ui,
                            color: C().fg2,
                            lineHeight: z(19),
                            userSelect: 'text',
                        }}
                    >
                        {l().body}
                    </Text>
                    <If when={open() && l().detail}>
                        <Text
                            style={{
                                fontSize: T.meta,
                                color: C().fg3,
                                lineHeight: z(17),
                                userSelect: 'text',
                            }}
                        >
                            {l().detail}
                        </Text>
                    </If>
                </View>
            );
        case 'reply':
            return (
                <View {...hoverable} style={{ gap: S.xs }}>
                    <If
                        when={!l().failed}
                        else={<Text style={{ fontSize: T.body, color: DANGER }}>{l().text}</Text>}
                    >
                        <TextView
                            markdown={l().text}
                            selectable
                            codeBlockActions={[{ id: 'copy', label: 'Copy code' }]}
                            styles={{
                                root: { fontSize: T.body, lineHeight: z(23), color: C().fg },
                            }}
                        />
                    </If>
                    {actions('flex-start')}
                </View>
            );
        case 'working':
            return (
                <View
                    style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm, height: z(28) }}
                >
                    <View style={{ flexDirection: 'row', gap: z(4) }}>
                        {[0, 1, 2].map((i) => (
                            <View
                                style={{
                                    width: z(6),
                                    height: z(6),
                                    borderRadius: R.round(z(6)),
                                    backgroundColor: C().fg2,
                                    opacity: tick() === i ? 0.95 : 0.3,
                                }}
                            />
                        ))}
                    </View>
                    <Text style={{ fontSize: T.ui, color: C().fg3 }}>Working</Text>
                </View>
            );
    }
}

/** The calls this conversation is waiting on you for, answerable in place. */
function Approvals(props: { thread: string }) {
    const mine = () => approvals().filter((a) => a.thread === props.thread);
    return (
        <If when={mine().length > 0}>
            <View style={{ alignItems: 'center', paddingHorizontal: S.xl, paddingBottom: S.sm }}>
                <View style={{ width: '100%', maxWidth: COLUMN }}>
                    <ApprovalList items={mine} />
                </View>
            </View>
        </If>
    );
}

/** The model setting of the agent or connection a thread belongs to (Models / SetModel). */
function modelTarget(thread: string): {
    agent: string | null;
    connection: string | null;
    label: string;
} {
    const signal = /#signal:([^#]+)/.exec(thread)?.[1];
    if (signal) return { agent: null, connection: signal, label: signal };
    const agent = ownerOf(thread);
    return agent === 'main'
        ? { agent: null, connection: null, label: 'sedge' }
        : { agent, connection: null, label: agent };
}

function settingOf(thread: string) {
    const t = modelTarget(thread);
    const m = models();
    return (
        (t.connection ? m?.connections[t.connection] : t.agent ? m?.agents[t.agent] : m?.daemon) ??
        m?.daemon ??
        null
    );
}

const split = (setting: string | null) => {
    if (!setting) return { id: null as string | null, level: null as string | null };
    const at = setting.lastIndexOf(':');
    const level = at > 0 ? setting.slice(at + 1) : '';
    return THINKING_LEVELS.includes(level)
        ? { id: setting.slice(0, at), level }
        : { id: setting, level: null };
};

const friendly = (id: string | null) =>
    id
        ? (models()?.available.find((m) => m.id === id)?.name ?? id.split('/').pop()!)
        : 'Default model';

async function setModel(thread: string, model: string | null) {
    const { agent, connection } = modelTarget(thread);
    await daemon.call('SetModel', { agent, connection, model });
    await refreshSettings();
}

/** Posts into any of the daemon's conversations (the `Post` RPC); the reply arrives with Watch. */
/** Files sent with a message this session, by inbox id (the Inbox RPC doesn't list them). */
export const sentFiles = signal<Record<string, string[]>>({});
export async function post(
    thread: string,
    text: string,
    files: Array<{ type: string; data: string; name?: string }> = [],
) {
    const { id } = await daemon.call<{ id: string }>('Post', {
        thread,
        text,
        ...(files.length ? { files } : {}),
    });
    if (files.length) sentFiles.set({ ...sentFiles(), [id]: files.map((f) => f.name ?? f.type) });
    await refresh();
}

const permissions = signal<Record<string, unknown> | null>(null);
/** The shell permission with what each choice does (UpdateConfig `permissions.bash`). */
export function choosePermission() {
    chooseOption(
        'When sedge wants to run a shell command',
        [
            {
                value: 'ask',
                label: 'Ask first',
                detail: 'The command waits until you approve it here or on a paired channel.',
            },
            {
                value: 'allow',
                label: 'Run freely',
                detail: 'Commands run without asking. Fine for a trusted folder; risky elsewhere.',
            },
            {
                value: 'deny',
                label: 'No shell',
                detail: "Runs nobody is watching can't use the shell at all.",
            },
        ],
        (permissions()?.bash as string) ?? 'ask',
        (v) =>
            void daemon
                .call('UpdateConfig', { changes: { permissions: { bash: v } } })
                .then(() => permissions.set({ ...permissions(), bash: v }))
                .catch((e) => daemon.error.set(String(e))),
    );
}

/** The box's text, kept per thread (drafts.ts). */
const convDraft = signal('');
const convCaret = { at: 0, restore: signal<number | null>(null) };
/** Images and PDFs going with the next message (Post `files`), kept with the draft. */
const convAttachments = signal<Attachment[]>([]);
bindDraft(() => `thread:${selected()}`, convDraft, convCaret, convAttachments);

export function Conversations() {
    void daemon.call<{ config: { permissions?: Record<string, unknown> } }>('ReadConfig').then(
        (r) => permissions.set(r.config.permissions ?? {}),
        () => undefined,
    );
    const draft = convDraft;
    const error = signal('');
    const scroll: { ref?: ScrollRef } = {};
    effect(() => {
        linesOf(selected());
        setTimeout(() => scroll.ref?.scrollTo({ y: 1e7 }), 0);
    });
    void refreshSettings();
    const send = (text: string) => {
        const trimmed = text.trim();
        const atts = convAttachments().filter((a) => a.kind !== 'unsupported');
        if (!trimmed && !atts.length) return;
        const message = toPost(trimmed, atts);
        draft.set('');
        convAttachments.set([]);
        error.set('');
        post(selected(), message.text, message.files).catch(
            (e) => (
                console.warn(`post: ${String(e)}`),
                error.set(
                    /"message":"([^"]+)"/.exec(String(e))?.[1] ??
                        "Couldn't send that. Is sedge running?",
                )
            ),
        );
    };
    const add = (list: Attachment[]) => {
        convAttachments.set([...convAttachments(), ...list]);
        const p = problemWith(convAttachments());
        if (p) showToast(p);
    };
    const setting = () => split(settingOf(selected()));
    /** The agent at a glance: model, thinking, what it may do unwatched, what it handles. */
    const summary = () => {
        const bash = (permissions()?.bash as string | undefined) ?? 'ask';
        const shell =
            bash === 'allow'
                ? 'runs shell commands freely'
                : bash === 'deny'
                  ? 'never runs shell commands'
                  : 'asks before shell commands';
        const owner = ownerOf(selected());
        const handles = connections()
            .filter((c) =>
                owner === 'main'
                    ? !agents().some((a) => a.name !== 'main' && a.connections.includes(c.name))
                    : agents()
                          .find((a) => a.name === owner)
                          ?.connections.includes(c.name),
            )
            .map((c) => c.name);
        return [
            friendly(setting().id),
            `thinking ${setting().level ?? 'default'}`,
            shell,
            handles.length ? `handles ${handles.join(', ')}` : null,
        ]
            .filter(Boolean)
            .join(' · ');
    };
    const busy = () => linesOf(selected()).some((l) => l.kind === 'working');
    return (
        <View style={{ flex: 1 }}>
            <Header
                title={threadLabel(selected())}
                icon={
                    selected().includes('#sub:')
                        ? 'thread'
                        : selected().includes('#')
                          ? 'signal'
                          : 'agent'
                }
                glyph={emojiOf(agentOf(selected())?.icon ?? undefined)}
                glyphColor={agentOf(selected())?.color ?? undefined}
                onGlyph={() => chooseLook('agent', ownerOf(selected()))}
                onRename={(name) => renameThread(selected(), name)}
                subtitle={
                    modelTarget(selected()).label === threadLabel(selected())
                        ? undefined
                        : `in ${modelTarget(selected()).label}`
                }
                summary={summary()}
            >
                <Button
                    label={ownerOf(selected()) === 'main' ? 'Settings' : 'Agent settings'}
                    onPress={() =>
                        ownerOf(selected()) === 'main'
                            ? screen.set('settings')
                            : openAgent(ownerOf(selected()))
                    }
                />
            </Header>
            <Scroll ref={(r) => (scroll.ref = r)} style={{ flex: 1 }}>
                <View
                    style={{
                        alignItems: 'center',
                        paddingHorizontal: S.xl,
                        paddingTop: S.xl,
                        paddingBottom: S.lg,
                    }}
                >
                    <View style={{ width: '100%', maxWidth: COLUMN, gap: S.md }}>
                        <If when={linesOf(selected()).length === 0}>
                            {/* One centred block: the name, a line, the suggestions. */}
                            <View style={{ alignItems: 'center', paddingTop: z(110), gap: S.md }}>
                                <View style={{ alignItems: 'center', gap: z(6) }}>
                                    <Text
                                        style={{
                                            fontSize: z(22),
                                            fontWeight: '600',
                                            color: C().fg,
                                        }}
                                    >
                                        {threadLabel(selected())}
                                    </Text>
                                    <Text
                                        style={{
                                            fontSize: T.ui,
                                            color: C().fg2,
                                            textAlign: 'center',
                                            maxWidth: z(460),
                                        }}
                                    >
                                        {selected() === 'main'
                                            ? 'Nothing here yet. Write to sedge below: it works in the background, and answers here and on your channels.'
                                            : 'Nothing here yet. Hand it a task below, or let its channels and signals wake it.'}
                                    </Text>
                                </View>
                                <Suggestions
                                    items={suggestionsFor(ownerOf(selected()), connections())}
                                    onPick={(text) => draft.set(text)}
                                />
                            </View>
                        </If>
                        <Each of={linesOf(selected())} key={(l: Line) => l.id}>
                            {(line) => <LineView line={line} />}
                        </Each>
                    </View>
                </View>
            </Scroll>
            <Approvals thread={selected()} />
            <If when={error()}>
                <Text
                    style={{
                        fontSize: T.meta,
                        color: DANGER,
                        textAlign: 'center',
                        paddingTop: S.sm,
                    }}
                >
                    {error()}
                </Text>
            </If>
            <Composer
                value={draft}
                onChange={(v) => draft.set(v)}
                caretTo={convCaret.restore}
                onCaret={(at) => (convCaret.at = at)}
                // Post carries text only: text files go into the message as <file> blocks; images can't go
                // until Post (and the inbox) take images.
                // Post carries images and PDFs as files (the daemon resizes images and reads PDFs); text
                // files go into the message.
                onDrop={(e) => void readDropped(e).then(add)}
                onPaste={(e) => {
                    if (e.files.length || e.uris.length)
                        return void readDropped({
                            files: e.files.map((f) => ({
                                file: f,
                                name: f.name,
                                type: f.type,
                                size: f.size,
                            })),
                            uris: e.uris,
                        }).then(add);
                    if (e.text) draft.set(draft() + e.text);
                }}
                canSend={() => convAttachments().some((a) => a.kind !== 'unsupported')}
                above={
                    <If when={convAttachments().length > 0}>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
                            <Each of={convAttachments()} key={(a: Attachment) => a.id}>
                                {(a) => (
                                    <AttachmentChip
                                        a={a}
                                        onRemove={() =>
                                            convAttachments.set(
                                                convAttachments().filter((x) => x.id !== a().id),
                                            )
                                        }
                                    />
                                )}
                            </Each>
                        </View>
                    </If>
                }
                onSend={send}
                maxWidth={COLUMN}
                placeholder={
                    busy()
                        ? `Queue a message for ${threadLabel(selected())}`
                        : `Message ${threadLabel(selected())}`
                }
                hint={() =>
                    busy()
                        ? `${words.enter} queue for after this run · steering isn't available in background conversations`
                        : words.sendHint
                }
                chips={
                    <>
                        <Chip
                            label={`${friendly(setting().id)} ▾`}
                            onPress={() =>
                                pickModel(
                                    (models()?.available ?? []).map((m) => m.id),
                                    setting().id,
                                    (id) =>
                                        void setModel(
                                            selected(),
                                            id
                                                ? `${id}${setting().level ? `:${setting().level}` : ''}`
                                                : null,
                                        ),
                                    true,
                                )
                            }
                        />
                        <Chip
                            label={`${{ allow: 'Runs shell freely', ask: 'Asks first', deny: 'No shell' }[((permissions()?.bash as string) ?? 'ask') as 'allow'] ?? 'Asks first'} ▾`}
                            onPress={choosePermission}
                        />
                        <Chip
                            icon="brain"
                            label={`${setting().level ?? 'default'} ▾`}
                            onPress={() => {
                                const id = setting().id ?? split(models()?.daemon ?? null).id;
                                if (id)
                                    pickThinking(
                                        setting().level,
                                        (level) => void setModel(selected(), `${id}:${level}`),
                                    );
                            }}
                        />
                    </>
                }
            />
        </View>
    );
}
