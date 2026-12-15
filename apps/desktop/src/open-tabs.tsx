// The open tabs as the sidebar shows them: what each is called and looks like, which item it shows
// (a chat, an app, a dashboard, a workflow, an agent's conversation) and whether that item already has
// a row in Pinned, its menu, and the order the keyboard goes through them in.
import { computed } from 'nsh';
import { withoutContext } from './ask-places';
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
import { isPinned, setPin, type PinKind } from './pins';
import type { MenuItem } from 'nsh/desktop';
import { type Chat, chats } from './chats';
import type { IconName } from './glyphs';
import { agentPage } from './screens/agent';
import { agents, ownerOf, threadLabel } from './store';
import { beside, isChat, sidebarOrder } from './tab-list';
import {
    activate,
    activeTab,
    canReopen,
    closeTab,
    closeTabs,
    fileOf,
    reopenTab,
    sessionOf,
    type Tab,
    tabs,
    tabStatus,
} from './tabs';
import { SEDGE } from './theme';
import { WARN } from './tokens';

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
    configuration: { label: 'Advanced', icon: 'sliders' },
    manual: { label: 'Manual', icon: 'file' },
    settings: { label: 'Settings', icon: 'settings' },
    conversations: { label: 'Conversation', icon: 'thread' },
    agent: { label: 'Agent', icon: 'agent' },
};

const chatByFile = computed(
    () =>
        new Map(
            chats()
                .flatMap((c) => [c, ...c.branches])
                .map((c) => [c.path, c]),
        ),
);

/** A chat's title: as the sidebar has it, else its first words, else what it was last time. */
const chatTitle = (tab: Tab) => {
    const file = fileOf(tab);
    const chat = sessionOf(tab);
    const listed = file ? chatByFile().get(file) : undefined;
    if (listed) return listed.title;
    const first = chat?.items().find((i) => i.kind === 'user') as { text: string } | undefined;
    const text =
        chat?.sessionName() ??
        (first ? withoutContext(first.text).replace(/\s+/g, ' ').trim() : tab.title);
    return text ? text.slice(0, 80) : 'New chat';
};
export const tabTitle = (tab: Tab): string =>
    isChat(tab)
        ? chatTitle(tab)
        : tab.page === 'conversations'
          ? threadLabel(tab.thread ?? 'main')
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
              ? ownerOf(tab.thread ?? 'main')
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

export const STATUS = {
    asks: { color: WARN, words: 'waits for your answer' },
    working: { color: SEDGE, words: 'working' },
    new: { color: '#58a6ff', words: 'has an answer you haven’t seen' },
};

/** What a tab shows, as something that can be pinned in the sidebar; null for sedge's own pages. */
export type Item = { kind: 'chat'; chat: Chat } | { kind: PinKind; name: string };
export function itemOf(tab: Tab): Item | null {
    if (isChat(tab)) {
        const file = fileOf(tab);
        const chat = file ? chatByFile().get(file) : undefined;
        return chat ? { kind: 'chat', chat } : null;
    }
    const page = tab.page!;
    const app = pageApp(page);
    if (app) return { kind: 'apps', name: app };
    const board = pageDashboard(page);
    if (board) return { kind: 'dashboards', name: board };
    if (page === 'workflows' && openWorkflowName())
        return { kind: 'workflows', name: openWorkflowName()! };
    // An agent's own conversation (not one of its signals' or subagents'): its row is the agent's.
    if (page === 'conversations') {
        const owner = ownerOf(tab.thread ?? 'main');
        if ((tab.thread ?? 'main') === (owner === 'main' ? 'main' : `agent:${owner}`))
            return { kind: 'agents', name: owner };
    }
    return null;
}

export const itemPinned = (item: Item) =>
    item.kind === 'chat' ? meta().pinned.includes(item.chat.path) : isPinned(item.kind, item.name);

/** Pins a tab's item (it moves up into Pinned) or lets it go (back down to Open). */
export function pinItem(item: Item, on: boolean) {
    if (item.kind === 'chat') void setPinned(item.chat, on);
    else setPin(item.kind, item.name, on);
}

/**
 * A top-level pin for tab ordering and Close Others. Projects and branches have their own pins.
 * The sidebar decides whether the corresponding row is visible before hiding a tab in Open.
 */
export function inPinned(tab: Tab) {
    const item = itemOf(tab);
    if (!item || !itemPinned(item)) return false;
    return (
        item.kind !== 'chat' || chats().some((c) => c.path === item.chat.path && c.project === null)
    );
}

/** The open tabs in the sidebar's order, for ⌃Tab, ⌘1 to ⌘9 and the Window menu. */
export const orderedTabs = () => sidebarOrder(tabs(), inPinned);

export const stepTab = (by: number) => {
    const to = beside({ tabs: orderedTabs(), active: activeTab() }, by);
    if (to) activate(to);
};
/** The tab at a place, counted from 1; 9 is always the last one. */
export const tabAt = (place: number) => {
    const all = orderedTabs();
    const tab = place === 9 ? all.at(-1) : all[place - 1];
    if (tab) activate(tab.id);
};

/** How an open tab's chat is doing, as its row's dot: waiting for you, working, unread. */
export function tabDot(tab: Tab): { color: string; label: string } | undefined {
    const status = tabStatus(tab);
    return status ? { color: STATUS[status].color, label: STATUS[status].words } : undefined;
}
/** The same for a chat's rows elsewhere in the sidebar (Pinned, a project, the days), while it's open. */
export function chatStatus(path: string) {
    const tab = tabs().find((t) => isChat(t) && fileOf(t) === path);
    return tab ? tabDot(tab) : undefined;
}

/** An Open row's menu: close it or the others, pin what it shows, bring back the last one closed. */
export function tabMenu(tab: Tab): MenuItem[] {
    const item = itemOf(tab);
    const others = tabs()
        .filter((t) => t.id !== tab.id && !inPinned(t))
        .map((t) => t.id);
    return [
        { label: 'Close', shortcut: 'mod+w', onSelect: () => closeTab(tab.id) },
        {
            label: 'Close Others',
            disabled: others.length === 0,
            onSelect: () => closeTabs(others),
        },
        ...(item
            ? [
                  { type: 'separator' as const },
                  {
                      label: itemPinned(item) ? 'Unpin' : 'Pin',
                      onSelect: () => pinItem(item, !itemPinned(item)),
                  },
              ]
            : []),
        { type: 'separator' },
        {
            label: 'Open the Last Closed Tab',
            shortcut: 'mod+shift+t',
            disabled: !canReopen(),
            onSelect: reopenTab,
        },
    ];
}

/** Where an open chat works, for its row's tooltip. */
export const tabFolder = (tab: Tab) => sessionOf(tab)?.folder() ?? null;
