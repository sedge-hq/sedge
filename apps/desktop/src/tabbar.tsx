// The row of tabs along the top of the window: a press goes to one, a drag moves it, × (or a middle
// click's menu) closes it. At its end: a new chat, and the list of everything open. NSH's dock area
// does the dragging; it's only ever one row here, what a tab shows is drawn below it (App.tsx).
import { openWorkflowName, workflowOf, workflowTitle } from './screens/workflows';
import {
    appOf,
    dashboards,
    emojiOf,
    isDynamicPage,
    pageApp,
    pageDashboard,
    pageTitle,
} from './apps';
import { meta, setPinned } from './chatmeta';
import { isPinned, setPin } from './pins';
import { Text, View, windowSize } from 'nsh';
import { DockArea } from 'nsh/base';
import { Menu, type MenuItem, titleBar } from 'nsh/desktop';
import { chats } from './chats';
import { config } from './config';
import { Icon, type IconName } from './glyphs';
import { key } from './prefs';
import { projectName } from './projects';
import { selected } from './screens/conversations';
import { agentPage } from './screens/agent';
import { sidebarOpen } from './shell';
import { agents, ownerOf, threadLabel } from './store';
import { isChat } from './tab-list';
import {
    activate,
    activeTab,
    canReopen,
    closeTab,
    closeTabs,
    fileOf,
    moveTab,
    openChatTab,
    pinTab,
    reopenTab,
    sessionOf,
    type Tab,
    tabs,
    tabStatus,
} from './tabs';
import { C, R, S, SEDGE, T, z } from './theme';
import { DARK } from './tokens';
import { IconButton, tip } from './ui';

/** The app's own pages: their names and icons, for their tabs and ⌘K. */
export const PAGES: Record<string, { label: string; icon: IconName }> = {
    overview: { label: 'Overview', icon: 'gauge' },
    apps: { label: 'Apps', icon: 'grid' },
    agents: { label: 'Agents', icon: 'agent' },
    browser: { label: 'Browser', icon: 'globe' },
    activity: { label: 'Activity', icon: 'inbox' },
    channels: { label: 'Channels', icon: 'chat' },
    signals: { label: 'Signals', icon: 'signal' },
    workflows: { label: 'Workflows', icon: 'workflow' },
    memory: { label: 'Memory', icon: 'brain' },
    models: { label: 'Models', icon: 'chip' },
    connectors: { label: 'Connectors', icon: 'plug' },
    configuration: { label: 'Configuration', icon: 'sliders' },
    manual: { label: 'Manual', icon: 'file' },
    settings: { label: 'Settings', icon: 'settings' },
    conversations: { label: 'Conversation', icon: 'thread' },
    agent: { label: 'Agent', icon: 'agent' },
};

/** A chat's title: as the sidebar has it, else its first words, else what it was last time. */
const chatTitle = (tab: Tab) => {
    const file = fileOf(tab);
    const chat = sessionOf(tab);
    const listed = chats()
        .flatMap((c) => [c, ...c.branches])
        .find((c) => c.path === file);
    if (listed) return listed.title;
    const first = chat?.items().find((i) => i.kind === 'user') as { text: string } | undefined;
    const text = chat?.sessionName() ?? first?.text.replace(/\s+/g, ' ').trim() ?? tab.title;
    return text ? text.slice(0, 80) : 'New chat';
};
export const tabTitle = (tab: Tab): string =>
    isChat(tab)
        ? chatTitle(tab)
        : tab.page === 'conversations'
          ? threadLabel(selected())
          : tab.page === 'agent'
            ? agentPage() === 'main' || !agentPage()
                ? 'sedge'
                : agentPage()!
            : tab.page === 'workflows' && openWorkflowName()
              ? workflowTitle(openWorkflowName()!)
              : isDynamicPage(tab.page!)
                ? pageTitle(tab.page!)
                : (PAGES[tab.page!]?.label ?? tab.page!);
/** An app's or dashboard's own emoji, for its tab. */
export const tabEmoji = (tab: Tab) => {
    const app = tab.page ? pageApp(tab.page) : null;
    if (app) return emojiOf(appOf(app)?.entry.icon);
    const board = tab.page ? pageDashboard(tab.page) : null;
    if (board) return emojiOf(dashboards()[board]?.icon);
    const flow = tab.page === 'workflows' ? openWorkflowName() : null;
    if (flow) return emojiOf(workflowOf(flow)?.icon);
    const agent =
        tab.page === 'agent'
            ? agentPage()
            : tab.page === 'conversations'
              ? ownerOf(selected())
              : null;
    return agent ? emojiOf(agents().find((a) => a.name === agent)?.icon ?? undefined) : undefined;
};

export const tabIcon = (tab: Tab): IconName =>
    isChat(tab)
        ? 'chat'
        : tab.page!.startsWith('dashboard:')
          ? 'gauge'
          : tab.page!.startsWith('app:')
            ? 'panel'
            : (PAGES[tab.page!]?.icon ?? 'file');

const STATUS = {
    asks: { color: '#d29922', words: 'waits for your answer' },
    working: { color: SEDGE, words: 'working' },
    new: { color: '#58a6ff', words: 'has an answer you haven’t seen' },
};

/** Pins what a tab shows (its chat, app or dashboard) to the top of its sidebar section, or lets it go. */
const inSidebar = (tab: Tab): MenuItem[] => {
    const item = (on: boolean, set: (on: boolean) => unknown): MenuItem[] => [
        { label: on ? 'Unpin from Sidebar' : 'Pin in Sidebar', onSelect: () => void set(!on) },
    ];
    if (isChat(tab)) {
        const chat = tab.file ? chats().find((c) => c.path === tab.file) : undefined;
        return chat ? item(meta().pinned.includes(chat.path), (on) => setPinned(chat, on)) : [];
    }
    const app = tab.page ? pageApp(tab.page) : null;
    if (app) return item(isPinned('apps', app), (on) => setPin('apps', app, on));
    const board = tab.page ? pageDashboard(tab.page) : null;
    if (board) return item(isPinned('dashboards', board), (on) => setPin('dashboards', board, on));
    return [];
};

/** The selected tab's fill: firmer than `selected`, which a hover (`hover`) is too close to. */
const ACTIVE = () => (C() === DARK ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.11)');

const menuOf = (tab: Tab): MenuItem[] => {
    const all = tabs();
    const at = all.indexOf(tab);
    const others = all.filter((t) => t !== tab && !t.pinned).map((t) => t.id);
    const right = all
        .slice(at + 1)
        .filter((t) => !t.pinned)
        .map((t) => t.id);
    return [
        { label: 'Close', shortcut: 'mod+w', onSelect: () => closeTab(tab.id) },
        {
            label: 'Close Others',
            disabled: others.length === 0,
            onSelect: () => closeTabs(others),
        },
        {
            label: 'Close to the Right',
            disabled: right.length === 0,
            onSelect: () => closeTabs(right),
        },
        { type: 'separator' },
        {
            label: tab.pinned ? 'Unpin' : 'Pin',
            onSelect: () => pinTab(tab.id, !tab.pinned),
        },
        ...inSidebar(tab),
        { label: 'Move Left', disabled: at === 0, onSelect: () => moveTab(tab.id, at - 1) },
        {
            label: 'Move Right',
            disabled: at === all.length - 1,
            onSelect: () => moveTab(tab.id, at + 1),
        },
        { type: 'separator' },
        {
            label: 'Open the Last Closed Tab',
            shortcut: 'mod+shift+t',
            disabled: !canReopen(),
            onSelect: reopenTab,
        },
    ];
};

/** As wide as fits, down to where a title still says something; beyond that the row scrolls. */
const tabWidth = () => {
    const room = windowSize().width - (sidebarOpen() ? z(244) : z(90)) - z(96);
    const pinned = tabs().filter((t) => t.pinned).length;
    const wide = (room - pinned * z(40)) / Math.max(1, tabs().length - pinned) - z(4);
    return Math.max(z(104), Math.min(z(168), Math.floor(wide)));
};

function TabView(props: { id: string }) {
    const tab = () => tabs().find((t) => t.id === props.id);
    const active = () => activeTab() === props.id;
    const status = () => (tab() ? tabStatus(tab()!) : null);
    const title = () => (tab() ? tabTitle(tab()!) : '');
    const where = () => {
        const folder = tab() && sessionOf(tab()!)?.folder();
        return folder ? ` · ${projectName(folder)}` : '';
    };
    return (
        <View
            tooltip={tip(`${title()}${where()}${status() ? ` · ${STATUS[status()!].words}` : ''}`)}
            onContextMenu={(e) => tab() && void Menu.popup(menuOf(tab()!), e.pagePosition)}
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.sm,
                height: z(28),
                width: tab()?.pinned ? undefined : tabWidth(),
                paddingLeft: S.md - 2,
                paddingRight: tab()?.pinned ? S.md - 2 : S.xs,
                borderRadius: R.sm,
                // The tab you're in stands out from a hovered one (4 %): a firmer fill, its title at
                // full strength and a touch heavier, the others' titles quieter.
                backgroundColor: active() ? ACTIVE() : 'transparent',
            }}
            hoverStyle={active() ? undefined : { backgroundColor: C().hover }}
        >
            <If
                when={status()}
                else={
                    <If
                        when={tab() && tabEmoji(tab()!)}
                        else={
                            <Icon
                                name={tab() ? tabIcon(tab()!) : 'chat'}
                                size={13}
                                color={active() ? C().fg : C().fg3}
                            />
                        }
                    >
                        <Text style={{ fontSize: z(12) }}>{tabEmoji(tab()!)!}</Text>
                    </If>
                }
            >
                <View
                    style={{
                        width: z(13),
                        height: z(13),
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                >
                    <View
                        style={{
                            width: z(7),
                            height: z(7),
                            borderRadius: R.round(z(7)),
                            backgroundColor: status() ? STATUS[status()!].color : 'transparent',
                        }}
                    />
                </View>
            </If>
            <If when={!tab()?.pinned}>
                <Text
                    style={{
                        flex: 1,
                        minWidth: 0,
                        fontSize: T.meta,
                        fontWeight: active() ? '500' : '400',
                        color: active() ? C().fg : C().fg3,
                        numberOfLines: 1,
                        textOverflow: 'ellipsis',
                    }}
                >
                    {title()}
                </Text>
                <IconButton
                    name="x"
                    size={11}
                    label={`Close ${title()}`}
                    onPress={() => closeTab(props.id)}
                />
            </If>
        </View>
    );
}

/** Everything open, by name: with many tabs, some are out of sight. */
const listOpen = () =>
    void Menu.popup([
        ...tabs().map((tab) => ({
            label: `${tabTitle(tab).slice(0, 60)}${tabStatus(tab) ? ` (${STATUS[tabStatus(tab)!].words})` : ''}`,
            checked: tab.id === activeTab(),
            onSelect: () => activate(tab.id),
        })),
        { type: 'separator' as const },
        {
            label: 'Open the Last Closed Tab',
            shortcut: 'mod+shift+t',
            disabled: !canReopen(),
            onSelect: reopenTab,
        },
        {
            label: 'Close All but This One',
            disabled: tabs().filter((t) => !t.pinned).length < 2,
            onSelect: () =>
                closeTabs(
                    tabs()
                        .filter((t) => !t.pinned && t.id !== activeTab())
                        .map((t) => t.id),
                ),
        },
    ]);

export function TabBar() {
    const layout = () => {
        const ids = tabs().map((t) => t.id);
        return {
            center: {
                type: 'split' as const,
                id: 1,
                axis: 'horizontal' as const,
                children: [
                    {
                        type: 'tabs' as const,
                        id: 2,
                        panels: ids,
                        activeIndex: Math.max(0, ids.indexOf(activeTab() ?? '')),
                    },
                ],
            },
        };
    };
    /** A press or a drag, as the row reports it: which tab is in front, and one that's elsewhere now. */
    const changed = (next: ReturnType<typeof layout>) => {
        const row = next.center.children.find((n) => n.type === 'tabs');
        const ids = tabs().map((t) => t.id);
        if (!row || next.center.children.length !== 1 || row.panels.length !== ids.length) return;
        const front = row.panels[row.activeIndex ?? 0];
        const moved = row.panels.find((id, i) => id !== ids[i]);
        if (moved && front) moveTab(front, row.panels.indexOf(front));
        if (front && front !== activeTab()) activate(front);
    };
    return (
        <View
            desktop={config.hiddenTitleBar ? { windowDrag: true } : undefined}
            style={{
                height: z(40),
                flexShrink: 0,
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.xs,
                paddingRight: S.sm,
                paddingLeft:
                    config.hiddenTitleBar && !sidebarOpen() ? titleBar().left + S.sm : S.sm,
                borderBottomWidth: 1,
                borderColor: C().border,
                backgroundColor: C().sidebar,
            }}
        >
            <If when={!config.hiddenTitleBar || !sidebarOpen()}>
                <View
                    tooltip={tip(
                        `${sidebarOpen() ? 'Hide' : 'Show'} the sidebar (${key('mod+\\')})`,
                    )}
                >
                    <IconButton
                        name="sidebar"
                        label={sidebarOpen() ? 'Hide the sidebar' : 'Show the sidebar'}
                        onPress={() => sidebarOpen.set(!sidebarOpen())}
                    />
                </View>
            </If>
            <DockArea
                compact={false}
                layout={layout()}
                onLayoutChange={({ layout: next }) => changed(next as ReturnType<typeof layout>)}
                renderPanel={() => <View />}
                renderTab={(tab) => <TabView id={tab.panel} />}
                renderDropIndicator={() => <View />}
                tabBarStyle={{ height: z(40), paddingTop: z(6) }}
                tabStyle={{ marginRight: z(2) }}
                contentStyle={{ height: 0 }}
                style={{ flex: 1, height: z(40), minWidth: 0 }}
            />
            <View tooltip={tip(`New chat (${key('mod+t')})`)}>
                <IconButton
                    name="plus"
                    label="New tab"
                    onPress={() => void openChatTab(null, undefined, true)}
                />
            </View>
            <View tooltip={tip('Everything open')}>
                <IconButton name="chevronDown" label="Open tabs" onPress={listOpen} />
            </View>
        </View>
    );
}
