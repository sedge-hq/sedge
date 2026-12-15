// The sidebar, in fixed and scrolling regions: a fixed top (traffic lights, New chat, Search, the
// filter); one scroll with the places, Pinned (what you keep at hand, of every kind), Open (the open
// tabs: there's no tab strip), Projects and the chats by day; a fixed footer (the other pages,
// Settings and sedge's state).
import {
    newWorkflowItems,
    openWorkflow,
    openWorkflowName,
    showWorkflows,
    workflowMenu,
    workflowNames,
    workflowOf,
    workflowTitle,
} from './screens/workflows';
import { config } from './config';
import { daemonWords } from './lifecycle';
import { key, prefs, setPref, words } from './prefs';
import { openExternal } from './run';
import { drafts, dropDraft, hasDraft } from './drafts';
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
import { computed, effect, Image, Scroll, signal, Text, View, type ScrollRef } from 'nsh';
import { bindKeys } from './keys';
import { AlertDialog, Input } from 'nsh/base';
import { Menu, titleBar, type MenuItem } from 'nsh/desktop';
import logo from '../assets/tray-colour.png';
import { type Chat, chats, grouped } from './chats';
import { reloadApp } from './app-view';
import { deleteChat, meta, setArchived, setChatsArchived, setPinned, showToast } from './chatmeta';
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
import { chooseLook } from './look-sheet';
import { archivedOf, isArchived, setItemArchived, setProjectArchived } from './archive';
import { APP_STARTERS, DASHBOARD_STARTERS } from '../../../packages/core/src/starters';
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
    emojiOf,
} from './apps';
import { selected } from './screens/conversations';
import { BAR, screen, sidebarOpen, type Screen } from './shell';
import { front } from './sessions';
import {
    activate,
    activeTab,
    canReopen,
    chatMoved,
    closeTab,
    closeTabs,
    openChatTab,
    reopenTab,
    type Tab,
    tabs,
} from './tabs';
import {
    chatStatus,
    inPinned,
    itemOf,
    itemPinned,
    pinItem,
    tabEmoji,
    tabFolder,
    tabIcon,
    tabDot,
    tabMenu,
    tabTitle,
} from './open-tabs';
import { isPinned, pinsOf, setPin } from './pins';
import { pinnedFirst } from './pin-order';
import {
    agents,
    approvals,
    unseenAlerts,
    daemon,
    failure,
    ownerOf,
    pi,
    refresh,
    renameThread,
    threadLabel,
    threads,
} from './store';
import { Popup } from './popup';
import { actionColor, C, R, S, SEDGE, T, z, DANGER } from './theme';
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

/** Archives every chat outside a project, after asking: they're under Archived, to bring back. */
export async function archiveAllChats() {
    // The chats outside projects: a project's chats go with the project (Archive project).
    const live = chats().filter((c) => c.project === null && !meta().archived.includes(c.path));
    if (!live.length) return showToast('There are no chats outside projects to archive.');
    const { action } = await AlertDialog.show({
        title: `Archive all ${live.length} chats?`,
        description:
            "The chats outside projects move to Archived, where you can bring any of them back. Projects' chats stay.",
        actions: [
            { id: 'cancel', label: 'Cancel', role: 'cancel' },
            { id: 'ok', label: 'Archive all', role: 'default' },
        ],
    });
    if (action === 'ok') await setChatsArchived(live, true, `Archived ${live.length} chats`);
}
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
    /** Pinned to the top of its section: a small pin. */
    pinned?: boolean;
    /** Pins or unpins it: its pin shows on hover, and always (as Unpin) while pinned. */
    onPin?: () => void;
    /** A button shown on hover (a project's "New chat"). */
    action?: { icon: IconName; label: string; onPress: () => void };
    /** Inline rename: the field shows instead of the title while this is set. */
    editing?: boolean;
    onRename?: (name: string | null) => void;
    /** A status dot in the last trailing slot, where other rows have their chevron. */
    status?: { color: string; label: string };
    /** What it is, in Pinned (which mixes kinds): its pin shows on hover, its chevron slot is kept. */
    kind?: string;
    /** Its menu only on a right-click, with no ⋯ (an open tab's row, where × is the hover action). */
    quietMenu?: boolean;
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
                        borderColor: actionColor(),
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
                {/* In Pinned (a row with a kind) everything is pinned: its unpin shows on hover. */}
                {/* Pinned: a filled pin, there all the time (in Pinned, where all are, on hover), and a
                    click unpins. Not pinned: an outline pin on hover, and a click pins. */}
                <If when={props.onPin && (hover() || (props.pinned && !props.kind))}>
                    <Trail
                        icon={props.pinned ? 'pinned' : 'pin'}
                        size={11}
                        label={props.pinned ? 'Unpin' : 'Pin'}
                        onPress={() => props.onPin!()}
                    />
                </If>
                <If when={!props.onPin && props.pinned}>
                    <Trail icon="pinned" size={11} label="Pinned" />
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
                            backgroundColor: actionColor(),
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
                <If when={props.menu && !props.quietMenu && (hover() || props.selected)}>
                    <Trail icon="more" size={13} label="More" onPress={() => popup()} />
                </If>
                {/* In Pinned (rows with a kind), a row without a chevron keeps its slot at rest, so the
                    pins line up whether a row opens or not; hovered, its ⋯ takes the room. */}
                <If when={props.kind && !props.chevron && !props.status && !hover()}>
                    <View style={{ width: z(ROW.trail), flexShrink: 0 }} />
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
    pinned?: boolean;
    onPin?: () => void;
    /** An emoji drawn instead of `icon` (an app's or dashboard's own). */
    glyph?: string;
    kind?: string;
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
        pinned={props.pinned}
        onPin={props.onPin}
        glyph={props.glyph}
        kind={props.kind}
        menu={props.menu}
        editing={props.editing}
        onRename={props.onRename}
    />
);

/** Pin or Unpin: to the top of its sidebar section, or into Pinned. */
const pinItems = (kind: 'apps' | 'dashboards' | 'projects', name: string): MenuItem[] => [
    {
        label: isPinned(kind, name) ? 'Unpin' : 'Pin',
        onSelect: () => setPin(kind, name, !isPinned(kind, name)),
    },
];

/** The app or dashboard being renamed in place (`a:<name>`, `d:<name>`). */
const renamingApp = signal<string | null>(null);

/** A dashboard's menu in the sidebar: what its own More has, and renaming in place. */
// Every item's menu has one shape: Open and what's particular to it; Rename and Icon and colour;
// Pin; then Archive and Delete (which asks first).
export const dashboardMenu = (name: string): MenuItem[] => [
    { label: 'Open', onSelect: () => openDashboard(name) },
    { label: 'Background', onSelect: () => chooseBackground(name) },
    { label: 'Ask sedge', onSelect: () => askAboutDashboard(name) },
    { label: 'Reload', onSelect: () => reloadDashboard(name) },
    { type: 'separator' },
    { label: 'Rename', onSelect: () => renamingApp.set(`d:${name}`) },
    ...lookItems('dashboard', name),
    ...pinItems('dashboards', name),
    { type: 'separator' },
    archiveItem('dashboards', name, dashboards()[name]?.title ?? name),
    { label: 'Delete', destructive: true, onSelect: () => removeDashboard(name) },
];

/** An app's menu in the sidebar: what its own More has, and renaming in place. */
export const appMenu = (name: string): MenuItem[] => [
    { label: 'Open', onSelect: () => openApp(name) },
    { label: 'Put on a dashboard', onSelect: () => putAppOnDashboard(name) },
    { label: 'Ask sedge', onSelect: () => askAboutApp(name) },
    { label: 'Reload', onSelect: () => reloadApp(name) },
    { type: 'separator' },
    { label: 'Rename', onSelect: () => renamingApp.set(`a:${name}`) },
    ...lookItems('app', name),
    ...pinItems('apps', name),
    { type: 'separator' },
    archiveItem('apps', name, apps().find((a) => a.name === name)?.entry.title ?? name),
    { label: 'Delete', destructive: true, onSelect: () => removeApp(name) },
];

/** Archive, or Unarchive for one that's archived (it's only reachable from Archived then). */
function archiveItem(kind: 'apps' | 'dashboards', name: string, title: string): MenuItem {
    const on = isArchived(kind, name);
    return {
        label: on ? 'Unarchive' : 'Archive',
        onSelect: () => setItemArchived(kind, name, title, !on),
    };
}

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
    /** Its right-click menu. */
    menu?: () => MenuItem[];
}) {
    const hovered = signal(false);
    const hover = () => hovered() || devHover() === props.label;
    return (
        <View
            role={props.onPress ? 'button' : undefined}
            onPress={props.onPress}
            onContextMenu={
                props.menu ? (e) => void Menu.popup(props.menu!(), e.pagePosition) : undefined
            }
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
                // Every header takes 32 points with what's above it, sticky (30 + 2) or not (26 + 6).
                marginTop: z(props.sticky ? 2 : 6),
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
        { label: 'Open', onSelect: () => void openIn(chat.project, chat.path) },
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
        { label: 'Move to project', onSelect: () => moveToProject(chat) },
        { type: 'separator' },
        { label: 'Rename', onSelect: () => void renameChat(chat) },
        { label: pinned ? 'Unpin' : 'Pin', onSelect: () => void setPinned(chat, !pinned) },
        { type: 'separator' },
        {
            label: archived ? 'Unarchive' : 'Archive',
            shortcut: 'mod+shift+a',
            onSelect: () => void setArchived(chat, !archived),
        },
        {
            label: 'Delete',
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
async function renameThreadAsk(thread: string) {
    const { action, value } = await AlertDialog.show({
        title: 'Rename conversation',
        actions: [
            { id: 'cancel', label: 'Cancel', role: 'cancel' },
            { id: 'ok', label: 'Rename', role: 'default' },
        ],
        input: { defaultValue: threadLabel(thread), selectTextOnFocus: true },
    });
    if (action === 'ok') renameThread(thread, value ?? '');
}

/** An agent's menu, on its tile and its sidebar row: its conversation's, then pin and look. */
export function agentMenu(name: string): MenuItem[] {
    const base = name === 'main' ? 'main' : `agent:${name}`;
    const pinned = isPinned('agents', name);
    return [
        ...threadMenu(base),
        { type: 'separator' },
        { label: 'Icon and colour', onSelect: () => chooseLook('agent', name) },
        { label: pinned ? 'Unpin' : 'Pin', onSelect: () => setPin('agents', name, !pinned) },
        ...(name !== 'main'
            ? [
                  { type: 'separator' as const },
                  {
                      label: 'Delete',
                      destructive: true,
                      onSelect: () => void removeAgent(name),
                  },
              ]
            : []),
    ];
}

function threadMenu(thread: string): MenuItem[] {
    const owner = ownerOf(thread);
    const own = thread === 'main' || thread === `agent:${owner}`;
    const named = owner === 'main' ? 'sedge' : owner;
    return [
        {
            label: own ? 'Open conversation' : 'Open',
            onSelect: () => (selected.set(thread), screen.set('conversations')),
        },
        ...(own ? [] : [{ label: 'Rename', onSelect: () => void renameThreadAsk(thread) }]),
        { label: own ? 'Settings' : `${named}'s settings`, onSelect: () => openAgent(owner) },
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
    ];
}

/** Removes an agent, after asking: its channels and signals go back to sedge, its memory stays. */
async function removeAgent(name: string) {
    const { action } = await AlertDialog.show({
        title: `Delete the agent "${name}"?`,
        description:
            'Its channels and signals go back to sedge and its timers stop. Its conversation and its memory folder stay.',
        actions: [
            { id: 'cancel', label: 'Cancel', role: 'cancel' },
            { id: 'remove', label: 'Delete', role: 'destructive' },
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

function ChatTree(props: { chat: () => Chat; depth?: number; kind?: string }) {
    const open = signal(false);
    const c = props.chat;
    const visibleBranches = () => c().branches.filter((b) => !meta().archived.includes(b.path));
    return (
        <View style={{ gap: z(1) }}>
            <SideRow
                kind={props.kind}
                depth={props.depth}
                title={c().title}
                full={c().full}
                selected={screen() === 'chat' && pi.sessionFile() === c().path}
                onPress={() => openChat(c())}
                menu={() => chatMenu(c())}
                pinned={meta().pinned.includes(c().path)}
                onPin={() => void setPinned(c(), !meta().pinned.includes(c().path))}
                draft={hasDraft(c().path)}
                status={chatStatus(c().path)}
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
                            onPin={() => void setPinned(b(), !meta().pinned.includes(b().path))}
                            pinned={meta().pinned.includes(b().path)}
                            draft={hasDraft(b().path)}
                            status={chatStatus(b().path)}
                        />
                    )}
                </Each>
            </If>
        </View>
    );
}

/** An agent's row, with the chevron that opens its signal and subagent conversations under it. */
function AgentTree(props: { name: () => string; kind?: string }) {
    // Closed until you open it: an agent's signal runs pile up fast.
    const open = () => (prefs().agentsOpened ?? []).includes(props.name()) || filtering();
    const toggle = () => {
        const now = prefs().agentsOpened ?? [];
        setPref(
            'agentsOpened',
            now.includes(props.name())
                ? now.filter((n) => n !== props.name())
                : [...now, props.name()],
        );
    };
    const base = () => (props.name() === 'main' ? 'main' : `agent:${props.name()}`);
    const children = () =>
        threads().filter((t) => t !== base() && t.includes('#') && ownerOf(t) === props.name());
    return (
        <View style={{ gap: z(1) }}>
            <SideRow
                icon="agent"
                glyph={emojiOf(agents().find((a) => a.name === props.name())?.icon ?? undefined)}
                title={threadLabel(base())}
                kind={props.kind}
                pinned={isPinned('agents', props.name())}
                onPin={() => setPin('agents', props.name(), !isPinned('agents', props.name()))}
                selected={screen() === 'conversations' && selected() === base()}
                onPress={() => (selected.set(base()), screen.set('conversations'))}
                menu={() => agentMenu(props.name())}
                draft={hasDraft(`thread:${base()}`)}
                chevron={children().length ? (open() ? 'open' : 'closed') : undefined}
                onChevron={toggle}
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
/** Icon and colour, picked from any emoji and any colour. */
const lookItems = (kind: 'app' | 'dashboard', name: string): MenuItem[] => [
    { label: 'Icon and colour', onSelect: () => chooseLook(kind, name) },
];
/** A new chat's unsent text, as its row's title: its first line, or its attachments. */
const draftTitle = () => {
    const d = drafts()['new'];
    const line = d?.text.trim().split('\n')[0]?.trim();
    return line || (d?.attachments?.length ? 'Attachments, not sent' : 'New chat');
};

async function locate(path: string) {
    const to = await chooseFolder();
    if (to) await relocate(path, to);
}

function ProjectTree(props: { path: () => string; chats: () => Chat[] }) {
    // Open while you filter, so what matches in it shows.
    const open = () => (projectOpen()[props.path()] ?? true) || filtering();
    const all = signal(false);
    const gone = () => !!missing()[props.path()];
    const info = () => projectInfo(props.path());
    const shown = () => (all() ? props.chats() : props.chats().slice(0, 5));
    const newChat = () => void openIn(props.path()).then(() => screen.set('chat'));
    const menu = (): MenuItem[] =>
        gone()
            ? [
                  { label: 'Locate', onSelect: () => void locate(props.path()) },
                  { label: 'Remove from sidebar', onSelect: () => removeProject(props.path()) },
              ]
            : [
                  { label: 'New chat in project', shortcut: 'mod+shift+n', onSelect: newChat },
                  {
                      label:
                          config.os === 'linux'
                              ? 'Open the folder'
                              : `Show in ${words.fileManager}`,
                      onSelect: () => void openExternal(props.path()),
                  },
                  { type: 'separator' },
                  { label: 'Rename', onSelect: () => renaming.set(props.path()) },
                  {
                      label: 'Icon and colour',
                      onSelect: () => chooseLook('project', props.path()),
                  },
                  ...pinItems('projects', props.path()),
                  { type: 'separator' },
                  {
                      label: props.chats().length
                          ? `Archive project and its ${props.chats().length} chat${props.chats().length === 1 ? '' : 's'}`
                          : 'Archive project',
                      onSelect: () =>
                          void setProjectArchived(props.path(), projectName(props.path()), true),
                  },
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
                pinned={isPinned('projects', props.path())}
                onPin={() => setPin('projects', props.path(), !isPinned('projects', props.path()))}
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
const pinnedOpen = signal(true);
/** The chat groups (Pinned, Today, Yesterday…) you collapsed. */
const closedGroups = signal<ReadonlySet<string>>(new Set());
const groupOpen = (label: string) => !closedGroups().has(label);
const toggleGroup = (label: string) => {
    const next = new Set(closedGroups());
    if (!next.delete(label)) next.add(label);
    closedGroups.set(next);
};

/** A chat asking sedge for an app, or a new dashboard (a page of apps, empty, to fill). */
/** New app…, New dashboard and Start from: the + beside Apps, and the Apps page's New. */
export const newAppMenu = () => void Menu.popup(newAppItems());
const newAppItems = (): MenuItem[] => [
    {
        label: 'New app',
        submenu: [
            { label: 'From scratch', onSelect: () => startChat('Make me an app: ') },
            { type: 'separator' },
            // Apps sedge has made well, as prompts to start from: put in a new chat's box.
            ...APP_STARTERS.map((starter) => ({
                label: starter.title,
                detail: starter.detail,
                onSelect: () => startChat(starter.prompt),
            })),
        ],
    },
    {
        label: 'New dashboard',
        submenu: [
            { label: 'Empty', onSelect: newDashboard },
            { type: 'separator' },
            ...DASHBOARD_STARTERS.map((starter) => ({
                label: starter.title,
                detail: starter.detail,
                onSelect: () => startChat(starter.prompt),
            })),
        ],
    },
];

/** An empty dashboard under a free name, opened. */
export function newDashboard() {
    const taken = dashboards();
    let name = 'dashboard';
    for (let n = 2; taken[name]; n++) name = `dashboard-${n}`;
    void saveDashboard(name, { title: 'Dashboard', tiles: [] }).then(() => openDashboard(name));
}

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
type Only = 'all' | 'drafts' | 'loose' | 'pinned' | 'asked';
export const sidebarFilter = signal<{ text: string; only: Only }>({
    text: '',
    only: 'all',
});
const filtering = () => !!sidebarFilter().text.trim() || sidebarFilter().only !== 'all';
const fits = (title: string) =>
    title.toLowerCase().includes(sidebarFilter().text.trim().toLowerCase());
const chatFits = (c: Chat) => {
    const only = sidebarFilter().only;
    return (
        fits(c.title) &&
        (only !== 'drafts' || hasDraft(c.path)) &&
        (only !== 'loose' || c.project === null) &&
        (only !== 'pinned' || meta().pinned.includes(c.path)) &&
        (only !== 'asked' || c.place !== null)
    );
};

/** The places a click away, in a row: Overview, Apps, Workflows, Agents and Activity. */
const PLACES: Array<{ label: string; icon: IconName; at: () => boolean; go: () => void }> = [
    {
        label: 'Home',
        icon: 'gauge',
        at: () => screen() === 'overview',
        go: () => screen.set('overview'),
    },
    {
        label: 'Apps',
        icon: 'grid',
        at: () => screen() === 'apps',
        go: () => screen.set('apps'),
    },
    {
        label: 'Flows',
        icon: 'workflow',
        at: () => screen() === 'workflows',
        go: () => showWorkflows(),
    },
    {
        label: 'Agents',
        icon: 'agent',
        at: () => screen() === 'agents' || screen() === 'agent',
        go: () => screen.set('agents'),
    },
    {
        label: 'Inbox',
        icon: 'inbox',
        at: () => screen() === 'activity',
        go: () => {
            activityAgent.set(null);
            activityTab.set(approvals().length ? 'Approvals' : 'Inbox');
            screen.set('activity');
        },
    },
];

function Places() {
    return (
        <View style={{ flexDirection: 'row', gap: z(2), paddingVertical: z(4) }}>
            <Each of={PLACES}>
                {(p) => (
                    <View
                        role="button"
                        accessibilityLabel={
                            p().label === 'Flows'
                                ? 'Workflows'
                                : p().label === 'Home'
                                  ? 'Overview'
                                  : p().label === 'Inbox'
                                    ? 'Activity'
                                    : p().label
                        }
                        tooltip={tip(
                            p().label === 'Flows'
                                ? 'Workflows'
                                : p().label === 'Home'
                                  ? 'Overview'
                                  : p().label === 'Inbox'
                                    ? unseenAlerts()
                                        ? 'New alerts in Inbox'
                                        : 'Activity and approvals'
                                    : p().label,
                        )}
                        onPress={() => p().go()}
                        hoverStyle={{ backgroundColor: C().hover }}
                        style={{
                            flex: 1,
                            alignItems: 'center',
                            gap: z(3),
                            paddingVertical: z(6),
                            borderRadius: R.sm,
                            backgroundColor: p().at() ? C().selected : 'transparent',
                        }}
                    >
                        <View>
                            <Icon name={p().icon} size={16} color={p().at() ? C().fg : C().fg2} />
                            <If
                                when={
                                    p().label === 'Inbox' &&
                                    approvals().length === 0 &&
                                    unseenAlerts()
                                }
                            >
                                <View
                                    style={{
                                        position: 'absolute',
                                        top: -z(2),
                                        right: -z(4),
                                        width: z(7),
                                        height: z(7),
                                        borderRadius: R.round(z(7)),
                                        backgroundColor: SEDGE,
                                    }}
                                />
                            </If>
                            <If when={p().label === 'Inbox' && approvals().length}>
                                <View
                                    style={{
                                        position: 'absolute',
                                        top: -z(5),
                                        right: -z(9),
                                        minWidth: z(14),
                                        height: z(14),
                                        paddingHorizontal: z(3),
                                        borderRadius: R.round(z(14)),
                                        backgroundColor: SEDGE,
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                    }}
                                >
                                    <Text
                                        style={{
                                            fontSize: z(9),
                                            fontWeight: '700',
                                            color: '#ffffff',
                                        }}
                                    >
                                        {String(approvals().length)}
                                    </Text>
                                </View>
                            </If>
                        </View>
                        <Text style={{ fontSize: z(10), color: p().at() ? C().fg : C().fg2 }}>
                            {p().label}
                        </Text>
                    </View>
                )}
            </Each>
        </View>
    );
}

/** The rest of sedge's pages, as icons at the foot of the sidebar (and in ⌘K). */
const MORE: Array<[Screen, string, IconName]> = [
    ['channels', 'Channels', 'chat'],
    ['signals', 'Signals', 'signal'],
    ['browser', 'Browser', 'globe'],
    ['memory', 'Memory', 'brain'],
    ['models', 'Models', 'chip'],
    ['connectors', 'Connectors', 'plug'],
    ['manual', 'Manual', 'file'],
];
/** The other pages as a row of small icons at the foot: each a click away, named on hover. */
function PageIcons() {
    return (
        <View
            style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                paddingHorizontal: z(2),
                paddingBottom: z(4),
            }}
        >
            <Each of={MORE}>
                {(page) => (
                    <View
                        role="button"
                        accessibilityLabel={page()[1]}
                        tooltip={tip(page()[1])}
                        onPress={() => screen.set(page()[0])}
                        hoverStyle={{ backgroundColor: C().hover }}
                        style={{
                            width: z(26),
                            height: z(26),
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: R.sm,
                            backgroundColor: screen() === page()[0] ? C().selected : 'transparent',
                        }}
                    >
                        <Icon
                            name={page()[2]}
                            size={14}
                            color={screen() === page()[0] ? C().fg : C().fg2}
                        />
                    </View>
                )}
            </Each>
        </View>
    );
}

/** New anything: an app, a dashboard, a workflow (each from scratch or a starter), an agent. */
const newThingMenu = () =>
    void Menu.popup([
        ...newAppItems(),
        { label: 'New workflow', submenu: newWorkflowItems() },
        { label: 'New agent', onSelect: () => askNewAgent() },
    ]);

/** A kind's small caption inside Pinned. */
function Caption(props: { label: string }) {
    return (
        <Text
            style={{
                fontSize: z(10),
                color: C().fg3,
                paddingLeft: z(ROW.pad),
                paddingTop: z(4),
                paddingBottom: z(1),
            }}
        >
            {props.label}
        </Text>
    );
}

function FilterRow() {
    const options: Array<[Only, string]> = [
        ['all', 'All chats'],
        ['pinned', 'Pinned'],
        ['drafts', 'With a draft'],
        ['asked', 'Asked beside an app'],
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
                    color={sidebarFilter().only === 'all' ? undefined : actionColor()}
                    onPress={() =>
                        void Menu.popup([
                            ...options.map(([value, label]) => ({
                                label,
                                checked: sidebarFilter().only === value,
                                onSelect: () =>
                                    sidebarFilter.set({ ...sidebarFilter(), only: value }),
                            })),
                            { type: 'separator' },
                            { label: 'Archived', onSelect: () => archivedOpen.set(true) },
                            { label: 'Archive all chats', onSelect: () => void archiveAllChats() },
                        ])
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

/** Open, folded: only the tab you're in stays. */
const openTabsOpen = signal(true);
const newTab = () => void openChatTab(null, undefined, true);

/**
 * Open: the open tabs, in the order they opened (each beside the one it came from). One row per
 * thing: a tab whose item is pinned has its row in Pinned instead, unless Pinned is folded.
 */
function OpenTabs(props: { hasRow: (tab: Tab) => boolean }) {
    // While you filter, the open tabs that match by name (Drafts, Pinned and the rest are chats').
    const shown = () =>
        tabs().filter(
            (t) =>
                (!filtering() || (sidebarFilter().only === 'all' && fits(tabTitle(t)))) &&
                !props.hasRow(t),
        );
    const rows = () =>
        openTabsOpen() || filtering() ? shown() : shown().filter((t) => t.id === activeTab());
    const others = () =>
        tabs()
            .filter((t) => !inPinned(t) && t.id !== activeTab())
            .map((t) => t.id);
    return (
        <If when={!filtering() || shown().length > 0}>
            <View style={{ gap: z(1) }}>
                <Section
                    label={
                        openTabsOpen() || shown().length < 2 ? 'Open' : `Open · ${shown().length}`
                    }
                    open={openTabsOpen()}
                    onPress={() => openTabsOpen.set(!openTabsOpen())}
                    menu={() => [
                        { label: 'New Tab', shortcut: 'mod+t', onSelect: newTab },
                        {
                            label: 'Open the Last Closed Tab',
                            shortcut: 'mod+shift+t',
                            disabled: !canReopen(),
                            onSelect: reopenTab,
                        },
                        {
                            label: 'Close All but This One',
                            disabled: others().length === 0,
                            onSelect: () => closeTabs(others()),
                        },
                    ]}
                    action={{ icon: 'plus', label: `New tab (${key('mod+t')})`, onPress: newTab }}
                />
                <Each of={rows()} key={(t: Tab) => t.id}>
                    {(t) => <OpenTabRow tab={t} />}
                </Each>
            </View>
        </If>
    );
}

/** An open tab: a press goes to it, × closes it, its pin moves what it shows up into Pinned. */
function OpenTabRow(props: { tab: () => Tab }) {
    const item = () => itemOf(props.tab());
    const folder = () => tabFolder(props.tab());
    const title = () => tabTitle(props.tab());
    return (
        <SideRow
            icon={tabIcon(props.tab())}
            glyph={tabEmoji(props.tab())}
            title={title()}
            full={folder() ? `${title()} · ${projectName(folder()!)}` : title()}
            selected={activeTab() === props.tab().id}
            onPress={() => activate(props.tab().id)}
            menu={() => tabMenu(props.tab())}
            quietMenu
            pinned={item() ? itemPinned(item()!) : false}
            onPin={item() ? () => pinItem(item()!, !itemPinned(item()!)) : undefined}
            status={tabDot(props.tab())}
            action={{
                icon: 'x',
                label: `Close (${key('mod+w')})`,
                onPress: () => closeTab(props.tab().id),
            }}
        />
    );
}

export function Sidebar(props: { onNewChat: () => void; onSettings: () => void }) {
    const live = () => chats().filter((c) => !meta().archived.includes(c.path) && chatFits(c));
    // Pinned chats with no project go under Pinned; a project's stay in it, at its top.
    const pinned = () => live().filter((c) => meta().pinned.includes(c.path) && c.project === null);
    // Chats with no project go by day; a project's chats sit under the project.
    const rest = () => live().filter((c) => !meta().pinned.includes(c.path) && c.project === null);
    const inProject = (p: string) =>
        pinnedFirst(
            live().filter((c) => c.project === p),
            (c) => c.path,
            meta().pinned,
        );
    // A new chat with unsent text and nothing sent yet: kept as a row, titled with what you wrote,
    // until it's sent or the draft is discarded.
    const newDraft = () => hasDraft('new') && !(screen() === 'chat' && pi.items().length === 0);
    const DraftRow = () => (
        <SideRow
            title={draftTitle()}
            full={`Not sent yet: ${draftTitle()}`}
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
    );
    const dropFolders = (uris: string[]) =>
        void (async () => {
            for (const u of uris.filter((u) => u.startsWith('file:'))) {
                const path = decodeURIComponent(u.replace(/^file:\/\//, '')).replace(/\/$/, '');
                if (await isDir(path)) addProject(path);
            }
        })();
    const shown = () => (showMore() ? rest() : rest().slice(0, 20));
    /** A day's chats, those Show more hides too. */
    const day = (label: string) => grouped(rest()).find((g) => g.label === label)?.chats ?? [];
    // While filtering, Matches includes ordinary unpinned apps. Dashboard-only tiles
    // stay out unless the user explicitly pinned one from Apps or its open tab.
    const boardList = () =>
        pinnedFirst(Object.entries(dashboards()), ([n]) => n, pinsOf('dashboards')).filter(
            ([n, d]) => fits(d.title) && !isArchived('dashboards', n),
        );
    // What Pinned shows: the pinned ones, or, while you filter, everything that matches.
    const shownBoards = () =>
        boardList().filter(
            ([n]) =>
                isPinned('dashboards', n) || (filtering() && sidebarFilter().only !== 'pinned'),
        );
    const shownApps = () =>
        pinnedFirst(apps(), (a) => a.name, pinsOf('apps')).filter(
            (a) =>
                fits(a.entry.title) &&
                !isArchived('apps', a.name) &&
                (isPinned('apps', a.name) ||
                    (a.entry.sidebar !== false &&
                        filtering() &&
                        sidebarFilter().only !== 'pinned')),
        );
    const shownFlows = () =>
        pinnedFirst(workflowNames(), (n) => n, pinsOf('workflows')).filter(
            (n) =>
                fits(workflowTitle(n)) &&
                !isArchived('workflows', n) &&
                (isPinned('workflows', n) || (filtering() && sidebarFilter().only !== 'pinned')),
        );
    const shownAgents = () =>
        pinnedFirst(
            agents().map((a) => a.name),
            (n) => n,
            pinsOf('agents'),
        ).filter(
            (n) =>
                fits(n === 'main' ? 'sedge' : n) &&
                (isPinned('agents', n) || (filtering() && sidebarFilter().only !== 'pinned')),
        );
    // A saved pin can precede its item while data is loading. Only suppress an
    // open tab when its row is actually shown in Pinned or Matches.
    const listed = computed(
        () =>
            new Set([
                ...shownBoards().map(([name]) => 'dashboards:' + name),
                ...shownApps().map((a) => 'apps:' + a.name),
                ...shownFlows().map((name) => 'workflows:' + name),
                ...shownAgents().map((name) => 'agents:' + name),
                ...pinned().map((c) => 'chat:' + c.path),
            ]),
    );
    const hasRow = (tab: Tab) => {
        if (!pinnedOpen() && !filtering()) return false;
        const item = itemOf(tab);
        if (!item) return false;
        return listed().has(
            item.kind === 'chat' ? 'chat:' + item.chat.path : item.kind + ':' + item.name,
        );
    };
    /** How many kinds Pinned shows: with more than one, each kind gets a small caption. */
    const pinnedKinds = () =>
        [shownBoards(), shownApps(), shownFlows(), shownAgents(), pinned()].filter((l) => l.length)
            .length;
    const anythingPinned = () =>
        shownBoards().length +
            shownApps().length +
            shownFlows().length +
            shownAgents().length +
            pinned().length >
        0;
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
            </View>
            {/* One scroll for everything between Search and Settings, so a short window still reaches
                every section. Chats' day headers stay pinned while their rows pass under. */}
            <View style={{ flex: 1, paddingHorizontal: z(6) }}>
                <Scroll
                    ref={(r) => (chatScroller.ref = r)}
                    onScroll={(e) => chatsY.set(e.offset.y)}
                    scrollEventThrottle={50}
                    style={{ flex: 1 }}
                >
                    <View style={{ gap: z(1), paddingBottom: S.md }}>
                        <Places />
                        {/* Pinned: what you keep at hand, of every kind; while you filter, everything that matches. */}
                        <View style={{ gap: z(1) }}>
                            <Section
                                label={filtering() ? 'Matches' : 'Pinned'}
                                open={pinnedOpen()}
                                onPress={() => pinnedOpen.set(!pinnedOpen())}
                                menu={() => [
                                    ...newAppItems(),
                                    { label: 'New workflow', submenu: newWorkflowItems() },
                                    { label: 'New agent', onSelect: () => askNewAgent() },
                                ]}
                                action={{
                                    icon: 'plus',
                                    label: 'New app, dashboard, workflow or agent',
                                    onPress: newThingMenu,
                                }}
                            />
                            <If when={pinnedOpen() || filtering()}>
                                <If when={pinnedKinds() > 1 && shownBoards().length}>
                                    <Caption label="Dashboards" />
                                </If>
                                <Each
                                    of={shownBoards()}
                                    key={([name]: [string, Dashboard]) => `d:${name}`}
                                >
                                    {(entry) => (
                                        <NavItem
                                            icon="gauge"
                                            kind="Dashboard"
                                            glyph={emojiOf(entry()[1].icon)}
                                            label={entry()[1].title}
                                            selected={screen() === dashboardPage(entry()[0])}
                                            onPress={() => openDashboard(entry()[0])}
                                            menu={() => dashboardMenu(entry()[0])}
                                            pinned={isPinned('dashboards', entry()[0])}
                                            onPin={() =>
                                                setPin(
                                                    'dashboards',
                                                    entry()[0],
                                                    !isPinned('dashboards', entry()[0]),
                                                )
                                            }
                                            editing={renamingApp() === `d:${entry()[0]}`}
                                            onRename={(title) => {
                                                renamingApp.set(null);
                                                if (title && title !== entry()[1].title)
                                                    renameDashboard(entry()[0], title);
                                            }}
                                        />
                                    )}
                                </Each>
                                <If when={pinnedKinds() > 1 && shownApps().length}>
                                    <Caption label="Apps" />
                                </If>
                                <Each of={shownApps()} key={(a: AppInfo) => `a:${a.name}`}>
                                    {(app) => (
                                        <NavItem
                                            icon="panel"
                                            kind="App"
                                            glyph={emojiOf(app().entry.icon)}
                                            label={app().entry.title}
                                            selected={screen() === appPage(app().name)}
                                            onPress={() => openApp(app().name)}
                                            menu={() => appMenu(app().name)}
                                            pinned={isPinned('apps', app().name)}
                                            onPin={() =>
                                                setPin(
                                                    'apps',
                                                    app().name,
                                                    !isPinned('apps', app().name),
                                                )
                                            }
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
                                                    ? {
                                                          color: '#d29922',
                                                          label: app().problems[0]!,
                                                      }
                                                    : undefined
                                            }
                                        />
                                    )}
                                </Each>
                                <If when={pinnedKinds() > 1 && shownFlows().length}>
                                    <Caption label="Workflows" />
                                </If>
                                <Each of={shownFlows()}>
                                    {(name) => (
                                        <SideRow
                                            icon="workflow"
                                            kind="Workflow"
                                            glyph={emojiOf(workflowOf(name())?.icon)}
                                            title={workflowTitle(name())}
                                            selected={
                                                screen() === 'workflows' &&
                                                openWorkflowName() === name()
                                            }
                                            onPress={() => (
                                                screen.set('workflows'),
                                                openWorkflow(name())
                                            )}
                                            menu={() => workflowMenu(name())}
                                            pinned={isPinned('workflows', name())}
                                            onPin={() =>
                                                setPin(
                                                    'workflows',
                                                    name(),
                                                    !isPinned('workflows', name()),
                                                )
                                            }
                                        />
                                    )}
                                </Each>
                                <If when={pinnedKinds() > 1 && shownAgents().length}>
                                    <Caption label="Agents" />
                                </If>
                                <Each of={shownAgents()}>
                                    {(name) => <AgentTree name={name} kind="Agent" />}
                                </Each>
                                <If when={pinnedKinds() > 1 && pinned().length}>
                                    <Caption label="Chats" />
                                </If>
                                <Each of={pinned()} key={(c: Chat) => c.path}>
                                    {(c) => <ChatTree chat={c} kind="Chat" />}
                                </Each>
                                <If when={!filtering() && !anythingPinned()}>
                                    <Text
                                        style={{
                                            fontSize: T.meta,
                                            color: C().fg3,
                                            paddingLeft: z(ROW.pad),
                                            paddingVertical: z(4),
                                        }}
                                    >
                                        Pin apps, workflows, agents and chats to keep them here
                                    </Text>
                                </If>
                            </If>
                        </View>
                        <OpenTabs hasRow={hasRow} />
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
                                menu={() => [
                                    {
                                        label: 'Open a folder as a project',
                                        onSelect: () =>
                                            void openFolder().catch((e) =>
                                                pi.fail('open that folder', e),
                                            ),
                                    },
                                    { label: 'Archived', onSelect: () => archivedOpen.set(true) },
                                ]}
                                action={{
                                    icon: 'plus',
                                    label: 'Open a folder as a project (or drop one here)',
                                    onPress: () =>
                                        void openFolder().catch((e) =>
                                            pi.fail('open that folder', e),
                                        ),
                                }}
                            />
                            <If when={projectsOpen() || filtering()}>
                                <If
                                    when={
                                        !projectList().some((p) => !isArchived('projects', p)) &&
                                        !filtering()
                                    }
                                >
                                    <Text
                                        style={{
                                            fontSize: T.meta,
                                            color: C().fg3,
                                            paddingLeft: z(ROW.pad),
                                            paddingVertical: z(4),
                                        }}
                                    >
                                        No projects yet: + opens a folder as one, or drop it here
                                    </Text>
                                </If>
                                <Each
                                    of={pinnedFirst(
                                        projectList().filter((p) => !isArchived('projects', p)),
                                        (p) => p,
                                        pinsOf('projects'),
                                    ).filter(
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
                        <If when={newDraft() && grouped(shown())[0]?.label !== 'Today'}>
                            <Section label="Today" />
                            <DraftRow />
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
                                        open={groupOpen(g().label)}
                                        onPress={() => toggleGroup(g().label)}
                                        menu={() => [
                                            {
                                                label: `Archive ${g().label}'s ${day(g().label).length} chat${day(g().label).length === 1 ? '' : 's'}`,
                                                onSelect: () =>
                                                    void setChatsArchived(
                                                        day(g().label),
                                                        true,
                                                        `Archived ${day(g().label).length} chat${day(g().label).length === 1 ? '' : 's'} from ${g().label}`,
                                                    ),
                                            },
                                            {
                                                label: 'Archive all chats',
                                                onSelect: () => void archiveAllChats(),
                                            },
                                        ]}
                                    />
                                    <If when={groupOpen(g().label) || filtering()}>
                                        <If when={newDraft() && g().label === 'Today'}>
                                            <DraftRow />
                                        </If>
                                        <Each of={g().chats} key={(c: Chat) => c.path}>
                                            {(c) => <ChatTree chat={c} />}
                                        </Each>
                                    </If>
                                </View>
                            )}
                        </Each>
                        <If
                            when={
                                rest().length > 20 &&
                                groupOpen(grouped(shown()).at(-1)?.label ?? '')
                            }
                        >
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
                <PageIcons />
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
/** One row of Archived: its icon, its name, Unarchive and (for a chat) Delete. */
function ArchivedRow(props: {
    title: string;
    glyph: IconName;
    emoji?: string;
    detail?: string;
    onUnarchive: () => void;
    onDelete?: () => void;
}) {
    const link = (label: string, color: string, onPress: () => void) => (
        <View
            role="button"
            accessibilityLabel={`${label} ${props.title}`}
            onPress={onPress}
            hoverStyle={{ backgroundColor: C().hover }}
            style={{
                paddingHorizontal: S.sm,
                height: z(26),
                justifyContent: 'center',
                borderRadius: R.sm,
            }}
        >
            <Text style={{ fontSize: T.ui, color }}>{label}</Text>
        </View>
    );
    return (
        <View
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.sm,
                height: z(38),
                paddingHorizontal: S.sm,
                borderBottomWidth: 1,
                borderColor: C().border,
            }}
        >
            <View style={{ width: z(18), alignItems: 'center' }}>
                <If when={props.emoji} else={<Icon name={props.glyph} size={14} />}>
                    <Text style={{ fontSize: z(14) }}>{props.emoji!}</Text>
                </If>
            </View>
            <Text
                style={{
                    flex: 1,
                    fontSize: T.body,
                    color: C().fg,
                    numberOfLines: 1,
                    textOverflow: 'ellipsis',
                }}
            >
                {props.title}
            </Text>
            <If when={props.detail}>
                <Text style={{ fontSize: T.meta, color: C().fg3 }}>{props.detail!}</Text>
            </If>
            {link('Unarchive', actionColor(), props.onUnarchive)}
            <If when={props.onDelete}>{() => link('Delete', DANGER, props.onDelete!)}</If>
        </View>
    );
}

export function ArchivedSheet() {
    const chatList = () => {
        const all = chats().flatMap((c) => [c, ...c.branches]);
        // A project's chats show under their project while it's archived.
        return all.filter(
            (c) =>
                meta().archived.includes(c.path) &&
                !(c.project && isArchived('projects', c.project)),
        );
    };
    const projectsList = () => archivedOf('projects');
    const boardList = () => archivedOf('dashboards').filter((n) => dashboards()[n]);
    const appList = () => archivedOf('apps').filter((n) => apps().some((a) => a.name === n));
    const flowList = () => archivedOf('workflows').filter((n) => workflowOf(n));
    const empty = () =>
        !chatList().length &&
        !projectsList().length &&
        !boardList().length &&
        !appList().length &&
        !flowList().length;
    const heading = (text: string) => (
        <Text
            style={{
                fontSize: T.meta,
                fontWeight: '600',
                color: C().fg3,
                marginTop: S.sm,
                marginLeft: S.sm,
            }}
        >
            {text}
        </Text>
    );
    return (
        <Popup
            label="Archived"
            onClose={() => archivedOpen.set(false)}
            width={560}
            maxHeight={560}
            style={{ padding: S.lg, gap: S.sm }}
        >
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ flex: 1, fontSize: T.title, fontWeight: '600', color: C().fg }}>
                    Archived
                </Text>
                <IconButton name="x" label="Close" onPress={() => archivedOpen.set(false)} />
            </View>
            <If when={empty()}>
                <Text style={{ fontSize: T.ui, color: C().fg3, paddingVertical: S.lg }}>
                    Nothing archived. Archive a chat, project, app or dashboard from its menu.
                </Text>
            </If>
            <Scroll style={{ flexShrink: 1 }}>
                <View style={{ gap: z(1) }}>
                    <If when={projectsList().length}>
                        {heading('Projects')}
                        <Each of={projectsList()}>
                            {(p) => (
                                <ArchivedRow
                                    title={projectName(p())}
                                    glyph="folder"
                                    emoji={projectInfo(p()).emoji}
                                    detail={(() => {
                                        const n = chats().filter((c) => c.project === p()).length;
                                        return n ? `${n} chat${n === 1 ? '' : 's'}` : undefined;
                                    })()}
                                    onUnarchive={() =>
                                        void setProjectArchived(p(), projectName(p()), false)
                                    }
                                />
                            )}
                        </Each>
                    </If>
                    <If when={boardList().length}>
                        {heading('Dashboards')}
                        <Each of={boardList()}>
                            {(n) => (
                                <ArchivedRow
                                    title={dashboards()[n()]?.title ?? n()}
                                    glyph="gauge"
                                    emoji={emojiOf(dashboards()[n()]?.icon)}
                                    onUnarchive={() =>
                                        setItemArchived('dashboards', n(), '', false)
                                    }
                                />
                            )}
                        </Each>
                    </If>
                    <If when={appList().length}>
                        {heading('Apps')}
                        <Each of={appList()}>
                            {(n) => (
                                <ArchivedRow
                                    title={apps().find((a) => a.name === n())?.entry.title ?? n()}
                                    glyph="panel"
                                    emoji={emojiOf(apps().find((a) => a.name === n())?.entry.icon)}
                                    onUnarchive={() => setItemArchived('apps', n(), '', false)}
                                />
                            )}
                        </Each>
                    </If>
                    <If when={flowList().length}>
                        {heading('Workflows')}
                        <Each of={flowList()}>
                            {(n) => (
                                <ArchivedRow
                                    title={workflowTitle(n())}
                                    glyph="workflow"
                                    emoji={emojiOf(workflowOf(n())?.icon)}
                                    detail="Off"
                                    onUnarchive={() => setItemArchived('workflows', n(), '', false)}
                                />
                            )}
                        </Each>
                    </If>
                    <If when={chatList().length}>
                        {heading('Chats')}
                        <Each of={chatList()} key={(c: Chat) => c.path}>
                            {(c) => (
                                <ArchivedRow
                                    title={c().title}
                                    glyph="chat"
                                    detail={c().project ? projectName(c().project) : undefined}
                                    onUnarchive={() => void setArchived(c(), false, true)}
                                    onDelete={() => void deleteChat(c())}
                                />
                            )}
                        </Each>
                    </If>
                </View>
            </Scroll>
        </Popup>
    );
}
