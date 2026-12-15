// Chatting with sedge in a window: streaming Markdown in a centred column, a working indicator,
// thinking and tool calls folded into one-line disclosures, message actions as icons on hover,
// queueing while a run goes (follow-up or steer), stop, and the model, thinking and slash command
// pickers inside the composer. (Inside, it is a pi session with sedge's extension; never named.)
import {
    cleanup,
    Clipboard,
    computed,
    effect,
    Image,
    type InputRef,
    List,
    type ListRef,
    Picker,
    Scroll,
    signal,
    Text,
    View,
} from 'nsh';
import { bindKeys } from '../keys';
import { shortPaths } from '../config';
import { listScroller } from '../list-scroll';
import { isAligned } from '../sedge-pages';
import { FIRST_STEPS } from '../../../../packages/core/src/starters';
import { pickAgent } from '../agent-picker';
import { SEDGE_HELP } from '../../../../packages/core/src/sedge-help';
import { Button as Press, Dialog, TextView } from 'nsh/base';
import { Menu, type MenuItem } from 'nsh/desktop';
import { chats, clock, relative } from '../chats';
import { reloadApp } from '../app-view';
import { appOf, dashboards, loadApps, openApp, openDashboard } from '../apps';
import { madeBy, type Made } from '../made';
import { activityLabel, chatRows, type Activity, type ChatRow } from '../chat-activity';
import { loadWorkflows, openWorkflow } from './workflows';
import { CommandBlock } from '../command-block';
import { Icon, type IconName } from '../glyphs';
import { McpProblems } from '../mcp-problems';
import {
    MODE_LABEL,
    MODE_TIP,
    pickModelFor,
    pickPermissionsFor,
    pickThinkingFor,
} from '../pickers';
import type { Item } from '../pi';
import { openChatExtensions, suggest, submit, type SlashUi, type Suggestion } from '../slash';
import { enterMode, key, prefs, setPref, words } from '../prefs';
import { sendMode } from '../turn';
import { TurnStatus } from '../turn-status';
import { fuzzy, listFiles, mention, mentionAt, type Entry } from '../files';
import { chooseOption } from '../modelpicker';
import { SidePanel, panelOpen } from '../panel';
import {
    addProject,
    chooseFile,
    chooseFolder,
    moveChat,
    openIn,
    project,
    projectList,
    projectName,
    workspaceDir,
} from '../projects';
import { Keys, rewindPicker, rewindTo, RewindSheets, userMessages } from '../rewind';
import { newChats, screen } from '../shell';
import { remember, snapshot } from '../snapshots';
import {
    fromFile,
    fromText,
    LIMITS,
    problemWith,
    readDropped,
    sizeWords,
    toPrompt,
    type Attachment,
} from '../attachments';
import { showToast } from '../chatmeta';
import { bindDraft, drafts, saveDraft } from '../drafts';
import { Sprout } from '../sprout';
import { ChannelReminder, onboardingOpen } from '../onboarding';
import { draftKey, front } from '../sessions';
import { pi } from '../store';
import { pointedLabels, withoutContext } from '../ask-places';
import { chipLabel, pointedContext, type PointedPart } from '../point';
import { activate, besideFor, chatMoved, openChatTab, sessionOf, tabs } from '../tabs';
import { switcherOpen } from '../sidebar';
import { actionColor, C, R, S, SEDGE, T, z, DANGER, DANGER_EDGE } from '../theme';
import { SecretField, TextField } from '../secret-field';
import { Button, Chip, Composer, focusRing, Header, IconButton, Tag, tip } from '../ui';

/** The readable column. */
const COLUMN = 760;

const ui: SlashUi = {
    pickModel: () => pickModelFor(front()),
    pickThinking: () => pickThinkingFor(front()),
    pickPermissions,
    rewind: () => rewindPicker.set(true),
    findChat: () => switcherOpen.set(true),
    setDraft: (text) => chatDraft.set(text),
};

/** Ask first or run freely, for the chat in front (`/permissions`). */
export function pickPermissions() {
    pickPermissionsFor(front());
}

/** The composer's text, module-wide so the dev command file can type into it. */
export const chatDraft = signal('');
/** Which draft the box holds: the session's, or "new" while nothing has been sent in it. */
export const chatKey = () => draftKey(front());
const caret = { at: 0, restore: signal<number | null>(null) };
/** The composer's text field, to put the cursor in it. */
const composer: { field?: InputRef } = {};
/** Files and images going with the next message; kept with the draft. */
export const chatAttachments = signal<Attachment[]>([]);
bindDraft(chatKey, chatDraft, caret, chatAttachments);

/** Pointing at a part of the app beside the chat: the next click on its page picks one. */
export const besidePointing = signal(false);
/** Parts of the app beside the chat pointed at, going with the next message. */
export const chatPointed = signal<{ app: string; parts: PointedPart[] } | null>(null);

/** What `startChat` last put in the composer. */
let started = '';

/**
 * A new chat with `text` in its composer, to finish and send. What you had typed there and not sent
 * stays above it, unless that's what this put there last time, unchanged.
 */
export function startChat(text: string) {
    // The chat it opens comes to the front at once (the rest of opening it follows). Its draft is the
    // one to fill: another blank chat may be older and hold "new", so "new" may not be this one's.
    void openIn(null);
    if (!text) return;
    fillComposer(text);
}

/** Keep session-scoped setup (e.g. authorization) in the same chat whenever
 * possible. Never turn a user's existing draft or attachments into a command. */
export function prepareExtensionDraft(text: string) {
    const tab = tabs().find((t) => !t.page && sessionOf(t) === front());
    if (!text) {
        if (tab) activate(tab.id);
        else void openIn(null);
        return;
    }
    if (
        tab &&
        !front().busy() &&
        !chatDraft().trim() &&
        !chatAttachments().length &&
        !chatPointed()
    )
        activate(tab.id);
    else void openChatTab(null, undefined, true);
    fillComposer(text);
}

function fillComposer(text: string) {
    const key = chatKey();
    const draft = drafts()[key];
    const typed = draft?.text ?? '';
    const before = typed === started ? '' : typed.trimEnd();
    started = before ? `${before}\n\n${text}` : text;
    saveDraft(key, { ...draft, text: started, cursor: started.length });
    chatDraft.set(started);
    caret.at = started.length;
    caret.restore.set(started.length);
    setTimeout(() => caret.restore.set(null), 100);
}
/** The image shown full size (a chip's or a sent message's). */
const previewImage = signal<{ src: string; name: string } | null>(null);
const dataUri = (i: { data: string; mimeType: string }) => `data:${i.mimeType};base64,${i.data}`;

/** Adds attachments, telling the user about any that can't go. */
export function attach(list: Attachment[]) {
    if (!list.length) return;
    chatAttachments.set([...chatAttachments(), ...list]);
    const p = problemWith(chatAttachments());
    if (p) showToast(p);
}

/** Dropped or pasted files, added to the next message. */
export async function attachFrom(e: {
    files?: Array<{ file: File | null; name: string; type: string; size: number; status?: string }>;
    uris?: string[];
}) {
    attach(await readDropped(e));
}
/** A message of yours being edited: sending forks before it and sends the new text. */
export const editing = signal<{ id: string; text: string } | null>(null);
/** While a run goes, Return does the chosen one (Settings → Chat) and ⌘↩ / Ctrl+↩ the other. */
const modeFor = (other: boolean) => sendMode(enterMode(), other);
/** DEV ONLY: show every message's hover row, for screenshots (no pointer to hover with). */
export const revealActions = signal(false);

const tryIt = (what: Promise<unknown>, doing: string) => void what.catch((e) => pi.fail(doing, e));

type Action = { icon: IconName; label: string; run: () => void; disabled?: boolean };

/** A message's actions: shown as icons on hover, and as the right-click menu. */
export function actionsOf(item: Item): Action[] {
    if (item.kind === 'user')
        return [
            { icon: 'copy', label: 'Copy', run: () => void Clipboard.writeText(item.text) },
            {
                icon: 'retry',
                label: 'Rewind to here',
                disabled: pi.busy() || !item.entryId,
                run: () => void rewindTo(item, (t) => chatDraft.set(t)),
            },
            {
                icon: 'edit',
                label: 'Edit and resend',
                run: () => (
                    editing.set({ id: item.id, text: item.text }),
                    chatDraft.set(item.text)
                ),
            },
            {
                icon: 'branch',
                label: 'Branch from here',
                run: () =>
                    tryIt(
                        pi.branchFrom(item.id).then((text) => text !== null && chatDraft.set(text)),
                        'branch the chat',
                    ),
            },
        ];
    if (item.kind === 'assistant')
        return [
            {
                icon: 'copy',
                label: 'Copy as Markdown',
                run: () => void Clipboard.writeText(item.text),
            },
            {
                icon: 'retry',
                label: 'Retry',
                disabled: pi.busy(),
                run: () => tryIt(pi.retry(item.id), 'retry'),
            },
            {
                icon: 'branch',
                label: 'Branch from here',
                disabled: pi.busy(),
                run: () => tryIt(pi.branchFrom(item.id), 'branch the chat'),
            },
        ];
    return [];
}

export const actionsFor = (item: Item): MenuItem[] =>
    actionsOf(item).map((a) => ({ label: a.label, disabled: a.disabled, onSelect: a.run }));

/** One row of icons under a message (as the Claude app does): no pills, a tooltip each, then the time. */
function Actions(props: {
    item: () => Item;
    align: 'flex-start' | 'flex-end';
    visible: () => boolean;
}) {
    const more = (e: { pagePosition: { x: number; y: number } }) =>
        void Menu.popup(actionsFor(props.item()), e.pagePosition);
    return (
        <View
            style={{
                flexDirection: 'row',
                gap: z(2),
                alignItems: 'center',
                alignSelf: props.align,
                height: z(28),
                opacity: props.visible() ? 1 : 0,
                marginLeft: props.align === 'flex-start' ? -6 : 0,
            }}
        >
            <If when={props.align === 'flex-end'}>
                <Text style={{ fontSize: T.meta, color: C().fg3, marginRight: S.xs }}>
                    {relative(props.item().at, clock())}
                </Text>
            </If>
            <Each of={actionsOf(props.item())}>
                {(a) => (
                    <View tooltip={tip(a().label)}>
                        <IconButton
                            name={a().icon}
                            label={a().label}
                            size={15}
                            disabled={a().disabled}
                            onPress={a().run}
                        />
                    </View>
                )}
            </Each>
            <If when={props.align === 'flex-start'}>
                <View tooltip={tip('More')} onContextMenu={more}>
                    <IconButton
                        name="more"
                        label="More"
                        size={15}
                        onPress={() => void Menu.popup(actionsFor(props.item()))}
                    />
                </View>
                <Text style={{ fontSize: T.meta, color: C().fg3, marginLeft: S.xs }}>
                    {relative(props.item().at, clock())}
                </Text>
            </If>
        </View>
    );
}

/** The thoughts and tool calls unfolded, by item id: a row that scrolls away forgets its own state. */
const unfolded = signal<Record<string, boolean>>({});

/** A one-line disclosure: chevron, icon, label; its body shows when open. */
function Disclosure(props: {
    id: string;
    icon: IconName;
    label: () => string;
    tone?: () => string;
    active?: () => boolean;
    children: any;
}) {
    const open = () => !!unfolded()[props.id];
    const hover = signal(false);
    return (
        <View style={{ gap: S.xs }}>
            <Press
                expanded={open()}
                accessibilityLabel={props.label()}
                focusVisibleStyle={focusRing()}
                onPress={() => unfolded.set({ ...unfolded(), [props.id]: !open() })}
                onMouseEnter={() => hover.set(true)}
                onMouseLeave={() => hover.set(false)}
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: S.xs + 2,
                    alignSelf: 'flex-start',
                    // As wide as its text, up to the column: a long command is cut there.
                    maxWidth: '100%',
                    height: z(24),
                    paddingRight: S.sm,
                    borderRadius: R.sm,
                }}
            >
                <Icon name={open() ? 'chevronDown' : 'chevronRight'} size={12} color={C().fg3} />
                <If
                    when={props.active?.()}
                    else={<Icon name={props.icon} size={13} color={props.tone?.() ?? C().fg3} />}
                >
                    <Sprout size={15} />
                </If>
                <Text
                    style={{
                        fontSize: T.ui,
                        color: hover() ? C().fg2 : C().fg3,
                        numberOfLines: 1,
                        textOverflow: 'ellipsis',
                        flexShrink: 1,
                        minWidth: 0,
                    }}
                >
                    {props.label()}
                </Text>
            </Press>
            <If when={open()}>
                <View
                    style={{
                        marginLeft: z(18),
                        paddingLeft: S.md,
                        borderLeftWidth: 2,
                        borderColor: C().border,
                    }}
                >
                    {props.children}
                </View>
            </If>
        </View>
    );
}

const seconds = (ms?: number) =>
    ms === undefined ? '' : ms < 1500 ? ' for a second' : ` for ${Math.round(ms / 1000)}s`;

/** What a tool call is about, as written: its command, path, pattern or first argument. */
function toolSubject(args: string) {
    try {
        const a = JSON.parse(args) as Record<string, unknown>;
        const main = a.command ?? a.path ?? a.pattern ?? a.query ?? a.url ?? Object.values(a)[0];
        return typeof main === 'string' ? main : JSON.stringify(main ?? '');
    } catch {
        return args;
    }
}

/** A tool call's one line: what it ran, briefly. */
const toolLine = (name: string, args: string) =>
    `${name}  ${toolSubject(args).replace(/\s+/g, ' ')}`;

/** Whether the one line can't hold it, so opening it shows it whole. */
const isLong = (subject: string) => subject.length > 80 || subject.trim().includes('\n');

/** A tool call, folded to one line; open, it shows what it was given and what it said. */
function ToolLine(props: { item: () => Item }) {
    const it = () => props.item() as Extract<Item, { kind: 'tool' }>;
    const full = signal(false);
    const output = () => it().output || (it().state === 'running' ? 'Running…' : '(no output)');
    return (
        <Disclosure
            id={it().id}
            icon="terminal"
            label={() => toolLine(String(it().name), String(it().args))}

            tone={() =>
                it().state === 'error' ? DANGER : it().state === 'running' ? C().accent : C().fg3
            }
        >
            <If
                when={it().name === 'bash'}
                else={
                    <>
                        <If when={isLong(toolSubject(String(it().args)))}>
                            <Text
                                style={{
                                    fontSize: z(12),
                                    lineHeight: z(18),
                                    fontFamily: 'monospace',
                                    color: C().fg,
                                    userSelect: 'text',
                                    marginBottom: S.sm,
                                }}
                            >
                                {toolSubject(String(it().args)).trim()}
                            </Text>
                        </If>
                        <Text
                            style={{
                                fontSize: z(12),
                                lineHeight: z(18),
                                fontFamily: 'monospace',
                                color: C().fg2,
                                userSelect: 'text',
                            }}
                        >
                            {full() ? output() : output().slice(-2000)}
                        </Text>
                        <If when={output().length > 2000}>
                            <View style={{ alignItems: 'flex-start', marginTop: S.sm }}>
                                <Button
                                    label={full() ? 'Show less' : 'Show all output'}
                                    onPress={() => full.set(!full())}
                                />
                            </View>
                        </If>
                    </>
                }
            >
                <CommandBlock
                    id={it().id}
                    command={() => toolSubject(it().args).trim()}
                    output={() => it().output}
                    state={() => it().state}
                />
            </If>
        </Disclosure>
    );
}

const MADE: Record<Made['kind'], { icon: IconName; label: string }> = {
    app: { icon: 'panel', label: 'App' },
    dashboard: { icon: 'gauge', label: 'Dashboard' },
    workflow: { icon: 'workflow', label: 'Workflow' },
};

/** Shows an app beside this chat (the same one stays as it is, so its page isn't reloaded). */
const showBeside = (made: Made) => {
    if (pi.beside()?.name !== made.name || pi.beside()?.kind !== made.kind) pi.beside.set(made);
};

/**
 * What sedge saved in this chat, as a card: an app opens beside the chat (and in a tab of its own
 * from its second button), a dashboard or a workflow in its own tab.
 */
function MadeCard(props: { made: () => Made; about?: boolean }) {
    const m = props.made;
    const title = () =>
        m().kind === 'app'
            ? (appOf(m().name)?.entry.title ?? m().name)
            : m().kind === 'dashboard'
              ? (dashboards()[m().name]?.title ?? m().name)
              : m().name || 'Workflows';
    const beside = () => m().kind === 'app' && pi.beside()?.name === m().name;
    const open = () => {
        const { kind, name } = m();
        if (kind === 'app') return showBeside(m());
        if (kind === 'dashboard') return openDashboard(name);
        screen.set('workflows');
        // It may be newer than the list the page has: read the list, then open it.
        if (name) void loadWorkflows().then(() => openWorkflow(name));
    };
    return (
        <View
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.sm,
                alignSelf: 'flex-start',
                minWidth: z(300),
                maxWidth: '100%',
                paddingVertical: S.sm,
                paddingLeft: S.md,
                paddingRight: S.sm,
                borderWidth: 1,
                borderColor: beside() ? actionColor() : C().border,
                borderRadius: R.md,
                backgroundColor: C().raised,
            }}
        >
            <Icon name={MADE[m().kind].icon} size={18} color={C().fg2} />
            <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                    style={{ numberOfLines: 1, fontSize: T.ui, fontWeight: '600', color: C().fg }}
                >
                    {title()}
                </Text>
                <Text style={{ fontSize: T.meta, color: C().fg3 }}>
                    {[
                        props.about
                            ? `Asked about this ${MADE[m().kind].label.toLowerCase()}`
                            : MADE[m().kind].label,
                        beside() ? 'open beside' : '',
                    ]
                        .filter(Boolean)
                        .join(' · ')}
                </Text>
            </View>
            <Button
                label={beside() ? 'Shown' : 'Open'}
                tone={beside() ? 'plain' : 'primary'}
                onPress={open}
            />
            <If when={m().kind === 'app'}>
                <View tooltip={tip('Open in its own tab')}>
                    <IconButton
                        name="output"
                        label="Open in its own tab"
                        onPress={() => openApp(m().name)}
                    />
                </View>
            </If>
        </View>
    );
}

/** Looks in a row that may each send problems back: then it's the user's to judge. */
const CHECK_ROUNDS = 2;

/**
 * What the layout check found on an app this chat just saved: sent back to the chat to fix, like
 * a person looking at it would, at most twice in a row.
 */
function looked(
    chat: ReturnType<typeof front>,
    name: string,
    problems: ReadonlyArray<string>,
    widths: ReadonlyArray<number>,
) {
    const pending = chat.checking();
    if (!pending || pending.name !== name) return;
    if (!problems.length || pending.rounds >= CHECK_ROUNDS) {
        chat.checking.set(null);
        return;
    }
    chat.checking.set({ name, rounds: pending.rounds + 1 });
    const where = widths.length ? ` (at ${widths.join(', ')} points wide)` : '';
    chat.prompt(
        `[Checked: sedge looked at the app "${name}" beside this chat${where}, and a person would see this is wrong:\n${problems.map((p) => `- ${p}`).join('\n')}\nFix it (read it with \`app\` if you need to) and save it again; say nothing about this check unless you can't fix something.]`,
    );
}

/** The app open beside the chat: live, so each change sedge saves shows as it's made. */
export function PreviewHeader(props: { name: string }) {
    const app = () => appOf(props.name);
    // Closing it (or showing another app) stops pointing, and lets go of its parts.
    cleanup(() => {
        besidePointing.set(false);
        if (chatPointed()?.app === props.name) chatPointed.set(null);
    });
    // Just made: the list of apps may not have it yet.
    if (!app()) void loadApps();
    return (
        <View
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.xs,
                height: z(44),
                paddingLeft: S.md,
                paddingRight: S.sm,
                borderBottomWidth: 1,
                borderColor: C().border,
                flexShrink: 0,
            }}
        >
            <Icon name="panel" size={16} color={C().fg2} />
            <Text
                style={{
                    numberOfLines: 1,
                    flex: 1,
                    fontSize: T.ui,
                    fontWeight: '600',
                    color: C().fg,
                }}
            >
                {app()?.entry.title ?? props.name}
            </Text>
            <View tooltip={tip('Point at a part of the page to ask about it (Esc to stop)')}>
                <IconButton
                    name="pick"
                    label="Point at a part"
                    active={besidePointing()}
                    onPress={() => besidePointing.set(!besidePointing())}
                />
            </View>
            <View tooltip={tip('Reload the app')}>
                <IconButton
                    name="retry"
                    label="Reload the app"
                    onPress={() => reloadApp(props.name)}
                />
            </View>
            <View tooltip={tip('Open in its own tab')}>
                <IconButton
                    name="output"
                    label="Open in its own tab"
                    onPress={() => openApp(props.name)}
                />
            </View>
            <View tooltip={tip('Close')}>
                <IconButton name="x" label="Close" onPress={() => pi.beside.set(null)} />
            </View>
        </View>
    );
}

export function pointAtPreview(name: string, part: PointedPart | null, more: boolean) {
    if (part) {
        const had = chatPointed();
        const parts = had?.app === name ? had.parts : [];
        chatPointed.set({ app: name, parts: [...parts.filter((p) => p.id !== part.id), part] });
    }
    if (!more) besidePointing.set(false);
    if (part) composer.field?.focus();
}

export function previewCheck(name: string) {
    const chat = front();
    if (chat.checking()?.name !== name) return undefined;
    return (result: { problems: ReadonlyArray<string>; widths: ReadonlyArray<number> }) =>
        looked(chat, name, result.problems, result.widths);
}

function TranscriptRow(props: { item: () => ChatRow }) {
    if (props.item().kind !== 'activity') return <ChatItem item={props.item as () => Item} />;
    const group = props.item as () => Activity;
    const calls = () => group().calls;
    return (
        <Disclosure
            id={group().id}
            icon="check"
            label={() => activityLabel(calls())}
            active={() => calls().some((call) => call.state === 'running')}
            tone={() => C().fg2}
        >
            <Each of={calls()} key={(call: Item) => call.id}>
                {(call) => <ToolLine item={call} />}
            </Each>
        </Disclosure>
    );
}

export function ChatItem(props: { item: () => Item }) {
    // A row is kept while its item streams: read the item through the accessor so only the
    // expressions that show it run again.
    const kind = props.item().kind;
    const it = () => props.item() as Item & Record<string, any>;
    const hover = signal(false);
    const visible = () => hover() || revealActions();
    const hoverable = {
        onMouseEnter: () => hover.set(true),
        onMouseLeave: () => hover.set(false),
        onContextMenu: (e: { pagePosition: { x: number; y: number } }) =>
            void Menu.popup(actionsFor(props.item()), e.pagePosition),
    };
    switch (kind) {
        case 'user':
            return (
                <View {...hoverable} style={{ alignItems: 'flex-end', gap: z(2), marginTop: S.sm }}>
                    <If when={(it() as { midTurn?: boolean }).midTurn}>
                        <Text style={{ fontSize: T.meta, color: C().fg3 }}>Sent mid-turn</Text>
                    </If>
                    <If
                        when={(it() as UserItem).images?.length || (it() as UserItem).files?.length}
                    >
                        <View
                            style={{
                                flexDirection: 'row',
                                flexWrap: 'wrap',
                                justifyContent: 'flex-end',
                                gap: S.sm,
                                maxWidth: '82%',
                            }}
                        >
                            <Each of={(it() as UserItem).images ?? []}>
                                {(img, i) => (
                                    <View
                                        role="button"
                                        accessibilityLabel="Open the image"
                                        onPress={() =>
                                            previewImage.set({
                                                src: dataUri(img()),
                                                name: `Image ${i() + 1}`,
                                            })
                                        }
                                        style={{
                                            borderRadius: R.md,
                                            overflow: 'hidden',
                                            borderWidth: 1,
                                            borderColor: C().border,
                                        }}
                                    >
                                        <Image
                                            src={dataUri(img())}
                                            style={{
                                                width: z(160),
                                                height: z(120),
                                                objectFit: 'cover',
                                                objectPosition: 'center',
                                            }}
                                        />
                                    </View>
                                )}
                            </Each>
                            <Each
                                of={((it() as UserItem).files ?? []).filter(
                                    (f) =>
                                        !/\.(png|jpe?g|gif|webp|bmp)$/i.test(f) &&
                                        !f.startsWith('Image'),
                                )}
                            >
                                {(f) => <FileChip name={f()} />}
                            </Each>
                        </View>
                    </If>
                    <If when={pointedLabels(it().text).length}>
                        <View
                            style={{
                                flexDirection: 'row',
                                flexWrap: 'wrap',
                                justifyContent: 'flex-end',
                                gap: S.sm,
                                maxWidth: '82%',
                            }}
                        >
                            <Each of={pointedLabels(it().text)}>
                                {(label) => <Tag icon="pick" label={label()} />}
                            </Each>
                        </View>
                    </If>
                    <If when={withoutContext(it().text)}>
                        <View
                            style={{
                                maxWidth: '82%',
                                backgroundColor: actionColor(),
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
                                {withoutContext(it().text)}
                            </Text>
                        </View>
                    </If>
                    <Actions item={props.item} align="flex-end" visible={visible} />
                </View>
            );
        case 'assistant':
            return (
                <View {...hoverable} style={{ gap: S.sm }}>
                    <If when={it().thinking}>
                        <Disclosure
                            id={`${it().id}:thinking`}
                            icon="brain"
                            label={() =>
                                it().done || it().text
                                    ? `Thought${seconds(it().thinkMs)}`
                                    : 'Thinking…'
                            }
                        >
                            <Text
                                style={{
                                    fontSize: T.ui,
                                    lineHeight: z(20),
                                    color: C().fg2,
                                    userSelect: 'text',
                                }}
                            >
                                {String(it().thinking)}
                            </Text>
                        </Disclosure>
                    </If>
                    <If when={it().text}>
                        <TextView
                            markdown={it().text}
                            options={{ streaming: !it().done }}
                            selectable
                            codeBlockActions={[{ id: 'copy', label: 'Copy code' }]}
                            styles={{
                                root: { fontSize: T.body, lineHeight: z(23), color: C().fg },
                            }}
                        />
                    </If>
                    <If when={it().stop === 'aborted'}>
                        <Text style={{ fontSize: T.meta, color: C().fg3 }}>Stopped</Text>
                    </If>
                    <If when={it().error}>
                        <Text
                            style={{
                                fontSize: T.ui,
                                lineHeight: z(20),
                                color: DANGER,
                                userSelect: 'text',
                            }}
                        >
                            {`The model didn’t answer: ${it().error}`}
                        </Text>
                    </If>
                    <If when={it().done && (it().text || it().error)}>
                        <Actions item={props.item} align="flex-start" visible={visible} />
                    </If>
                </View>
            );
        case 'tool': {
            const call = () => it() as Extract<Item, { kind: 'tool' }>;
            // A command you ran yourself: you want to see what it says, so it shows open.
            if (call().name === '!')
                return (
                    <CommandBlock
                        id={call().id}
                        command={() => call().args}
                        output={() => call().output}
                        state={() => call().state}
                        exitCode={() => call().exitCode}
                        stopped={() => call().stopped}
                        note={() => (call().unseen ? 'sedge doesn’t see it' : null)}
                        onStop={() => pi.stopBash()}
                        waiting={() => call().input}
                        onType={(text) => pi.typeInto(call().input?.run ?? '', text)}
                        takesCursor={() => !chatDraft()}
                        onEnded={() => setTimeout(() => composer.field?.focus(), 0)}
                        open={() => unfolded()[call().id] ?? true}
                        onToggle={() =>
                            unfolded.set({
                                ...unfolded(),
                                [call().id]: !(unfolded()[call().id] ?? true),
                            })
                        }
                    />
                );
            return (
                <If when={madeBy(call())} else={<ToolLine item={props.item} />}>
                    <MadeCard made={() => madeBy(call())!} />
                </If>
            );
        }
        case 'notice':
            // Text laid out with spaces (columns from an extension's notify) only lines up in a
            // monospace font.
            return (
                <Text
                    style={{
                        fontSize: T.meta,
                        color: C().fg2,
                        userSelect: 'text',
                        fontFamily: isAligned(it().text) ? 'monospace' : undefined,
                    }}
                >
                    {it().text}
                </Text>
            );
        case 'help':
            return <SedgeHelp lead={it().lead} />;
        case 'dialog':
            return (
                <View
                    style={{
                        gap: S.sm,
                        borderWidth: 1,
                        borderColor: C().border,
                        borderRadius: R.md,
                        padding: S.md,
                        backgroundColor: C().raised,
                    }}
                >
                    <Text style={{ fontSize: T.ui, color: C().fg }}>{it().title}</Text>
                    <If when={it().detail}>
                        {/* A call to approve: its command or file, as it is written. */}
                        <Scroll style={{ maxHeight: z(320), flexShrink: 1 }}>
                            <Text
                                style={{
                                    fontSize: T.meta,
                                    color: C().fg2,
                                    userSelect: 'text',
                                    fontFamily: isCall(it().options) ? 'monospace' : undefined,
                                }}
                            >
                                {it().detail ?? ''}
                            </Text>
                        </Scroll>
                    </If>
                    {/* Before the answer, the choices; after it, the answer and then what the tool
                        that asked is doing: live, then done or the error with Try again. */}
                    <If
                        when={it().answered}
                        else={
                            <If
                                when={it().method === 'secret' || it().method === 'text'}
                                else={
                                    // A question's choices one per line; Yes and No side by side.
                                    <View
                                        style={
                                            it().method === 'select'
                                                ? { gap: S.sm, alignItems: 'flex-start' }
                                                : {
                                                      flexDirection: 'row',
                                                      flexWrap: 'wrap',
                                                      gap: S.sm,
                                                  }
                                        }
                                    >
                                        <Each of={it().options as string[]}>
                                            {(o, i) => (
                                                <Button
                                                    label={o()}
                                                    wrap
                                                    tone={i() === 0 ? 'primary' : 'plain'}
                                                    onPress={() =>
                                                        pi.answer(
                                                            props.item() as Extract<
                                                                Item,
                                                                { kind: 'dialog' }
                                                            >,
                                                            o(),
                                                        )
                                                    }
                                                />
                                            )}
                                        </Each>
                                    </View>
                                }
                            >
                                <If
                                    when={it().method === 'secret'}
                                    else={
                                        <TextField
                                            placeholder={it().placeholder}
                                            prefill={it().prefill}
                                            onAnswer={(value) =>
                                                pi.answer(
                                                    props.item() as Extract<
                                                        Item,
                                                        { kind: 'dialog' }
                                                    >,
                                                    value,
                                                )
                                            }
                                        />
                                    }
                                >
                                    <SecretField
                                        optional={(it() as { optional?: boolean }).optional}
                                        onAnswer={(value) =>
                                            pi.answer(
                                                props.item() as Extract<Item, { kind: 'dialog' }>,
                                                value,
                                            )
                                        }
                                    />
                                </If>
                            </If>
                        }
                    >
                        <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                            {it().method === 'secret' && it().answered === 'saved'
                                ? 'Saved. It went to the tool, not to the chat.'
                                : answerWords(it().title, it().answered!)}
                        </Text>
                        <If when={it().answered === 'Yes' && it().toolId}>
                            <ToolStatus id={it().toolId!} since={it().at} />
                        </If>
                    </If>
                </View>
            );
    }
}

/** `/sedge help`: the commands as a table, from the data the TUI prints (sedge-help.ts). */
function SedgeHelp(props: { lead?: string }) {
    return (
        <View
            style={{
                gap: S.sm,
                borderWidth: 1,
                borderColor: C().border,
                borderRadius: R.md,
                padding: S.lg,
                backgroundColor: C().raised,
            }}
        >
            <If when={props.lead}>
                <Text style={{ fontSize: T.ui, color: C().fg }}>{props.lead ?? ''}</Text>
            </If>
            <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                {SEDGE_HELP.title}
            </Text>
            {SEDGE_HELP.groups.map((group) => (
                <View style={{ gap: z(4), marginTop: S.xs }}>
                    <If when={group.heading}>
                        <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                            {group.heading ?? ''}
                        </Text>
                    </If>
                    {group.rows.map(([command, description]) => (
                        <View style={{ flexDirection: 'row', gap: S.md, alignItems: 'flex-start' }}>
                            <Text
                                style={{
                                    width: z(210),
                                    flexShrink: 0,
                                    fontSize: T.ui,
                                    fontFamily: 'monospace',
                                    color: C().fg,
                                    userSelect: 'text',
                                }}
                            >
                                {command}
                            </Text>
                            <Text
                                style={{
                                    flex: 1,
                                    fontSize: T.ui,
                                    color: C().fg,
                                    userSelect: 'text',
                                }}
                            >
                                {description}
                            </Text>
                        </View>
                    ))}
                </View>
            ))}
            <Text style={{ fontSize: T.ui, color: C().fg2, marginTop: S.xs, userSelect: 'text' }}>
                {SEDGE_HELP.example}
            </Text>
        </View>
    );
}

/** Whether a question is about running a tool (apps/cli/src/chat-permissions.ts). */
const isCall = (options: unknown) => (options as string[])[0] === 'Allow';

/** What was answered, in words: "Yes, install", "No". */
function answerWords(title: string, answer: string) {
    if (answer === 'cancelled') return 'Cancelled.';
    if (answer !== 'Yes') return answer === 'No' ? 'No.' : answer;
    // "Install @sedge-hq/local?" → "Yes, install".
    const verb = /^([A-Z][a-z]+)/.exec(title)?.[1]?.toLowerCase();
    return verb ? `Yes, ${verb}` : 'Yes';
}

/** A confirmed tool's status under its question: running with the time it has taken, then ✓ or ✗. */
function ToolStatus(props: { id: string; since: number }) {
    const tool = () =>
        pi.items().find((i) => i.kind === 'tool' && i.id === props.id) as
            | Extract<Item, { kind: 'tool' }>
            | undefined;
    const now = signal(Date.now());
    effect(() => {
        if (tool()?.state !== 'running') return;
        const timer = setInterval(() => now.set(Date.now()), 1000);
        return () => clearInterval(timer);
    });
    const lines = () =>
        String(tool()?.output ?? '')
            .trim()
            .split('\n')
            .slice(-6)
            .join('\n');
    return (
        <View style={{ gap: S.xs }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                <If when={tool()?.state === 'running'}>
                    <Sprout size={16} />
                </If>
                <Text
                    style={{
                        fontSize: T.ui,
                        color:
                            tool()?.state === 'error'
                                ? DANGER
                                : tool()?.state === 'ok'
                                  ? C().accent
                                  : C().fg2,
                    }}
                >
                    {tool()?.state === 'ok'
                        ? '✓ Done'
                        : tool()?.state === 'error'
                          ? '✗ It failed'
                          : `Working… ${Math.round((now() - props.since) / 1000)}s`}
                </Text>
                <If when={tool()?.state === 'error' || /failed|gave up/i.test(lines())}>
                    <Button
                        label="Try again"
                        onPress={() => pi.prompt('That failed. Please try it again.')}
                    />
                </If>
            </View>
            <If when={lines()}>
                <Text
                    style={{
                        fontSize: z(12),
                        lineHeight: z(18),
                        fontFamily: 'monospace',
                        color: C().fg2,
                        userSelect: 'text',
                    }}
                >
                    {lines()}
                </Text>
            </If>
        </View>
    );
}

type UserItem = Extract<Item, { kind: 'user' }>;

/** A file that went with a message: its icon and name. */
function FileChip(props: { name: string }) {
    return <Tag icon="file" label={props.name} />;
}

/** One attachment in the composer: a thumbnail (click to see it) or a file chip, and × to remove. */
export function AttachmentChip(props: { a: () => Attachment; onRemove: () => void }) {
    const bad = () => props.a().kind === 'unsupported';
    return (
        <View
            tooltip={tip(props.a().problem ?? `${props.a().name} · ${sizeWords(props.a().size)}`)}
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.sm,
                height: z(44),
                paddingLeft: props.a().kind === 'image' ? z(4) : S.sm + 2,
                paddingRight: z(4),
                borderRadius: R.md,
                borderWidth: 1,
                borderColor: bad() ? DANGER_EDGE : C().border,
                backgroundColor: C().sunken,
                maxWidth: z(260),
            }}
        >
            <If
                when={props.a().kind === 'image'}
                else={<Icon name="file" size={16} color={bad() ? DANGER : C().fg2} />}
            >
                <View
                    role="button"
                    accessibilityLabel="Preview"
                    onPress={() =>
                        previewImage.set({
                            src: dataUri({ data: props.a().data!, mimeType: props.a().mimeType }),
                            name: props.a().name,
                        })
                    }
                    style={{
                        width: z(36),
                        height: z(36),
                        borderRadius: R.sm,
                        overflow: 'hidden',
                        flexShrink: 0,
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                >
                    <Image
                        src={dataUri({ data: props.a().data!, mimeType: props.a().mimeType })}
                        style={{
                            width: z(36),
                            height: z(36),
                            objectFit: 'cover',
                            objectPosition: 'center',
                        }}
                    />
                </View>
            </If>
            <View style={{ flexShrink: 1, minWidth: 0 }}>
                <Text
                    style={{
                        fontSize: T.meta,
                        color: C().fg,
                        numberOfLines: 1,
                        textOverflow: 'ellipsis',
                    }}
                >
                    {props.a().name}
                </Text>
                <Text
                    style={{
                        fontSize: z(10.5),
                        color: bad() ? DANGER : C().fg3,
                        numberOfLines: 1,
                        textOverflow: 'ellipsis',
                    }}
                >
                    {bad()
                        ? props.a().problem!
                        : props.a().pdf
                          ? `PDF · ${props.a().pdf!.pages} page${props.a().pdf!.pages === 1 ? '' : 's'}${props.a().pdf!.images.length ? ` · ${props.a().pdf!.images.length} scanned, sent as image${props.a().pdf!.images.length === 1 ? '' : 's'}` : ''}`
                          : sizeWords(props.a().size)}
                </Text>
            </View>
            <IconButton
                name="x"
                label={`Remove ${props.a().name}`}
                size={10}
                onPress={props.onRemove}
            />
        </View>
    );
}

const SOURCE_COLOR: Record<NonNullable<Suggestion['source']>, string> = {
    'built-in': '#58a6ff',
    extension: SEDGE,
    prompt: '#bc8cff',
    skill: '#d29922',
    missing: '#6e7681',
};

const needsModel = () =>
    pi.state() === 'ready' && (pi.model() === '…' || /(^|\/)unknown$/.test(pi.model()));

/** What Return does: resend an edit (forking before it), or send / queue / steer the text. */
export async function sendComposer(text: string, other = false) {
    let trimmed = text.trim();
    const command = /^[/!]/.test(trimmed);
    const atts = command ? [] : chatAttachments().filter((a) => a.kind !== 'unsupported');
    const pointed = command || editing() ? null : chatPointed();
    if (pointed && !trimmed) return showToast('Say what you want to know or change about it.');
    if (!trimmed && !atts.length) return;
    const problem = problemWith(atts);
    if (problem) return showToast(problem);
    if (!command && needsModel()) {
        showToast('Choose a model first. Your message is saved in this chat.');
        screen.set('models');
        return;
    }
    // Whatever comes to the front meanwhile, this goes to the chat it was typed in.
    const chat = front();
    chatDraft.set('');
    if (pointed) {
        chatPointed.set(null);
        const app = appOf(pointed.app);
        trimmed = `${pointedContext(pointed.parts, { name: pointed.app, title: app?.entry.title ?? pointed.app })}\n\n${trimmed}`;
    }
    if (atts.length || chatAttachments().length) chatAttachments.set([]);
    const edit = editing();
    if (edit) {
        editing.set(null);
        return tryIt(chat.editAndResend(edit.id, trimmed), 'resend that message');
    }
    // A turn that starts from idle in a project: snapshot its files first, for rewinding them.
    const folder = project();
    if (folder && !chat.busy() && !/^[/!]/.test(trimmed)) {
        const n = userMessages().length;
        const session = chat.sessionFile();
        const commit = await snapshot(folder).catch(
            (e) => (console.warn(`snapshot: ${String(e)}`), null),
        );
        if (commit && session) await remember(session, n, commit);
    }
    if (atts.length) {
        const { message, images } = toPrompt(trimmed, atts);
        return chat.prompt(message, modeFor(other), images);
    }
    void submit(chat, trimmed, ui, modeFor(other));
}

const shownItems = computed(() => chatRows(pi.items()));

const titleOf = () => {
    const first = pi.items().find((i) => i.kind === 'user') as { text: string } | undefined;
    // The title the sidebar and its tab show (a name sedge gave it), else its own, else its start.
    // An Ask sedge chat's messages start with what it was told about the place: not shown.
    const file = pi.sessionFile();
    const listed = file
        ? chats()
              .flatMap((c) => [c, ...c.branches])
              .find((c) => c.path === file)?.title
        : undefined;
    const t = listed ?? pi.sessionName() ?? (first ? withoutContext(first.text) : 'New chat');
    return t.length > 60 ? `${t.slice(0, 60)}…` : t;
};

/** Where the chat works, in words. */
const whereWords = () =>
    project() ? `${projectName(project())} (${shortPaths(project()!)})` : "sedge's workspace";

/**
 * The project menu shows where the chat works. Before the first message it starts the chat over in the
 * other folder (the draft stays); after, it moves the chat (its session file) there.
 */
export function chooseProject() {
    const started = userMessages().length > 0;
    chooseOption(
        started ? 'Move this chat to…' : 'Where this chat works',
        [
            {
                value: '',
                label: 'No project',
                detail: "sedge's workspace. No project instructions or project skills.",
            },
            ...projectList().map((p) => ({
                value: p,
                label: projectName(p),
                detail: p.replace(/^\/Users\/[^/]+/, '~'),
            })),
            {
                value: '\0open',
                label: 'Open folder',
                detail: 'Choose a folder; it becomes a project in the sidebar.',
            },
        ],
        project() ?? '',
        (value) =>
            void (async () => {
                let to: string | null = value || null;
                if (value === '\0open') {
                    to = await chooseFolder();
                    if (!to) return;
                    addProject(to);
                }
                if (to === project()) return;
                if (started && pi.sessionFile()) {
                    const from = pi.sessionFile()!;
                    await chatMoved(from, to, await moveChat(from, to));
                } else await openIn(to);
                screen.set('chat');
            })().catch((e) => pi.fail("change the chat's folder", e)),
    );
}

/** Whether a command is still missing something you have to type. */
const needsMore = (s: Suggestion) =>
    !!s.args?.includes('<') || /^sedge (run|tell|approve|deny)$/.test(s.name);

type Mention = {
    key: string;
    label: string;
    detail: string;
    icon: IconName;
    insert?: string;
    choose?: boolean;
};

export function Chat() {
    const draft = chatDraft;
    let list: ListRef | undefined;
    // To the end when another chat opens and when you send something; a reply doesn't pull you back.
    const latest = computed(
        () => `${pi.sessionFile()} ${pi.items().findLast((i) => i.kind === 'user')?.id}`,
    );
    effect(() => {
        latest();
        setTimeout(() => list?.scrollToEnd({ animated: false }), 0);
    });
    /** A new chat, with nothing in it yet: the composer sits in the middle, under a greeting. */
    const noModel = needsModel;
    const fresh = computed(() => pi.items().length === 0 && !pi.opening() && !pi.busy());
    /** What this chat is about, when it was asked beside an app, a dashboard or a workflow. */
    const about = computed((): Made | null => {
        const place = chats().find((c) => c.path === pi.sessionFile())?.place;
        if (!place) return null;
        return place.kind === 'workflows'
            ? { kind: 'workflow', name: place.name ?? '' }
            : { kind: place.kind, name: place.name };
    });
    /**
     * The app this chat has to show beside it: the one it was asked about, else the last one it made.
     * The header's button shows and hides it, since a card far up a long chat is out of sight.
     */
    const chatApps = computed((): Made[] => {
        const names = [
            ...(about()?.kind === 'app' ? [about()!.name] : []),
            ...pi.items().flatMap((item) => {
                const made = item.kind === 'tool' ? madeBy(item) : null;
                return made?.kind === 'app' ? [made.name] : [];
            }),
        ];
        return [...new Set(names)].map((name) => ({ kind: 'app', name }));
    });
    const appShown = () => pi.beside()?.kind === 'app';
    /** The one the button names: the app shown beside the chat, else the latest. */
    const chatApp = () =>
        (appShown() && chatApps().find((a) => a.name === pi.beside()!.name)) ||
        chatApps().at(-1) ||
        null;
    const appTitle = (name: string) => appOf(name)?.entry.title ?? name;
    /** One app: shows or hides it. Several: a menu of them, in the order the chat met them. */
    const pickApp = () => {
        if (chatApps().length < 2) return appShown() ? pi.beside.set(null) : showBeside(chatApp()!);
        void Menu.popup([
            ...chatApps().map((app) => ({
                label: appTitle(app.name),
                checked: appShown() && pi.beside()!.name === app.name,
                onSelect: () => showBeside(app),
            })),
            ...(appShown()
                ? [
                      { type: 'separator' as const },
                      { label: 'Hide', onSelect: () => pi.beside.set(null) },
                  ]
                : []),
        ]);
    };
    // Opened from history with its app to show beside it: once this chat is the one open here.
    effect(() => {
        const file = pi.sessionFile();
        const want = file ? besideFor()[file] : undefined;
        if (!file || !want) return;
        const { [file]: _taken, ...rest } = besideFor();
        besideFor.set(rest);
        showBeside(want);
    });
    // You start a chat to type in it, so the cursor is there. Not under the welcome steps.
    effect(() => {
        newChats();
        if (fresh() && !onboardingOpen()) setTimeout(() => composer.field?.focus(), 0);
    });
    /** The room over a centred composer, for the list of commands or files that opens there. */
    const roomAbove = signal(0);
    const listHeight = () =>
        fresh() && roomAbove() ? Math.min(z(330), roomAbove() - S.xl) : z(330);
    /** The caret, as the field last reported it (for `@` at the caret). */
    const caretAt = signal(0);
    /** The text an open list was dismissed for (Esc); it reopens when the text changes. */
    const dismissed = signal<string | null>(null);
    const highlight = signal(0);
    const files = signal<Entry[]>([]);
    const lastEsc = { at: 0 };

    const at = () => mentionAt(draft(), Math.min(caretAt(), draft().length) || draft().length);
    effect(() => {
        if (at() && project()) void listFiles(project()!).then((list) => files.set(list));
    });
    const mentions = (): Mention[] | null => {
        const m = at();
        if (!m || dismissed() === draft()) return null;
        if (project())
            return fuzzy(m.query, files(), 10).map((e) => ({
                key: e.path,
                label: e.path.replace(/\/$/, '').split('/').pop()! + (e.dir ? '/' : ''),
                detail: e.path,
                icon: e.dir ? 'folder' : 'file',
                insert: mention(e.path),
            }));
        const q = m.query.toLowerCase();
        return [
            ...(prefs().recentFiles ?? [])
                .filter((f) => f.toLowerCase().includes(q))
                .slice(0, 8)
                .map((f) => ({
                    key: f,
                    label: f.split('/').pop()!,
                    detail: f.replace(/^\/Users\/[^/]+/, '~'),
                    icon: 'file' as IconName,
                    insert: mention(f),
                })),
            {
                key: '\0choose',
                label: 'Choose a file',
                detail: 'This chat has no project, so pick any file',
                icon: 'folder' as IconName,
                choose: true,
            },
        ];
    };
    // Kept between its inputs' changes: each row and key reads it, and it can be hundreds of models.
    const slash = signal<Suggestion[]>([]);
    effect(() => slash.set(dismissed() === draft() ? [] : suggest(pi, draft())));
    const listLength = () => mentions()?.length ?? slash().length;
    const popupList = listScroller(listHeight);
    /** Moves the highlight (clamped) and scrolls its row into view: rows are 30 points, a group's title above one about 22. */
    const moveHighlight = (to: number) => {
        highlight.set(Math.max(0, Math.min(listLength() - 1, to)));
        const ROW = z(30);
        const HEAD = z(22);
        let top = mentions() ? HEAD : 0;
        if (mentions()) top += highlight() * ROW;
        else {
            const list = slash();
            list.slice(0, highlight() + 1).forEach((s, i) => {
                if (s.group && list[i - 1]?.group !== s.group) top += HEAD;
                if (i < highlight()) top += ROW;
            });
        }
        popupList.show(top, ROW);
    };

    const insertMention = (text: string) => {
        const m = at();
        const d = draft();
        const end = Math.min(caretAt(), d.length) || d.length;
        const start = m ? m.start : end;
        const next = `${d.slice(0, start)}${text} ${d.slice(end)}`;
        draft.set(next);
        caret.restore.set(start + text.length + 1);
        setTimeout(() => caret.restore.set(null), 100);
    };
    const pickMention = (item: Mention) => {
        if (item.choose)
            return void chooseFile(workspaceDir).then((path) => {
                if (!path) return;
                setPref(
                    'recentFiles',
                    [path, ...(prefs().recentFiles ?? []).filter((f) => f !== path)].slice(0, 20),
                );
                insertMention(mention(path));
            });
        insertMention(item.insert!);
    };
    const complete = (s: Suggestion) => draft.set(`/${s.name} `);
    /**
     * Return or Tab with a list open: take the highlighted entry. Return also runs a command that
     * needs nothing more typed, as in the terminal.
     */
    const takeHighlighted = (tab = false) => {
        const m = mentions();
        if (m?.length) return (pickMention(m[Math.min(highlight(), m.length - 1)]!), true);
        const s = slash();
        const picked = s[Math.min(highlight(), s.length - 1)];
        if (!picked) return false;
        if (!tab && draft().trim() === `/${s[0]!.name}` && highlight() === 0) return false;
        if (tab || needsMore(picked)) complete(picked);
        else void sendComposer(`/${picked.name}`);
        return true;
    };
    effect(() => (draft(), highlight.set(0), popupList.top()));

    // Esc: closes an open list, cancels an edit, stops a run; twice on an empty box, rewinds.
    bindKeys(
        {
            escape: () => {
                if (listLength() > 0) return dismissed.set(draft());
                if (editing()) return (editing.set(null), draft.set(''));
                if (pi.busy()) return pi.abort();
                if (!draft().trim()) {
                    if (Date.now() - lastEsc.at < 600) rewindPicker.set(true);
                    lastEsc.at = Date.now();
                }
            },
        },
        { when: 'always' },
    );
    // ⌘↩ / Ctrl+↩: the other of queue and steer while a run goes; idle, it just sends.
    bindKeys({ 'mod+enter': () => void sendComposer(draft(), true) }, { when: 'always' });
    const queued = () => [
        ...pi.queue().steering.map((t) => ({ t, mode: 'steer' as const, label: 'Steering' })),
        ...pi
            .queue()
            .followUp.map((t) => ({ t, mode: 'followUp' as const, label: 'After this turn' })),
    ];
    const insertAtCaret = (text: string) => {
        const d = draft();
        const pos = Math.min(caretAt(), d.length) || d.length;
        const pad = pos > 0 && !/\s$/.test(d.slice(0, pos)) ? ' ' : '';
        draft.set(`${d.slice(0, pos)}${pad}${text} ${d.slice(pos)}`);
    };
    const selection = { start: 0, end: 0 };
    // Picking a command only prepares the draft. Keep any text already in the box.
    const chooseCommand = () => {
        const chat = front();
        chooseOption(
            'Commands',
            suggest(chat, '/')
                .filter((c) => c.source !== 'missing')
                .map((c) => ({
                    label: '/' + c.name,
                    value: c.name,
                    detail: c.hint,
                })),
            null,
            (name) => {
                if (front() !== chat) return;
                const next = '/' + name + ' ' + draft();
                draft.set(next);
                caret.restore.set(next.length);
                composer.field?.focus();
                setTimeout(() => caret.restore.set(null), 100);
            },
        );
    };
    const missing = () => pi.model() === '…' || /(^|\/)unknown$/.test(pi.model());
    const reasoning = () =>
        pi.thinking() === 'off' ? 'Quick replies' : `Reasoning · ${pi.thinking()}`;
    const thinkingAvailable = computed(
        () =>
            !missing() &&
            pi.models().find((m) => `${m.provider}/${m.id}` === pi.model())?.reasoning !== false,
    );
    const thinkingLabel = () =>
        pi.thinking() === 'off'
            ? 'Quick'
            : pi.thinking() === 'xhigh'
              ? 'Extra high'
              : pi.thinking().replace(/^./, (s) => s.toUpperCase());
    const chatWidth = signal(COLUMN);
    const narrow = () => chatWidth() < z(620);
    const small = () => chatWidth() < z(500);
    const plusMenu = () =>
        void Menu.popup([
            {
                label: 'Attach files or images',
                onSelect: () =>
                    void Picker.pickFiles({ multiple: true, limit: LIMITS.images })
                        .then(async (picked) =>
                            attach(
                                await Promise.all(
                                    picked.map((p) =>
                                        p.file && p.status === 'read'
                                            ? fromFile(p.file)
                                            : Promise.resolve({
                                                  id: `big${p.name}`,
                                                  name: p.name,
                                                  size: p.size,
                                                  mimeType: p.type,
                                                  kind: 'unsupported' as const,
                                                  problem: `Too big to send (${sizeWords(p.size)}).`,
                                              }),
                                    ),
                                ),
                            ),
                        )
                        .catch((e) => pi.fail('attach those files', e)),
            },
            ...(project()
                ? [{ label: 'Mention a project file (@)', onSelect: () => insertAtCaret('@') }]
                : [
                      {
                          label: 'Mention a file by path',
                          onSelect: () =>
                              pickMention({
                                  key: '',
                                  label: '',
                                  detail: '',
                                  icon: 'file' as IconName,
                                  choose: true,
                              }),
                      },
                  ]),
            { type: 'separator' },
            { label: 'Set up extensions…', onSelect: () => openChatExtensions() },
            { label: 'Browse commands…', onSelect: chooseCommand },
        ]);

    return (
        <View style={{ flex: 1, flexDirection: 'row' }}>
            <View style={{ flex: 1 }} onFileDrop={(e) => void attachFrom(e)}>
                <Header
                    title={titleOf()}
                    onRename={
                        pi.items().length
                            ? (name) =>
                                  void pi
                                      .request('set_session_name', { name })
                                      .then(() => pi.refreshSession())
                            : undefined
                    }
                    summary={
                        noModel()
                            ? 'Choose a model to start chatting.'
                            : missing()
                              ? undefined
                              : fresh() && !project()
                                ? undefined
                                : `${pi.modelName()} · ${reasoning()} · ${whereWords()}`
                    }
                >
                    <If when={chatApp()}>
                        <View
                            tooltip={tip(
                                chatApps().length > 1
                                    ? `The ${chatApps().length} apps this chat made or asked about`
                                    : appShown()
                                      ? 'Hide the app'
                                      : 'Show the app beside the chat',
                            )}
                        >
                            <Button
                                label={appTitle(chatApp()!.name)}
                                menu={chatApps().length > 1}
                                icon="panel"
                                tone={appShown() ? 'primary' : 'plain'}
                                onPress={pickApp}
                            />
                        </View>
                    </If>
                    <If when={project()}>
                        <View
                            tooltip={tip('Files, changes, output and a terminal for this project')}
                        >
                            <IconButton
                                name="panel"
                                label="Side panel"
                                onPress={() => panelOpen.set(!panelOpen())}
                            />
                        </View>
                    </If>
                    <View
                        tooltip={tip(
                            project()
                                ? `New chat in ${projectName(project())} (${key('mod+shift+n')})`
                                : `New chat (${key('mod+n')})`,
                        )}
                    >
                        <IconButton
                            name="newChat"
                            label="New chat"
                            onPress={() =>
                                void openIn(project()).catch((e) => pi.fail('start a new chat', e))
                            }
                        />
                    </View>
                </Header>
                <ChannelReminder />
                <If
                    when={fresh()}
                    else={
                        <List
                            // Only the rows near the window exist, so a long chat scrolls as a short one
                            // does. At the end it follows a reply as it streams; scrolled up, it stays put.
                            ref={(r) => (list = r)}
                            each={shownItems()}
                            keyExtractor={(i) => i.id}
                            estimatedItemSize={90}
                            initialScrollAtEnd
                            maintainVisibleContentPosition={{ autoscrollToBottomThreshold: 40 }}
                            contentStyle={{
                                paddingHorizontal: S.xl,
                                paddingTop: S.xl,
                                paddingBottom: S.lg,
                                gap: S.md,
                            }}
                            onFileDrop={(e) => void attachFrom(e)}
                            style={{ flex: 1 }}
                            header={
                                <If when={about()}>
                                    <View
                                        style={{
                                            width: '100%',
                                            maxWidth: COLUMN,
                                            alignSelf: 'center',
                                        }}
                                    >
                                        <MadeCard made={() => about()!} about />
                                    </View>
                                </If>
                            }
                        >
                            {(item) => (
                                <View
                                    onFileDrop={(e) => void attachFrom(e)}
                                    style={{ width: '100%', maxWidth: COLUMN, alignSelf: 'center' }}
                                >
                                    {/* The row is reused for other messages: one component per message. */}
                                    <Each of={[item()]} key={(i: ChatRow) => i.id}>
                                        {(i) => <TranscriptRow item={i} />}
                                    </Each>
                                </View>
                            )}
                        </List>
                    }
                >
                    {/* A share of the height, so the composer's top stays put as its text grows. */}
                    <View
                        onFileDrop={(e) => void attachFrom(e)}
                        onLayout={(e) => roomAbove.set(e.bounds.size.height)}
                        style={{
                            height: '42%',
                            flexShrink: 0,
                            justifyContent: 'flex-end',
                            alignItems: 'center',
                            paddingHorizontal: S.xl,
                            paddingBottom: S.lg,
                        }}
                    >
                        <Text
                            style={{
                                fontSize: z(22),
                                fontWeight: '600',
                                color: C().fg,
                                textAlign: 'center',
                                // The list of commands or files opens over it.
                                opacity: listLength() > 0 ? 0 : 1,
                            }}
                        >
                            {project()
                                ? `What shall we do in ${projectName(project())}?`
                                : 'What can sedge do for you?'}
                        </Text>
                    </View>
                </If>
                {/* Above the box in a chat; under it in a new one, whose box doesn't move. */}
                <If when={!fresh()}>
                    <McpProblems maxWidth={COLUMN} />
                </If>
                <If when={pi.busy()}>
                    <TurnStatus
                        session={front()}
                        maxWidth={COLUMN}
                        showQuestion={(id) => {
                            const index = shownItems().findIndex((item) => item.id === id);
                            if (index >= 0)
                                list?.scrollToIndex({ index, viewPosition: 0.5, animated: false });
                        }}
                    />
                </If>
                <If when={queued().length > 0}>
                    <View style={{ alignItems: 'center', paddingHorizontal: S.xl }}>
                        <View style={{ width: '100%', maxWidth: COLUMN, gap: S.xs }}>
                            <Each of={queued()}>
                                {(q) => (
                                    <View
                                        style={{
                                            flexDirection: 'row',
                                            gap: S.sm,
                                            alignItems: 'center',
                                            borderWidth: 1,
                                            borderColor: C().border,
                                            borderRadius: R.md,
                                            paddingLeft: S.md,
                                            paddingRight: S.xs,
                                            height: z(32),
                                            backgroundColor: C().raised,
                                        }}
                                    >
                                        <Text style={{ fontSize: T.meta, color: C().accent }}>
                                            {q().label}
                                        </Text>
                                        <Text
                                            style={{
                                                fontSize: T.ui,
                                                color: C().fg,
                                                flex: 1,
                                                numberOfLines: 1,
                                                textOverflow: 'ellipsis',
                                            }}
                                        >
                                            {q().t}
                                        </Text>
                                        <View
                                            tooltip={tip(
                                                'Edit: takes it out of the queue and into the box',
                                            )}
                                        >
                                            <IconButton
                                                name="edit"
                                                label="Edit"
                                                size={12}
                                                onPress={() =>
                                                    tryIt(
                                                        pi
                                                            .unqueue(q().mode, q().t)
                                                            .then(() => draft.set(q().t)),
                                                        'edit that message',
                                                    )
                                                }
                                            />
                                        </View>
                                        <View tooltip={tip('Remove from the queue')}>
                                            <IconButton
                                                name="x"
                                                label="Remove"
                                                size={12}
                                                onPress={() =>
                                                    tryIt(
                                                        pi.unqueue(q().mode, q().t),
                                                        'remove that message',
                                                    )
                                                }
                                            />
                                        </View>
                                    </View>
                                )}
                            </Each>
                            <View style={{ alignSelf: 'flex-end' }}>
                                <Button
                                    label="Clear queue"
                                    onPress={() => tryIt(pi.clearQueue(), 'clear the queue')}
                                />
                            </View>
                        </View>
                    </View>
                </If>
                <View onLayout={(e) => chatWidth.set(e.bounds.size.width)}>
                    <If when={listLength() > 0}>
                        <Keys
                            bindings={{
                                up: () => moveHighlight(highlight() - 1),
                                down: () => moveHighlight(highlight() + 1),
                                pageup: () => moveHighlight(highlight() - popupList.rows(z(30))),
                                pagedown: () => moveHighlight(highlight() + popupList.rows(z(30))),
                            }}
                        />
                        <View
                            style={{
                                alignItems: 'center',
                                paddingHorizontal: S.xl,
                                // Over the greeting in a new chat, so the composer doesn't move.
                                ...(fresh()
                                    ? { position: 'absolute', left: 0, right: 0, bottom: '100%' }
                                    : {}),
                            }}
                        >
                            <View
                                style={{
                                    width: '100%',
                                    maxWidth: COLUMN,
                                    borderWidth: 1,
                                    borderColor: C().border,
                                    borderRadius: R.md,
                                    backgroundColor: C().raised,
                                    paddingVertical: S.xs,
                                    boxShadow: '0 8px 24px rgba(0,0,0,0.25)',
                                }}
                            >
                                {/* Scrolls with the wheel or touchpad; ↑↓ and Page Up/Down keep the
                                highlighted row in view. */}
                                <Scroll
                                    ref={popupList.ref}
                                    onScroll={popupList.onScroll}
                                    style={{ maxHeight: listHeight() }}
                                >
                                    <If
                                        when={mentions()}
                                        else={
                                            <Each of={slash()} key={(s: Suggestion) => s.name}>
                                                {(s, index) => (
                                                    <View>
                                                        <If
                                                            when={
                                                                s().group &&
                                                                (index() === 0 ||
                                                                    slash()[index() - 1]?.group !==
                                                                        s().group)
                                                            }
                                                        >
                                                            <Text
                                                                style={{
                                                                    fontSize: z(11),
                                                                    fontWeight: '600',
                                                                    color: C().fg3,
                                                                    paddingHorizontal: S.md + S.xs,
                                                                    paddingTop:
                                                                        index() === 0 ? z(2) : S.sm,
                                                                    paddingBottom: z(2),
                                                                }}
                                                            >
                                                                {s().group!}
                                                            </Text>
                                                        </If>
                                                        <View
                                                            role="button"
                                                            onPress={() => complete(s())}
                                                            style={{
                                                                flexDirection: 'row',
                                                                gap: S.md,
                                                                alignItems: 'center',
                                                                paddingHorizontal: S.md,
                                                                height: z(30),
                                                                marginHorizontal: S.xs,
                                                                borderRadius: R.sm,
                                                                backgroundColor:
                                                                    index() === highlight()
                                                                        ? C().selected
                                                                        : 'transparent',
                                                            }}
                                                        >
                                                            <Text
                                                                style={{
                                                                    fontSize: T.ui,
                                                                    fontFamily: 'monospace',
                                                                    // A model's id needs the room.
                                                                    width: z(
                                                                        s().source ? 300 : 440,
                                                                    ),
                                                                    color: C().fg,
                                                                    numberOfLines: 1,
                                                                    textOverflow: 'ellipsis',
                                                                }}
                                                            >
                                                                {`/${s().name}`}
                                                                <Text style={{ color: C().fg3 }}>
                                                                    {s().args ? ` ${s().args}` : ''}
                                                                </Text>
                                                            </Text>
                                                            <Text
                                                                style={{
                                                                    fontSize: T.ui,
                                                                    color: C().fg2,
                                                                    flex: 1,
                                                                    numberOfLines: 1,
                                                                    textOverflow: 'ellipsis',
                                                                }}
                                                            >
                                                                {s().hint}
                                                            </Text>
                                                            <Text
                                                                style={{
                                                                    fontSize: z(11),
                                                                    color: SOURCE_COLOR[
                                                                        s().source ?? 'missing'
                                                                    ],
                                                                }}
                                                            >
                                                                {s().source === 'missing'
                                                                    ? 'terminal only'
                                                                    : (s().source ?? '')}
                                                            </Text>
                                                        </View>
                                                    </View>
                                                )}
                                            </Each>
                                        }
                                    >
                                        <Text
                                            style={{
                                                fontSize: z(11),
                                                fontWeight: '600',
                                                color: C().fg3,
                                                paddingHorizontal: S.md + S.xs,
                                                paddingTop: z(2),
                                                paddingBottom: z(2),
                                            }}
                                        >
                                            {project()
                                                ? `Files in ${projectName(project())}`
                                                : 'Recent files'}
                                        </Text>
                                        <Each of={mentions() ?? []} key={(m: Mention) => m.key}>
                                            {(m, index) => (
                                                <View
                                                    role="button"
                                                    onPress={() => pickMention(m())}
                                                    style={{
                                                        flexDirection: 'row',
                                                        gap: S.sm,
                                                        alignItems: 'center',
                                                        paddingHorizontal: S.md,
                                                        height: z(30),
                                                        marginHorizontal: S.xs,
                                                        borderRadius: R.sm,
                                                        backgroundColor:
                                                            index() === highlight()
                                                                ? C().selected
                                                                : 'transparent',
                                                    }}
                                                >
                                                    <Icon
                                                        name={m().icon}
                                                        size={14}
                                                        color={
                                                            m().icon === 'folder'
                                                                ? actionColor()
                                                                : C().fg2
                                                        }
                                                    />
                                                    <Text
                                                        style={{
                                                            fontSize: T.ui,
                                                            color: C().fg,
                                                            numberOfLines: 1,
                                                            textOverflow: 'ellipsis',
                                                            flexShrink: 0,
                                                            maxWidth: z(260),
                                                        }}
                                                    >
                                                        {m().label}
                                                    </Text>
                                                    <Text
                                                        style={{
                                                            fontSize: T.meta,
                                                            color: C().fg3,
                                                            flex: 1,
                                                            numberOfLines: 1,
                                                            textOverflow: 'ellipsis',
                                                        }}
                                                    >
                                                        {m().detail}
                                                    </Text>
                                                </View>
                                            )}
                                        </Each>
                                        <If when={(mentions() ?? []).length === 0}>
                                            <Text
                                                style={{
                                                    fontSize: T.ui,
                                                    color: C().fg3,
                                                    paddingHorizontal: S.md + S.xs,
                                                    paddingVertical: S.xs,
                                                }}
                                            >
                                                No file matches.
                                            </Text>
                                        </If>
                                    </If>
                                </Scroll>
                            </View>
                        </View>
                    </If>
                    <Composer
                        field={(r) => (composer.field = r)}
                        value={draft}
                        onChange={(v) => draft.set(v)}
                        canSend={() => chatAttachments().some((a) => a.kind !== 'unsupported')}
                        above={
                            <If when={chatAttachments().length > 0 || chatPointed()}>
                                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.sm }}>
                                    <Each
                                        of={chatPointed()?.parts ?? []}
                                        key={(p: PointedPart) => p.id}
                                    >
                                        {(p) => (
                                            <View
                                                tooltip={tip(
                                                    'Your message is about this part. Remove it',
                                                )}
                                            >
                                                <Chip
                                                    icon="pick"
                                                    label={`${chipLabel(p())} ×`}
                                                    active
                                                    onPress={() => {
                                                        const left = (
                                                            chatPointed()?.parts ?? []
                                                        ).filter((x) => x.id !== p().id);
                                                        chatPointed.set(
                                                            left.length
                                                                ? {
                                                                      app: chatPointed()!.app,
                                                                      parts: left,
                                                                  }
                                                                : null,
                                                        );
                                                    }}
                                                />
                                            </View>
                                        )}
                                    </Each>
                                    <Each of={chatAttachments()} key={(a: Attachment) => a.id}>
                                        {(a) => (
                                            <AttachmentChip
                                                a={a}
                                                onRemove={() =>
                                                    chatAttachments.set(
                                                        chatAttachments().filter(
                                                            (x) => x.id !== a().id,
                                                        ),
                                                    )
                                                }
                                            />
                                        )}
                                    </Each>
                                </View>
                            </If>
                        }
                        onPaste={(e) => {
                            if (e.files.length || e.uris.length)
                                return void attachFrom({
                                    files: e.files.map((f) => ({
                                        file: f,
                                        name: f.name,
                                        type: f.type,
                                        size: f.size,
                                    })),
                                    uris: e.uris,
                                });
                            if (e.tooLarge.length)
                                showToast(
                                    `${e.tooLarge[0]!.name} is too big to paste (${sizeWords(e.tooLarge[0]!.size)}).`,
                                );
                            if (!e.text) return;
                            // Very long text becomes an attachment, so the box stays readable; the rest goes in at the caret.
                            if (e.text.length > LIMITS.pasteAsFile)
                                return attach([fromText(e.text)]);
                            const d = draft();
                            const [from, to] = [
                                Math.min(selection.start, d.length),
                                Math.min(selection.end, d.length),
                            ];
                            draft.set(d.slice(0, from) + e.text + d.slice(to));
                            caret.restore.set(from + e.text.length);
                            setTimeout(() => caret.restore.set(null), 100);
                        }}
                        onSend={(t) => takeHighlighted() || void sendComposer(t)}
                        busy={pi.busy}
                        onStop={() => pi.abort()}
                        maxWidth={COLUMN}
                        banner={() =>
                            editing()
                                ? 'Editing: sending starts a branch from this message · Esc cancels'
                                : null
                        }
                        placeholder={
                            pi.busy()
                                ? enterMode() === 'steer'
                                    ? 'Steer the current turn'
                                    : 'Queue a message for after this turn'
                                : project()
                                  ? `Message sedge in ${projectName(project())}`
                                  : 'Message sedge or drop files here'
                        }
                        hint={() =>
                            listLength() > 0
                                ? mentions()
                                    ? `↑↓ choose · ${words.enter} or tab picks · ${key('escape')} closes`
                                    : `↑↓ choose · ${words.enter} runs · tab completes · ${key('escape')} closes`
                                : ''
                        }
                        caretTo={caret.restore}
                        onCaret={(where, end) => {
                            caret.at = where;
                            selection.start = where;
                            selection.end = end;
                            caretAt.set(where);
                            // Out of the field's update, so saving doesn't run inside it.
                            setTimeout(
                                () =>
                                    saveDraft(chatKey(), {
                                        ...drafts()[chatKey()],
                                        text: draft(),
                                        cursor: where,
                                    }),
                                0,
                            );
                        }}
                        onDrop={(e) => void attachFrom(e)}
                        onKeyPress={(key) => {
                            if (key === '\t') takeHighlighted(true);
                        }}
                        chips={
                            <>
                                <View
                                    tooltip={tip(
                                        'Attach files, set up extensions or browse commands',
                                    )}
                                >
                                    <Chip
                                        quiet
                                        round
                                        icon="plus"
                                        label=""
                                        accessibilityLabel="Attachments and chat options"
                                        onPress={plusMenu}
                                    />
                                </View>
                                <View tooltip={tip('Open an agent’s conversation in its own tab')}>
                                    <Chip
                                        quiet
                                        round={small()}
                                        icon="agent"
                                        label={small() ? '' : 'Agents'}
                                        accessibilityLabel="Agents"
                                        onPress={() => pickAgent()}
                                    />
                                </View>
                                <View
                                    tooltip={tip(
                                        project() ? projectName(project()) : 'Choose a project',
                                    )}
                                >
                                    <Chip
                                        quiet
                                        round={narrow()}
                                        icon="folder"
                                        label={
                                            narrow()
                                                ? ''
                                                : project()
                                                  ? projectName(project())
                                                  : 'Project'
                                        }
                                        accessibilityLabel={
                                            project()
                                                ? 'Project · ' + projectName(project())
                                                : 'Choose a project'
                                        }
                                        onPress={chooseProject}
                                    />
                                </View>
                                <View style={{ flex: 1 }} />
                                <View tooltip={tip(MODE_TIP[pi.chatMode()])}>
                                    <Chip
                                        quiet
                                        round={small()}
                                        icon={small() ? 'shield' : undefined}
                                        label={small() ? '' : MODE_LABEL[pi.chatMode()]}
                                        accessibilityLabel={`Permissions · ${MODE_LABEL[pi.chatMode()]}`}
                                        onPress={pickPermissions}
                                    />
                                </View>
                                <Chip
                                    quiet
                                    label={missing() ? 'Choose model' : pi.modelName() + ' ▾'}
                                    active={noModel()}
                                    onPress={() =>
                                        missing() ? screen.set('models') : ui.pickModel()
                                    }
                                />
                                <If when={thinkingAvailable()}>
                                    <View
                                        tooltip={tip(
                                            'Change how long the model thinks · ' + thinkingLabel(),
                                        )}
                                    >
                                        <Chip
                                            quiet
                                            round={small()}
                                            icon="brain"
                                            label={small() ? '' : thinkingLabel()}
                                            accessibilityLabel={'Reasoning · ' + thinkingLabel()}
                                            onPress={ui.pickThinking}
                                        />
                                    </View>
                                </If>
                            </>
                        }
                    />
                </View>
                <If when={fresh()}>
                    <Scroll style={{ flex: 1 }}>
                        <View
                            onFileDrop={(e) => void attachFrom(e)}
                            style={{
                                alignItems: 'center',
                                gap: S.md,
                                paddingHorizontal: S.lg,
                                paddingBottom: S.lg,
                            }}
                        >
                            <If when={noModel() && !!draft().trim()}>
                                <Text
                                    style={{ fontSize: T.ui, color: C().fg2, textAlign: 'center' }}
                                >
                                    Choose a model to send this message. Your draft is saved.
                                </Text>
                            </If>
                            <If when={!draft().trim() && !project() && !chatAttachments().length}>
                                <View
                                    style={{
                                        flexDirection: 'row',
                                        justifyContent: 'center',
                                        flexWrap: 'wrap',
                                        gap: S.sm,
                                    }}
                                >
                                    {FIRST_STEPS.map((s) => (
                                        <Press
                                            onPress={() => {
                                                draft.set(s.prompt);
                                                caret.at = s.prompt.length;
                                                caret.restore.set(s.prompt.length);
                                                composer.field?.focus();
                                                setTimeout(() => caret.restore.set(null), 100);
                                            }}
                                            accessibilityLabel={s.title}
                                            accessibilityHint={s.detail}
                                            tooltip={tip(s.detail)}
                                            focusVisibleStyle={focusRing()}
                                            hoverStyle={{ backgroundColor: C().hover }}
                                            style={{
                                                paddingHorizontal: S.md,
                                                paddingVertical: S.sm,
                                                borderRadius: R.md,
                                            }}
                                        >
                                            <Text style={{ fontSize: T.ui, color: C().fg2 }}>
                                                {s.title}
                                            </Text>
                                        </Press>
                                    ))}
                                </View>
                            </If>
                            <View style={{ width: '100%', marginTop: S.lg }}>
                                <McpProblems maxWidth={COLUMN} />
                            </View>
                        </View>
                    </Scroll>
                </If>
            </View>
            <If when={!appShown() && project() && panelOpen()}>
                <SidePanel root={project()!} onMention={insertAtCaret} />
            </If>
            <RewindSheets setDraft={(t) => draft.set(t)} />
            <If when={previewImage()}>
                <Dialog
                    animation="none"
                    accessibilityLabel={previewImage()!.name}
                    onOpenChange={({ open }) => !open && previewImage.set(null)}
                    backdropStyle={{ backgroundColor: 'rgba(0,0,0,0.7)' }}
                    style={{ flex: 1 }}
                >
                    <Keys bindings={{ escape: () => previewImage.set(null) }} />
                    <View
                        style={{
                            flex: 1,
                            alignItems: 'center',
                            justifyContent: 'center',
                            padding: S.xxl,
                        }}
                        onPress={() => previewImage.set(null)}
                    >
                        <Image
                            src={previewImage()!.src}
                            style={{
                                maxWidth: '100%',
                                maxHeight: '100%',
                                objectFit: 'contain',
                                borderRadius: R.md,
                            }}
                        />
                        <Text
                            style={{ marginTop: S.sm, fontSize: T.meta, color: '#ddd' }}
                        >{`${previewImage()!.name} · click or Esc to close`}</Text>
                    </View>
                </Dialog>
            </If>
        </View>
    );
}
