// The sidebar, in fixed and scrolling regions: a fixed top (traffic lights, New chat, Search, the
// screens); Agents, compact, with each agent's signal and subagent conversations nested under it;
// Chats filling the rest with its own scroll (pinned first, then by day, branches under their
// chat); a fixed footer (Settings, the status dot, Archived).
import { config } from './config';
import { daemonWords } from './lifecycle';
import { key, words } from './prefs';
import { openExternal } from './run';
import { dropDraft, hasDraft } from './drafts';
import { chooseOption } from './modelpicker';
import {
    addProject,
    checkMissing,
    chooseFolder,
    folderName,
    isDir,
    missing,
    moveChat,
    openIn,
    project,
    projectInfo,
    projectList,
    projectName,
    relocate,
    removeProject,
    setProjectInfo,
} from './projects';
import { effect, Image, Scroll, signal, Text, View, type ScrollRef } from 'nsh';
import { bindKeys } from './keys';
import { AlertDialog, Input } from 'nsh/base';
import { Menu, titleBar, type MenuItem } from 'nsh/desktop';
import logo from '../assets/tray-colour.png';
import { type Chat, chats, grouped } from './chats';
import { reloadApp } from './app-view';
import { deleteChat, meta, setArchived, setPinned, showToast } from './chatmeta';
import { askAboutApp, putAppOnDashboard, removeApp, renameApp } from './screens/app-screen';
import {
    askAboutDashboard,
    chooseBackground,
    reloadDashboard,
    removeDashboard,
    renameDashboard,
} from './screens/dashboard';
import { Icon, type IconName } from './glyphs';
import { activityTab } from './screens/activity';
import { activityAgent } from './screens/activity';
import { openAgent } from './screens/agent';
import { memoryAgent } from './screens/memory';
import { askNewAgent } from './screens/new-agent';
import { startChat } from './screens/chat';
import {
    appPage,
    apps,
    dashboardPage,
    dashboards,
    openApp,
    openDashboard,
    saveDashboard,
    type AppInfo,
    type Dashboard,
} from './apps';
import { selected } from './screens/conversations';
import { BAR, screen, sidebarOpen } from './shell';
import { front } from './sessions';
import { chatMoved } from './tabs';
import {
    agents,
    approvals,
    daemon,
    failure,
    ownerOf,
    pi,
    refresh,
    threadLabel,
    threads,
} from './store';
import { Popup } from './popup';
import { C, R, S, SEDGE, T, z, DANGER } from './theme';
import { DevBadge, IconButton, tip } from './ui';

export const switcherOpen = signal(false);
/** The chats list, for the dev command file to scroll. */
export const chatScroller: { ref?: ScrollRef } = {};
/** How far the chats list is scrolled, and where each day group starts in it. */
const chatsY = signal(0);
const groupTops = signal<Record<string, number>>({});
/** The group whose header is pinned now: the last one starting above the scroll position. */
const pinnedGroup = () => {
    if (chatsY() < 1) return null;
    const tops = Object.entries(groupTops()).sort((a, b) => a[1] - b[1]);
    return tops.filter(([, top]) => top <= chatsY() + 1).at(-1)?.[0] ?? null;
};
export const archivedOpen = signal(false);
/** DEV ONLY: shows one row's or header's hover state (by its title), for screenshots. */
export const devHover = signal<string | null>(null);

/**
 * Every sidebar row has this shape: one size, one icon column (only on rows with an icon), one text
 * edge. A nested row is indented by exactly one icon column plus its gap, so its text (or its icon)
 * starts where its parent's text does. Every trailing control sits in one right-hand column of
 * `TRAIL`-wide slots with the same inset, in rows and headers alike.
 */
const ROW = { height: 26, icon: 16, gap: 7, pad: 8, indent: 16 + 7, inset: 4, trail: 22 };

/** One trailing slot: a small square button (hover background) or a quiet mark. */
function Trail(props: {
    icon: IconName;
    label: string;
    onPress?: () => void;
    size?: number;
    color?: string;
}) {
    const hover = signal(false);
    return (
        <View
            role={props.onPress ? 'button' : undefined}
            accessibilityLabel={props.label}
            tooltip={tip(props.label)}
            onPress={props.onPress ? () => props.onPress!() : undefined}
            onMouseEnter={() => hover.set(true)}
            onMouseLeave={() => hover.set(false)}
            style={{
                width: z(ROW.trail),
                height: z(ROW.trail),
                flexShrink: 0,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: R.sm,
                backgroundColor: props.onPress && hover() ? C().hover : 'transparent',
            }}
        >
            <Icon
                name={props.icon}
                size={props.size ?? 12}
                color={props.color ?? (hover() && props.onPress ? C().fg : C().fg3)}
            />
        </View>
    );
}

/**
 * One row style for the whole sidebar (nav, agents, their conversations, projects, chats): the
 * title at the UI size, colour alone marks hierarchy, a soft highlight when selected or hovered,
 * and the trailing column (draft mark, badge, branch count, hover actions, "…", then the chevron).
 */
function SideRow(props: {
    icon?: IconName;
    /** Drawn in the icon column instead of `icon` (a project's emoji). */
    glyph?: string;
    iconColor?: string;
    title: string;
    full?: string;
    selected?: boolean;
    onPress: () => void;
    /** A double click (a project's inline rename). */
    onDoublePress?: () => void;
    menu?: () => MenuItem[];
    depth?: number;
    secondary?: boolean;
    /** Greyed: a project whose folder is gone. */
    dim?: boolean;
    badge?: number;
    shortcut?: string;
    branches?: number;
    chevron?: 'open' | 'closed';
    onChevron?: () => void;
    /** It has unsent text: a quiet pencil, as Mail marks drafts. */
    draft?: boolean;
    /** A button shown on hover (a project's "New chat"). */
    action?: { icon: IconName; label: string; onPress: () => void };
    /** Inline rename: the field shows instead of the title while this is set. */
    editing?: boolean;
    onRename?: (name: string | null) => void;
    /** A status dot in the last trailing slot, where other rows have their chevron. */
    status?: { color: string; label: string };
}) {
    const hovered = signal(false);
    const hover = () => hovered() || devHover() === props.title;
    const text = signal(props.title);
    const popup = (at?: { x: number; y: number }) =>
        props.menu && void Menu.popup(props.menu(), at);
    return (
        <View
            role="button"
            onPress={(e: { clickCount?: number }) =>
                e?.clickCount === 2 && props.onDoublePress ? props.onDoublePress() : props.onPress()
            }
            onMouseEnter={() => hovered.set(true)}
            onMouseLeave={() => hovered.set(false)}
            onContextMenu={props.menu ? (e) => popup(e.pagePosition) : undefined}
            tooltip={props.full && props.full !== props.title ? tip(props.full) : undefined}
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                height: z(ROW.height),
                flexShrink: 0,
                paddingLeft: z(ROW.pad + (props.depth ?? 0) * ROW.indent),
                paddingRight: z(ROW.inset),
                gap: z(ROW.gap),
                borderRadius: R.sm,
                opacity: props.dim ? 0.5 : 1,
                backgroundColor: props.selected
                    ? C().selected
                    : hover()
                      ? C().hover
                      : 'transparent',
            }}
        >
            {/* One icon box for every row: 16 × 16 at 100 %, the line icon (one set, one stroke) or an
          emoji drawn at the icon's size, not the text's; grey unless the row is selected or the
          project has a colour of its own (which tints only its folder). */}
            <If when={props.icon || props.glyph}>
                <View
                    style={{
                        width: z(ROW.icon),
                        height: z(ROW.icon),
                        flexShrink: 0,
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                >
                    <If
                        when={props.glyph}
                        else={
                            <Icon
                                name={props.icon!}
                                size={ROW.icon - 2}
                                color={props.iconColor ?? (props.selected ? C().fg : C().fg2)}
                            />
                        }
                    >
                        <Text
                            style={{
                                fontSize: z(ROW.icon - 4),
                                lineHeight: z(ROW.icon),
                                width: z(ROW.icon),
                                textAlign: 'center',
                            }}
                        >
                            {props.glyph!}
                        </Text>
                    </If>
                </View>
            </If>
            <If
                when={props.editing}
                else={
                    // The title fades into the row instead of an ellipsis.
                    <View
                        style={{
                            flex: 1,
                            overflow: 'hidden',
                            // The last 18 points fade out: from the right edge, transparent to
                            // black over 18px (NSH takes no calc()).
                            maskImage: 'linear-gradient(to left, transparent, black 18px)',
                        }}
                    >
                        <Text
                            style={{
                                fontSize: T.ui,
                                color: props.secondary ? C().fg2 : C().fg,
                                numberOfLines: 1,
                                textOverflow: 'clip',
                            }}
                        >
                            {props.title}
                        </Text>
                    </View>
                }
            >
                <Input
                    autoFocus
                    selectTextOnFocus
                    value={text()}
                    onChange={({ value }) => text.set(value)}
                    onSubmit={() => props.onRename?.(text().trim() || null)}
                    onBlur={() => props.onRename?.(text().trim() || null)}
                    submitBehavior="blurAndSubmit"
                    style={{
                        flex: 1,
                        fontSize: T.ui,
                        paddingHorizontal: z(4),
                        height: z(20),
                        borderWidth: 1,
                        borderColor: SEDGE,
                        borderRadius: R.xs,
                        backgroundColor: C().bg,
                        color: C().fg,
                    }}
                />
            </If>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: z(2), flexShrink: 0 }}>
                <If when={props.draft && !props.selected}>
                    <Trail icon="edit" size={11} label="Draft: you have unsent text here" />
                </If>
                <If when={props.badge}>
                    <View
                        style={{
                            minWidth: z(16),
                            height: z(16),
                            borderRadius: R.round(z(16)),
                            paddingHorizontal: z(4),
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: SEDGE,
                        }}
                    >
                        <Text style={{ fontSize: z(10), fontWeight: '600', color: C().onAccent }}>
                            {String(props.badge)}
                        </Text>
                    </View>
                </If>
                <If when={props.branches && !hover()}>
                    <View
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: z(2),
                            paddingHorizontal: z(3),
                        }}
                        tooltip={tip(`${props.branches} branch${props.branches === 1 ? '' : 'es'}`)}
                    >
                        <Icon name="branch" size={11} color={C().fg3} />
                        <Text style={{ fontSize: T.meta, color: C().fg3 }}>
                            {String(props.branches)}
                        </Text>
                    </View>
                </If>
                <If when={props.shortcut && hover()}>
                    <Text style={{ fontSize: T.meta, color: C().fg3, marginRight: z(4) }}>
                        {props.shortcut!}
                    </Text>
                </If>
                <If when={props.action && hover()}>
                    <Trail
                        icon={props.action!.icon}
                        label={props.action!.label}
                        onPress={() => props.action!.onPress()}
                    />
                </If>
                <If when={props.menu && (hover() || props.selected)}>
                    <Trail icon="more" size={13} label="More" onPress={() => popup()} />
                </If>
                <If when={props.chevron}>
                    <Trail
                        icon={props.chevron === 'open' ? 'chevronDown' : 'chevronRight'}
                        size={11}
                        label={props.chevron === 'open' ? 'Collapse' : 'Expand'}
                        onPress={() => props.onChevron?.()}
                    />
                </If>
                <If when={props.status}>
                    <View
                        accessibilityLabel={props.status!.label}
                        tooltip={tip(props.status!.label)}
                        style={{
                            width: z(ROW.trail),
                            height: z(ROW.trail),
                            flexShrink: 0,
                            alignItems: 'center',
                            justifyContent: 'center',
                        }}
                    >
                        <View
                            style={{
                                width: z(8),
                                height: z(8),
                                borderRadius: R.round(z(8)),
                                backgroundColor: props.status!.color,
                            }}
                        />
                    </View>
                </If>
            </View>
        </View>
    );
}

const NavItem = (props: {
    icon: IconName;
    label: string;
    selected?: boolean;
    onPress: () => void;
    trailing?: string;
    badge?: number;
    status?: { color: string; label: string };
    /** Its context menu (a right-click, or Control-click). */
    menu?: () => MenuItem[];
    /** Renaming in place: the field shows instead of the label while this is set. */
    editing?: boolean;
    onRename?: (name: string | null) => void;
}) => (
    <SideRow
        icon={props.icon}
        title={props.label}
        selected={props.selected}
        onPress={props.onPress}
        shortcut={props.trailing}
        badge={props.badge}
        status={props.status}
        menu={props.menu}
        editing={props.editing}
        onRename={props.onRename}
    />
);

/** The app or dashboard being renamed in place (`a:<name>`, `d:<name>`). */
const renamingApp = signal<string | null>(null);

/** A dashboard's menu in the sidebar: what its own More has, and renaming in place. */
const dashboardMenu = (name: string): MenuItem[] => [
    { label: 'Open', onSelect: () => openDashboard(name) },
    { label: 'Rename', onSelect: () => renamingApp.set(`d:${name}`) },
    { label: 'Background…', onSelect: () => chooseBackground(name) },
    { label: 'Ask sedge…', onSelect: () => askAboutDashboard(name) },
    { label: 'Reload', onSelect: () => reloadDashboard(name) },
    { type: 'separator' },
    { label: 'Remove dashboard', onSelect: () => removeDashboard(name) },
];

/** An app's menu in the sidebar: what its own More has, and renaming in place. */
const appMenu = (name: string): MenuItem[] => [
    { label: 'Open', onSelect: () => openApp(name) },
    { label: 'Rename', onSelect: () => renamingApp.set(`a:${name}`) },
    { label: 'Put on a dashboard…', onSelect: () => putAppOnDashboard(name) },
    { label: 'Ask sedge…', onSelect: () => askAboutApp(name) },
    { label: 'Reload', onSelect: () => reloadApp(name) },
    { type: 'separator' },
    { label: 'Remove app…', onSelect: () => removeApp(name) },
];

/**
 * A section header, on the rows' grid: its label where row text starts, its trailing controls in
 * the rows' trailing column (a hover action such as "+", then the collapse chevron). `sticky` pins
 * it to the top of its scroll view while its group scrolls under it.
 */
function Section(props: {
    label: string;
    action?: { icon: IconName; label: string; onPress: () => void };
    onPress?: () => void;
    open?: boolean;
    sticky?: boolean;
    pinned?: boolean;
}) {
    const hovered = signal(false);
    const hover = () => hovered() || devHover() === props.label;
    return (
        <View
            role={props.onPress ? 'button' : undefined}
            onPress={props.onPress}
            onMouseEnter={() => hovered.set(true)}
            onMouseLeave={() => hovered.set(false)}
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: z(2),
                height: z(props.sticky ? 30 : 26),
                paddingTop: z(props.sticky ? 4 : 0),
                paddingLeft: z(ROW.pad),
                paddingRight: z(ROW.inset),
                flexShrink: 0,
                marginTop: z(props.sticky ? 0 : 6),
                // Pinned, it is transparent at rest (just like an unpinned header); only while rows scroll
                // underneath does it take the sidebar's colour, with a soft fade below it.
                ...(props.sticky
                    ? {
                          position: 'sticky' as const,
                          top: 0,
                          zIndex: 1,
                          backgroundColor: props.pinned ? C().sidebarSolid : 'transparent',
                      }
                    : {}),
            }}
        >
            <If when={props.pinned}>
                <View
                    style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        bottom: -z(10),
                        height: z(10),
                        backgroundImage: `linear-gradient(to bottom, ${C().sidebarFade}, transparent)`,
                    }}
                />
            </If>
            <Text style={{ flex: 1, fontSize: T.meta, fontWeight: '600', color: C().fg3 }}>
                {props.label}
            </Text>
            <If when={props.action && hover()}>
                <Trail
                    icon={props.action!.icon}
                    label={props.action!.label}
                    onPress={() => props.action!.onPress()}
                />
            </If>
            <If when={props.open !== undefined}>
                <Trail
                    icon={props.open ? 'chevronDown' : 'chevronRight'}
                    size={10}
                    label={props.open ? 'Collapse' : 'Expand'}
                    onPress={props.onPress}
                />
            </If>
        </View>
    );
}

const openChat = (c: Chat) => {
    void openIn(c.project, c.path);
};

/** Moves a chat (not the open one, or the open one) to another project, or out of projects. */
function moveToProject(chat: Chat) {
    chooseOption(
        'Move this chat to…',
        [
            { value: '', label: 'No project', detail: "sedge's workspace" },
            ...projectList().map((p) => ({
                value: p,
                label: projectName(p),
                detail: p.replace(/^\/Users\/[^/]+/, '~'),
            })),
        ],
        chat.project ?? '',
        (value) =>
            void (async () => {
                const to = value || null;
                if (to === chat.project) return;
                const moved = await moveChat(chat.path, to);
                await chatMoved(chat.path, to, moved);
                pi.sessionsChanged.set(pi.sessionsChanged() + 1);
            })().catch((e) => pi.fail('move that chat', e)),
    );
}

export async function openFolder() {
    const path = await chooseFolder();
    if (!path) return;
    addProject(path);
    await openIn(path);
    screen.set('chat');
}

async function renameChat(chat: Chat) {
    const { action, value } = await AlertDialog.show({
        title: 'Rename chat',
        actions: [
            { id: 'cancel', label: 'Cancel', role: 'cancel' },
            { id: 'ok', label: 'Rename', role: 'default' },
        ],
        input: { defaultValue: chat.title, required: true, selectTextOnFocus: true },
    });
    if (action !== 'ok' || !value?.trim()) return;
    // The session names the chat it has open, so open it first.
    await openIn(chat.project, chat.path);
    const open = front();
    await open.request('set_session_name', { name: value.trim() });
    await open.refreshSession();
}

export function chatMenu(chat: Chat): MenuItem[] {
    const pinned = meta().pinned.includes(chat.path);
    const archived = meta().archived.includes(chat.path);
    return [
        { label: 'Rename…', onSelect: () => void renameChat(chat) },
        {
            label: 'Branch',
            onSelect: () =>
                void (async () => {
                    await openIn(chat.project, chat.path);
                    const open = front();
                    await open.request('clone');
                    await open.reload();
                })(),
        },
        { label: pinned ? 'Unpin' : 'Pin', onSelect: () => void setPinned(chat, !pinned) },
        { label: 'Move to project…', onSelect: () => moveToProject(chat) },
        { type: 'separator' },
        {
            label: archived ? 'Unarchive' : 'Archive',
            shortcut: 'mod+shift+a',
            onSelect: () => void setArchived(chat, !archived),
        },
        {
            label: 'Delete…',
            shortcut: 'mod+backspace',
            destructive: true,
            onSelect: () => void deleteChat(chat),
        },
    ];
}

/**
 * An agent's conversations (the daemon keeps them): the agent's own row opens it, its settings, what
 * it did and what it remembers, and removes it; a signal's or subagent's conversation under it opens
 * that one, and its agent's activity and settings.
 */
function threadMenu(thread: string): MenuItem[] {
    const owner = ownerOf(thread);
    const own = thread === 'main' || thread === `agent:${owner}`;
    const named = owner === 'main' ? 'sedge' : owner;
    return [
        {
            label: own ? 'Open conversation' : 'Open',
            onSelect: () => (selected.set(thread), screen.set('conversations')),
        },
        { label: own ? 'Settings…' : `${named}'s settings…`, onSelect: () => openAgent(owner) },
        {
            label: own ? 'Activity' : `${named}'s activity`,
            onSelect: () => (activityAgent.set(owner), screen.set('activity')),
        },
        ...(own
            ? [
                  {
                      label: 'Memory',
                      onSelect: () => (memoryAgent.set(owner), screen.set('memory')),
                  },
              ]
            : []),
        ...(own && owner !== 'main'
            ? [
                  { type: 'separator' as const },
                  { label: 'Remove agent…', onSelect: () => void removeAgent(owner) },
              ]
            : []),
    ];
}

/** Removes an agent, after asking: its channels and signals go back to sedge, its memory stays. */
async function removeAgent(name: string) {
    const { action } = await AlertDialog.show({
        title: `Remove the agent "${name}"?`,
        description:
            'Its channels and signals go back to sedge and its timers stop. Its conversation and its memory folder stay.',
        actions: [
            { id: 'cancel', label: 'Cancel', role: 'cancel' },
            { id: 'remove', label: 'Remove', role: 'destructive' },
        ],
    });
    if (action !== 'remove') return;
    try {
        await daemon.call('RemoveAgent', { name });
        await refresh();
        if (screen() === 'conversations' && ownerOf(selected() ?? '') === name)
            selected.set('main');
    } catch (e) {
        showToast(failure(e));
    }
}

/** The open chat, for the keyboard shortcuts. */
export function currentChat(): Chat | undefined {
    const file = pi.sessionFile();
    for (const c of chats()) {
        if (c.path === file) return c;
        const b = c.branches.find((x) => x.path === file);
        if (b) return b;
    }
    return undefined;
}

bindKeys(
    {
        backspace: () => screen() === 'chat' && currentChat() && void deleteChat(currentChat()!),
        'mod+backspace': () => currentChat() && void deleteChat(currentChat()!),
        'mod+shift+a': () => currentChat() && void setArchived(currentChat()!, true),
    },
    { when: 'notEditing' },
);

function ChatTree(props: { chat: () => Chat; depth?: number }) {
    const open = signal(false);
    const c = props.chat;
    const visibleBranches = () => c().branches.filter((b) => !meta().archived.includes(b.path));
    return (
        <View style={{ gap: z(1) }}>
            <SideRow
                depth={props.depth}
                title={c().title}
                full={c().full}
                selected={screen() === 'chat' && pi.sessionFile() === c().path}
                onPress={() => openChat(c())}
                menu={() => chatMenu(c())}
                draft={hasDraft(c().path)}
                branches={visibleBranches().length || undefined}
                chevron={visibleBranches().length ? (open() ? 'open' : 'closed') : undefined}
                onChevron={() => open.set(!open())}
            />
            <If when={open()}>
                <Each of={visibleBranches()} key={(b: Chat) => b.path}>
                    {(b) => (
                        <SideRow
                            depth={(props.depth ?? 0) + 1}
                            secondary
                            title={b().title}
                            full={b().full}
                            selected={screen() === 'chat' && pi.sessionFile() === b().path}
                            onPress={() => openChat(b())}
                            menu={() => chatMenu(b())}
                            draft={hasDraft(b().path)}
                        />
                    )}
                </Each>
            </If>
        </View>
    );
}

/** An agent's row, with the chevron that opens its signal and subagent conversations under it. */
function AgentTree(props: { name: () => string }) {
    const open = signal(true);
    const base = () => (props.name() === 'main' ? 'main' : `agent:${props.name()}`);
    const children = () =>
        threads().filter((t) => t !== base() && t.includes('#') && ownerOf(t) === props.name());
    return (
        <View style={{ gap: z(1) }}>
            <SideRow
                icon="agent"
                title={threadLabel(base())}
                selected={screen() === 'conversations' && selected() === base()}
                onPress={() => (selected.set(base()), screen.set('conversations'))}
                menu={() => threadMenu(base())}
                draft={hasDraft(`thread:${base()}`)}
                chevron={children().length ? (open() ? 'open' : 'closed') : undefined}
                onChevron={() => open.set(!open())}
            />
            <If when={open()}>
                <Each of={children()}>
                    {(t) => (
                        <SideRow
                            depth={1}
                            secondary
                            icon={t().includes('#sub:') ? 'thread' : 'signal'}
                            title={threadLabel(t())}
                            full={threadLabel(t())}
                            selected={screen() === 'conversations' && selected() === t()}
                            onPress={() => (selected.set(t()), screen.set('conversations'))}
                            menu={() => threadMenu(t())}
                            draft={hasDraft(`thread:${t()}`)}
                        />
                    )}
                </Each>
            </If>
        </View>
    );
}

/** A project: its row (its name, emoji or colour; New chat on hover; a menu), its chats under it. */
const projectOpen = signal<Record<string, boolean>>({});
const renaming = signal<string | null>(null);
const COLOURS: Array<[string, string]> = [
    ['Green', SEDGE],
    ['Blue', '#58a6ff'],
    ['Violet', '#bc8cff'],
    ['Orange', '#f0883e'],
    ['Red', DANGER],
    ['Yellow', '#d29922'],
];
const EMOJI = ['🌿', '🌱', '📓', '🛠️', '📦', '🧪', '🚀', '📊', '🎨', '🏡'];

async function locate(path: string) {
    const to = await chooseFolder();
    if (to) await relocate(path, to);
}

function ProjectTree(props: { path: () => string; chats: () => Chat[] }) {
    const open = () => projectOpen()[props.path()] ?? true;
    const all = signal(false);
    const gone = () => !!missing()[props.path()];
    const info = () => projectInfo(props.path());
    const shown = () => (all() ? props.chats() : props.chats().slice(0, 5));
    const newChat = () => void openIn(props.path()).then(() => screen.set('chat'));
    const menu = (): MenuItem[] =>
        gone()
            ? [
                  { label: 'Locate…', onSelect: () => void locate(props.path()) },
                  { label: 'Remove from sidebar', onSelect: () => removeProject(props.path()) },
              ]
            : [
                  { label: 'New chat in project', shortcut: 'mod+shift+n', onSelect: newChat },
                  { type: 'separator' },
                  { label: 'Rename…', onSelect: () => renaming.set(props.path()) },
                  {
                      label: 'Icon',
                      submenu: [
                          {
                              label: 'Folder',
                              checked: !info().emoji && !info().color,
                              onSelect: () =>
                                  setProjectInfo(props.path(), { emoji: '', color: '' }),
                          },
                          { type: 'separator' },
                          ...COLOURS.map(([name, hex]) => ({
                              label: name,
                              checked: info().color === hex && !info().emoji,
                              onSelect: () =>
                                  setProjectInfo(props.path(), { color: hex, emoji: '' }),
                          })),
                          { type: 'separator' },
                          ...EMOJI.map((e) => ({
                              label: e,
                              checked: info().emoji === e,
                              onSelect: () => setProjectInfo(props.path(), { emoji: e }),
                          })),
                      ],
                  },
                  {
                      label:
                          config.os === 'linux'
                              ? 'Open the folder'
                              : `Show in ${words.fileManager}`,
                      onSelect: () => void openExternal(props.path()),
                  },
                  { type: 'separator' },
                  { label: 'Remove from sidebar', onSelect: () => removeProject(props.path()) },
              ];
    return (
        <View style={{ gap: z(1) }}>
            <SideRow
                icon="folder"
                glyph={info().emoji}
                iconColor={info().color}
                title={projectName(props.path())}
                full={gone() ? `${props.path()} — folder not found` : props.path()}
                dim={gone()}
                selected={
                    screen() === 'chat' &&
                    project() === props.path() &&
                    !props.chats().some((c) => c.path === pi.sessionFile())
                }
                onPress={() =>
                    gone()
                        ? void locate(props.path())
                        : projectOpen.set({ ...projectOpen(), [props.path()]: !open() })
                }
                onDoublePress={() => renaming.set(props.path())}
                editing={renaming() === props.path()}
                onRename={(name) => {
                    renaming.set(null);
                    setProjectInfo(props.path(), {
                        name: name && name !== folderName(props.path()) ? name : '',
                    });
                }}
                menu={menu}
                action={
                    gone()
                        ? {
                              icon: 'search',
                              label: 'Locate the folder',
                              onPress: () => void locate(props.path()),
                          }
                        : {
                              icon: 'newChat',
                              label: `New chat in ${projectName(props.path())}`,
                              onPress: newChat,
                          }
                }
                chevron={gone() ? undefined : open() ? 'open' : 'closed'}
                onChevron={() => projectOpen.set({ ...projectOpen(), [props.path()]: !open() })}
            />
            <If when={open() && !gone()}>
                <If when={props.chats().length === 0}>
                    <View
                        style={{
                            height: z(ROW.height),
                            justifyContent: 'center',
                            paddingLeft: z(ROW.pad + ROW.indent),
                        }}
                    >
                        <Text style={{ fontSize: T.meta, color: C().fg3 }}>No chats yet</Text>
                    </View>
                </If>
                <Each of={shown()} key={(c: Chat) => c.path}>
                    {(c) => <ChatTree chat={c} depth={1} />}
                </Each>
                <If when={props.chats().length > 5}>
                    <View
                        role="button"
                        onPress={() => all.set(!all())}
                        style={{
                            paddingLeft: z(ROW.pad + ROW.indent),
                            height: z(ROW.height),
                            justifyContent: 'center',
                        }}
                    >
                        <Text style={{ fontSize: T.meta, color: C().fg3 }}>
                            {all() ? 'Show fewer' : `Show all ${props.chats().length}`}
                        </Text>
                    </View>
                </If>
            </If>
        </View>
    );
}

const projectsOpen = signal(true);
effect(() => (projectList(), void checkMissing()));

const showMore = signal(false);
const workspaceOpen = signal(true);
const agentsOpen = signal(true);
const appsOpen = signal(true);

/** A chat asking sedge for an app, or a new dashboard (a page of apps, empty, to fill). */
const newAppMenu = () =>
    void Menu.popup([
        {
            label: 'New app…',
            onSelect: () => startChat('Make me an app: '),
        },
        {
            label: 'New dashboard',
            onSelect: () => {
                const taken = dashboards();
                let name = 'dashboard';
                for (let n = 2; taken[name]; n++) name = `dashboard-${n}`;
                void saveDashboard(name, { title: 'Dashboard', tiles: [] }).then(() =>
                    openDashboard(name),
                );
            },
        },
    ]);

/** sedge's state, as the dot in the Settings row shows it: the Settings card's (daemon-view.ts). */
function daemonState(): { color: string; label: string } {
    const w = daemonWords();
    if (w.dot === 'ok' && pi.state() !== 'exited')
        return { color: SEDGE, label: `sedge: ${w.title.toLowerCase()}` };
    if (w.dot === 'down' || pi.state() === 'exited')
        return { color: DANGER, label: `sedge: ${w.title.toLowerCase()}. ${w.detail}` };
    return { color: '#d29922', label: 'sedge is starting…' };
}

/**
 * The sidebar's filter: words that narrow chats (by title), projects (by name, or a chat in them)
 * and agents (by name), and which chats to show at all.
 */
export const sidebarFilter = signal<{ text: string; only: 'all' | 'drafts' | 'loose' }>({
    text: '',
    only: 'all',
});
const filtering = () => !!sidebarFilter().text.trim() || sidebarFilter().only !== 'all';
const fits = (title: string) =>
    title.toLowerCase().includes(sidebarFilter().text.trim().toLowerCase());
const chatFits = (c: Chat) =>
    fits(c.title) &&
    (sidebarFilter().only !== 'drafts' || hasDraft(c.path)) &&
    (sidebarFilter().only !== 'loose' || c.project === null);

function FilterRow() {
    const options: Array<['all' | 'drafts' | 'loose', string]> = [
        ['all', 'All chats'],
        ['drafts', 'With a draft'],
        ['loose', 'Outside projects'],
    ];
    return (
        <View
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: z(4),
                marginHorizontal: z(ROW.pad - 2),
                marginVertical: z(4),
                paddingLeft: z(6),
                height: z(26),
                borderRadius: R.sm,
                backgroundColor: C().sunken,
            }}
        >
            <Icon name="search" size={11} color={C().fg3} />
            <Input
                value={sidebarFilter().text}
                onChange={({ value }) => sidebarFilter.set({ ...sidebarFilter(), text: value })}
                placeholder="Filter"
                accessibilityLabel="Filter chats, projects and agents"
                style={{
                    flex: 1,
                    fontSize: T.ui,
                    padding: 0,
                    borderWidth: 0,
                    backgroundColor: 'transparent',
                    color: C().fg,
                    placeholderColor: C().fg3,
                }}
            />
            <View tooltip={tip('Which chats to show')}>
                <Trail
                    icon="sliders"
                    size={12}
                    label="Which chats to show"
                    color={sidebarFilter().only === 'all' ? undefined : SEDGE}
                    onPress={() =>
                        void Menu.popup(
                            options.map(([value, label]) => ({
                                label,
                                checked: sidebarFilter().only === value,
                                onSelect: () =>
                                    sidebarFilter.set({ ...sidebarFilter(), only: value }),
                            })),
                        )
                    }
                />
            </View>
            <If when={filtering()}>
                <Trail
                    icon="x"
                    size={11}
                    label="Clear the filter"
                    onPress={() => sidebarFilter.set({ text: '', only: 'all' })}
                />
            </If>
        </View>
    );
}

export function Sidebar(props: { onNewChat: () => void; onSettings: () => void }) {
    const live = () => chats().filter((c) => !meta().archived.includes(c.path) && chatFits(c));
    const pinned = () => live().filter((c) => meta().pinned.includes(c.path));
    // Chats with no project go by day; a project's chats sit under the project.
    const rest = () => live().filter((c) => !meta().pinned.includes(c.path) && c.project === null);
    const inProject = (p: string) =>
        live().filter((c) => !meta().pinned.includes(c.path) && c.project === p);
    // A new chat with unsent text and nothing sent yet: kept as a row until its draft is discarded.
    const newDraft = () => hasDraft('new') && !(screen() === 'chat' && pi.items().length === 0);
    const dropFolders = (uris: string[]) =>
        void (async () => {
            for (const u of uris.filter((u) => u.startsWith('file:'))) {
                const path = decodeURIComponent(u.replace(/^file:\/\//, '')).replace(/\/$/, '');
                if (await isDir(path)) addProject(path);
            }
        })();
    const shown = () => (showMore() ? rest() : rest().slice(0, 20));
    return (
        <View
            style={{
                width: z(244),
                backgroundColor: C().sidebar,
                borderRightWidth: 1,
                borderColor: C().border,
            }}
            onFileDrop={(e) => dropFolders(e.uris)}
        >
            {/* macOS: the fixed top bar the traffic lights sit in; it drags the window. Under a
                system title bar (Windows, Linux) there's none: the title bar already shows the
                app's icon and name, the sidebar starts with New chat, and the sidebar toggle is in
                each screen's header. */}
            <If
                when={config.hiddenTitleBar}
                else={<View style={{ height: S.sm, flexShrink: 0 }} />}
            >
                <View
                    desktop={{ windowDrag: true }}
                    style={{
                        height: BAR,
                        flexDirection: 'row',
                        alignItems: 'center',
                        paddingLeft: titleBar().left + S.xs,
                        paddingRight: S.sm,
                        flexShrink: 0,
                    }}
                >
                    <Image src={logo} style={{ width: z(14), height: z(14), opacity: 0.9 }} />
                    <DevBadge />
                    <View style={{ flex: 1 }} />
                    <View tooltip={tip(`Hide the sidebar (${key('mod+\\')})`)}>
                        <IconButton
                            name="sidebar"
                            label="Hide the sidebar"
                            onPress={() => sidebarOpen.set(false)}
                        />
                    </View>
                </View>
            </If>
            <View style={{ paddingHorizontal: z(6), gap: z(1), flexShrink: 0 }}>
                <NavItem
                    icon="newChat"
                    label="New chat"
                    trailing={key('mod+n')}
                    onPress={props.onNewChat}
                />
                <NavItem
                    icon="thread"
                    label="Search"
                    trailing={key('mod+k')}
                    onPress={() => switcherOpen.set(true)}
                />
                <FilterRow />
                <Section
                    label="Workspace"
                    open={workspaceOpen()}
                    onPress={() => workspaceOpen.set(!workspaceOpen())}
                />
                <If when={workspaceOpen()}>
                    <NavItem
                        icon="gauge"
                        label="Overview"
                        selected={screen() === 'overview'}
                        onPress={() => screen.set('overview')}
                    />
                    <NavItem
                        icon="inbox"
                        label="Activity"
                        selected={screen() === 'activity'}
                        badge={approvals().length || undefined}
                        onPress={() => {
                            if (approvals().length) activityTab.set('Approvals');
                            screen.set('activity');
                        }}
                    />
                    <NavItem
                        icon="chat"
                        label="Channels"
                        selected={screen() === 'channels'}
                        onPress={() => screen.set('channels')}
                    />
                    <NavItem
                        icon="signal"
                        label="Signals"
                        selected={screen() === 'signals'}
                        onPress={() => screen.set('signals')}
                    />
                    <NavItem
                        icon="workflow"
                        label="Workflows"
                        selected={screen() === 'workflows'}
                        onPress={() => screen.set('workflows')}
                    />
                    <NavItem
                        icon="output"
                        label="Browser"
                        selected={screen() === 'browser'}
                        onPress={() => screen.set('browser')}
                    />
                    <NavItem
                        icon="memory"
                        label="Memory"
                        selected={screen() === 'memory'}
                        onPress={() => screen.set('memory')}
                    />
                    <NavItem
                        icon="brain"
                        label="Models"
                        selected={screen() === 'models'}
                        onPress={() => screen.set('models')}
                    />
                    <NavItem
                        icon="plug"
                        label="Connectors"
                        selected={screen() === 'connectors'}
                        onPress={() => screen.set('connectors')}
                    />
                    <NavItem
                        icon="sliders"
                        label="Configuration"
                        selected={screen() === 'configuration'}
                        onPress={() => screen.set('configuration')}
                    />
                    <NavItem
                        icon="file"
                        label="Manual"
                        selected={screen() === 'manual'}
                        onPress={() => screen.set('manual')}
                    />
                </If>
            </View>
            {/* Agents: compact, scrolling on its own only when there are many. */}
            <View
                style={{
                    paddingHorizontal: z(6),
                    marginTop: z(4),
                    flexShrink: 0,
                    overflow: 'hidden',
                }}
            >
                <Section
                    label="Agents"
                    open={agentsOpen()}
                    onPress={() => agentsOpen.set(!agentsOpen())}
                    action={{
                        icon: 'plus',
                        label: 'New agent',
                        onPress: () => askNewAgent(),
                    }}
                />
                <If when={agentsOpen()}>
                    <Scroll style={{ maxHeight: z(190) }}>
                        <View style={{ gap: z(1) }}>
                            <Each
                                of={agents()
                                    .map((a) => a.name)
                                    .filter((n) => fits(n === 'main' ? 'sedge' : n))}
                            >
                                {(name) => <AgentTree name={name} />}
                            </Each>
                        </View>
                    </Scroll>
                </If>
            </View>
            {/* Apps: dashboards first, then the apps listed in the sidebar. */}
            <View style={{ paddingHorizontal: z(6), flexShrink: 0, overflow: 'hidden' }}>
                <Section
                    label="Apps"
                    open={appsOpen()}
                    onPress={() => appsOpen.set(!appsOpen())}
                    action={{ icon: 'plus', label: 'New app or dashboard', onPress: newAppMenu }}
                />
                <If when={appsOpen()}>
                    <Scroll style={{ maxHeight: z(220) }}>
                        <View style={{ gap: z(1) }}>
                            <Each
                                of={Object.entries(dashboards()).filter(([, d]) => fits(d.title))}
                                key={([name]: [string, Dashboard]) => `d:${name}`}
                            >
                                {(entry) => (
                                    <NavItem
                                        icon="gauge"
                                        label={entry()[1].title}
                                        selected={screen() === dashboardPage(entry()[0])}
                                        onPress={() => openDashboard(entry()[0])}
                                        menu={() => dashboardMenu(entry()[0])}
                                        editing={renamingApp() === `d:${entry()[0]}`}
                                        onRename={(title) => {
                                            renamingApp.set(null);
                                            if (title && title !== entry()[1].title)
                                                renameDashboard(entry()[0], title);
                                        }}
                                    />
                                )}
                            </Each>
                            <Each
                                of={apps().filter(
                                    (a) => a.entry.sidebar !== false && fits(a.entry.title),
                                )}
                                key={(a: AppInfo) => `a:${a.name}`}
                            >
                                {(app) => (
                                    <NavItem
                                        icon="panel"
                                        label={app().entry.title}
                                        selected={screen() === appPage(app().name)}
                                        onPress={() => openApp(app().name)}
                                        menu={() => appMenu(app().name)}
                                        editing={renamingApp() === `a:${app().name}`}
                                        onRename={(title) => {
                                            renamingApp.set(null);
                                            if (title && title !== app().entry.title)
                                                void renameApp(app().name, title).catch((e) =>
                                                    showToast(failure(e)),
                                                );
                                        }}
                                        status={
                                            app().problems.length
                                                ? { color: '#d29922', label: app().problems[0]! }
                                                : undefined
                                        }
                                    />
                                )}
                            </Each>
                            <If
                                when={apps().length === 0 && Object.keys(dashboards()).length === 0}
                            >
                                <View
                                    role="button"
                                    onPress={newAppMenu}
                                    style={{ paddingLeft: z(ROW.pad), paddingVertical: z(4) }}
                                >
                                    <Text style={{ fontSize: T.meta, color: C().fg3 }}>
                                        Ask sedge for an app, or make a dashboard
                                    </Text>
                                </View>
                            </If>
                        </View>
                    </Scroll>
                </If>
            </View>
            {/* Chats fill the rest, with their own scroll. */}
            <View style={{ flex: 1, paddingHorizontal: z(6), marginTop: z(2), minHeight: z(80) }}>
                <Scroll
                    ref={(r) => (chatScroller.ref = r)}
                    onScroll={(e) => chatsY.set(e.offset.y)}
                    scrollEventThrottle={50}
                    style={{ flex: 1 }}
                >
                    <View style={{ gap: z(1), paddingBottom: S.md }}>
                        <View
                            style={{ gap: z(1) }}
                            onLayout={(e) =>
                                groupTops.set({ ...groupTops(), Projects: e.bounds.origin.y })
                            }
                        >
                            <Section
                                label="Projects"
                                sticky
                                pinned={pinnedGroup() === 'Projects'}
                                open={projectsOpen()}
                                onPress={() => projectsOpen.set(!projectsOpen())}
                                action={{
                                    icon: 'plus',
                                    label: 'Open a folder as a project (or drop one here)',
                                    onPress: () =>
                                        void openFolder().catch((e) =>
                                            pi.fail('open that folder', e),
                                        ),
                                }}
                            />
                            <If when={projectsOpen()}>
                                <If when={projectList().length === 0}>
                                    <SideRow
                                        icon="folder"
                                        secondary
                                        title="Open a folder…"
                                        onPress={() => void openFolder()}
                                    />
                                </If>
                                <Each
                                    of={projectList().filter(
                                        (p) =>
                                            !filtering() ||
                                            (sidebarFilter().only !== 'loose' &&
                                                (fits(projectName(p)) || inProject(p).length > 0)),
                                    )}
                                >
                                    {(p) => <ProjectTree path={p} chats={() => inProject(p())} />}
                                </Each>
                            </If>
                        </View>
                        <If when={newDraft()}>
                            <Section label="Draft" />
                            <SideRow
                                title="New chat"
                                draft
                                secondary
                                onPress={() => void openIn(null).then(() => screen.set('chat'))}
                                menu={() => [
                                    {
                                        label: 'Discard draft',
                                        destructive: true,
                                        onSelect: () => dropDraft('new'),
                                    },
                                ]}
                            />
                        </If>
                        <If when={live().length === 0 && filtering()}>
                            <Section label="Chats" />
                            <Text
                                style={{
                                    fontSize: T.meta,
                                    color: C().fg3,
                                    paddingLeft: z(ROW.pad),
                                }}
                            >
                                No chats match
                            </Text>
                        </If>
                        <If when={live().length === 0 && !filtering()}>
                            <Section label="Chats" />
                            <Text
                                style={{
                                    fontSize: T.meta,
                                    color: C().fg3,
                                    paddingLeft: z(ROW.pad),
                                }}
                            >
                                No chats yet
                            </Text>
                        </If>
                        <If when={pinned().length > 0}>
                            <Section label="Pinned" sticky pinned={pinnedGroup() === 'Pinned'} />
                            <Each of={pinned()} key={(c: Chat) => c.path}>
                                {(c) => <ChatTree chat={c} />}
                            </Each>
                        </If>
                        <Each
                            of={grouped(shown())}
                            key={(g: { label: string; chats: Chat[] }) => g.label}
                        >
                            {(g) => (
                                <View
                                    style={{ gap: z(1) }}
                                    onLayout={(e) =>
                                        groupTops.set({
                                            ...groupTops(),
                                            [g().label]: e.bounds.origin.y,
                                        })
                                    }
                                >
                                    <Section
                                        label={g().label}
                                        sticky
                                        pinned={pinnedGroup() === g().label}
                                    />
                                    <Each of={g().chats} key={(c: Chat) => c.path}>
                                        {(c) => <ChatTree chat={c} />}
                                    </Each>
                                </View>
                            )}
                        </Each>
                        <If when={rest().length > 20}>
                            <View
                                role="button"
                                onPress={() => showMore.set(!showMore())}
                                style={{
                                    paddingLeft: z(ROW.pad),
                                    height: z(ROW.height),
                                    justifyContent: 'center',
                                }}
                            >
                                <Text style={{ fontSize: T.ui, color: C().fg3 }}>
                                    {showMore() ? 'Show less' : 'Show more'}
                                </Text>
                            </View>
                        </If>
                    </View>
                </Scroll>
            </View>
            {/* Fixed footer: Settings, with sedge's state in its trailing column. Same insets as the
          rows above, so the dot lines up with their chevrons. */}
            <View
                style={{
                    paddingHorizontal: z(6),
                    paddingVertical: z(6),
                    borderTopWidth: 1,
                    borderColor: C().border,
                    flexShrink: 0,
                }}
            >
                <NavItem
                    icon="settings"
                    label="Settings"
                    trailing={key('mod+,')}
                    selected={screen() === 'settings'}
                    onPress={props.onSettings}
                    status={daemonState()}
                />
            </View>
        </View>
    );
}

/** The archived chats: Unarchive or Delete each. */
export function ArchivedSheet() {
    const list = () => {
        const all = chats().flatMap((c) => [c, ...c.branches]);
        return all.filter((c) => meta().archived.includes(c.path));
    };
    return (
        <Popup
            label="Archived chats"
            onClose={() => archivedOpen.set(false)}
            width={520}
            maxHeight={520}
            style={{ padding: S.lg, gap: S.sm }}
        >
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ flex: 1, fontSize: T.title, fontWeight: '600', color: C().fg }}>
                    Archived chats
                </Text>
                <IconButton name="x" label="Close" onPress={() => archivedOpen.set(false)} />
            </View>
            <If when={list().length === 0}>
                <Text style={{ fontSize: T.ui, color: C().fg3, paddingVertical: S.lg }}>
                    Nothing archived.
                </Text>
            </If>
            <Scroll style={{ flexShrink: 1 }}>
                <View style={{ gap: z(1) }}>
                    <Each of={list()} key={(c: Chat) => c.path}>
                        {(c) => (
                            <View
                                style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: S.sm,
                                    height: z(38),
                                    paddingHorizontal: S.sm,
                                    borderRadius: R.sm,
                                    borderBottomWidth: 1,
                                    borderColor: C().border,
                                }}
                            >
                                <Text
                                    style={{
                                        flex: 1,
                                        fontSize: T.body,
                                        color: C().fg,
                                        numberOfLines: 1,
                                        textOverflow: 'ellipsis',
                                    }}
                                >
                                    {c().title}
                                </Text>
                                <View
                                    role="button"
                                    onPress={() => void setArchived(c(), false, true)}
                                    style={{
                                        paddingHorizontal: S.sm,
                                        height: z(26),
                                        justifyContent: 'center',
                                        borderRadius: R.sm,
                                    }}
                                >
                                    <Text style={{ fontSize: T.ui, color: SEDGE }}>Unarchive</Text>
                                </View>
                                <View
                                    role="button"
                                    onPress={() => void deleteChat(c())}
                                    style={{
                                        paddingHorizontal: S.sm,
                                        height: z(26),
                                        justifyContent: 'center',
                                        borderRadius: R.sm,
                                    }}
                                >
                                    <Text style={{ fontSize: T.ui, color: DANGER }}>Delete</Text>
                                </View>
                            </View>
                        )}
                    </Each>
                </View>
            </Scroll>
        </Popup>
    );
}
