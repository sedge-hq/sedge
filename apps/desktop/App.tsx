// Sedge's desktop app (experimental), on Native Shell. One window with the content running to the top
// (hidden title bar, traffic lights in the sidebar, the system sidebar material behind it); the
// app lives in the menu bar (Tray) and hides its Dock icon while no window is open.
import { AppTabs } from './src/app-tabs';
import { AppsPage } from './src/screens/apps-page';
import { AgentsPage } from './src/screens/agents-page';
import fs from 'fs/promises';
import { effect, mount, Scroll, signal, Text, View } from 'nsh';
import { fuzzyFilter } from './src/fuzzy';
import { bindKeys } from './src/keys';
import {
    endTerminals,
    evalInTerminal,
    pressInTerminal,
    newTerminal,
    TerminalPanel,
    terminalCovered,
    terminalOpen,
    toggleTerminal,
    typeInTerminal,
} from './src/terminal-panel';
import { listScroller } from './src/list-scroll';
import { logDisplay } from './src/display-log';
import { isMaintenance } from './src/launch';
import { Input } from 'nsh/base';
import process from 'process';
import { Application, displays, Menu, Tray, Window } from 'nsh/desktop';
import { Dock } from 'sedge-native';
import { chats } from './src/chats';
import { meta, toast } from './src/chatmeta';
import { setZoom, stepZoom } from './src/zoom';
import { config } from './src/config';
import { Icon, type IconName } from './src/glyphs';
import { choosing, closePopovers, devKeys, ModelPicker } from './src/modelpicker';
import { pickModel } from './src/pickers';
import {
    ensureDaemon,
    restartNow,
    setStartAtLogin,
    startNow,
    stopNow,
    stoppingWithTheApp,
} from './src/lifecycle';
import { devInstall, searchFor } from './src/screens/extensions';
import {
    AccountSheet,
    accountSheet,
    closeAccountSheet,
    devAccount,
    openBrowser,
} from './src/accounts';
import { Onboarding, onboardingOpen, onboardingStep } from './src/onboarding';
import { prefsLoaded } from './src/prefs';
import {
    closeSignIn,
    flow,
    Models,
    providers,
    SignInSheet,
    startSignIn,
} from './src/screens/models';
import { panelOpen, panelTab } from './src/panel';
import {
    ConnectForm,
    connectForm,
    KindChooser,
    kindChooser,
    openAdd,
    presetSettings,
    openEdit,
} from './src/screens/connect-form';
import {
    addProject,
    openIn,
    project,
    projectInfo,
    projectList,
    projectName,
    setProjectInfo,
} from './src/projects';
import { answerRewind, rewindPicker, rewindTo, userMessages } from './src/rewind';
import { followAppIcon, iconStyle, trayIcon, type IconStyle } from './src/icons';
import { memoryStore } from './src/memory-store';
import {
    actionsFor,
    attach,
    attachFrom,
    besidePointing,
    Chat,
    chatAttachments,
    chatDraft,
    revealActions,
    sendComposer,
    startChat,
} from './src/screens/chat';
import { fromText } from './src/attachments';
import { problemScreen } from './src/connect-words';
import { startNotices } from './src/notices';
import { logFile, step } from './src/log';
import { checkForUpdates, installUpdateForTest, startUpdates, updateLabel } from './src/updates';
import { prefs, setPref } from './src/prefs';
import { setPin } from './src/pins';
import { Channels } from './src/screens/channels';
import {
    logFor,
    logPaused,
    page as signalsPage,
    Signals,
    testRequest,
} from './src/screens/signals';
import { Conversations, post, selected } from './src/screens/conversations';
import { askAboutApp, asking, pointing } from './src/screens/app-screen';
import { sendIn } from './src/screens/workflow-chat';
import { Browser as BrowserScreen } from './src/screens/browser';
import {
    appPage,
    apps,
    dashboardPage,
    dashboards,
    emojiOf,
    loadApps,
    openApp,
    openDashboard,
} from './src/apps';
import {
    APP_STARTERS,
    DASHBOARD_STARTERS,
    WORKFLOW_STARTERS,
} from '../../packages/core/src/starters';
import { devClickIn, devProbe, watchPages } from './src/app-view';
import {
    loadWorkflows,
    openWorkflow,
    showWorkflowPane,
    workflowNames,
    workflowOf,
    Workflows,
    workflowTitle,
} from './src/screens/workflows';
import {
    closePreview as closeSkillPreview,
    preview as previewSkill,
    search as searchSkills,
} from './src/screens/skills';
import { Memory } from './src/screens/memory';
import { Connectors, connectorsTab, run as runCli } from './src/screens/connectors';
import { Activity, activityAgent, activityTab } from './src/screens/activity';
import { AgentPage, openAgent, save as saveAgent } from './src/screens/agent';
import { askNewAgent, NewAgentSheet, newAgentSheet } from './src/screens/new-agent';
import { Manual, readPart, searchManual } from './src/screens/manual';
import { Overview } from './src/screens/overview';
import {
    addModelProvider,
    applyAppearance,
    restoreAppearance,
    scheme,
    Settings,
    settingsQuery,
    settingsSection,
    openConfiguration,
} from './src/screens/settings';
import { TabStrip } from './src/tab-strip';
import { BAR, screen, sidebarOpen, hasTabStrip, type Screen } from './src/shell';
import {
    ArchivedSheet,
    archiveAllChats,
    archivedOpen,
    chatMenu,
    chatScroller,
    currentChat,
    devHover,
    openFolder,
    newDashboard,
    Sidebar,
    sidebarFilter,
    switcherOpen,
} from './src/sidebar';
import {
    accounts,
    agents,
    approvals,
    daemon,
    connections,
    decide,
    kinds,
    models,
    pi,
    startAll,
    onDaemon,
    status,
    threadLabel,
    threads,
    windowFocusChanged,
} from './src/store';
import { front, sessions } from './src/sessions';
import {
    activate,
    activeTab,
    canReopen,
    closeTab,
    closeTabs,
    openChatTab,
    reopenTab,
    startTabs,
    tabs,
} from './src/tabs';
import { appPanel } from './src/app-panels';
import { orderedTabs, PAGES, stepTab, tabAt, tabEmoji, tabIcon, tabTitle } from './src/open-tabs';
import { endpointForm, EndpointSheet, openEndpoint } from './src/screens/endpoints';
import { finding, openFinder } from './src/screens/local-models';
import { Popup } from './src/popup';
import { lookFor, LookSheet } from './src/look-sheet';
import { isArchived } from './src/archive';
import { C, R, S, T, z } from './src/theme';

// Every start-up step is logged (src/log.ts), and one that throws on a platform costs only itself:
// the window still opens.
console.log(
    `Sedge ${config.dev ? 'dev' : 'release'} build starting on ${config.os}; log: ${logFile() ?? 'the terminal'}`,
);
step('daemon client', () => {
    // Apps and dashboards are listed, and sedge's requests to open pages answered, once it's reached.
    onDaemon(() => {
        void loadApps();
        watchPages();
    });
    startAll();
});
step('updates', () => startUpdates());
// A pressed notification opens what it's about.
step('notifications', () =>
    startNotices((target) => {
        if (target.to === 'approval' || target.to === 'inbox') {
            activityAgent.set(null);
            activityTab.set(target.to === 'approval' ? 'Approvals' : 'Inbox');
            showWindow('activity');
        } else if (target.to === 'conversation') {
            selected.set(target.thread);
            showWindow('conversations');
        } else showWindow(problemScreen(target, connections(), accounts()));
    }),
);
// Use the sedge that's running, or start the one inside the app; the welcome on first run.
void ensureDaemon()
    .catch((e) => console.error(`starting sedge: ${String(e)}`))
    .finally(() => void startTabs());
void prefsLoaded.then(() => !prefs().onboarded && onboardingOpen.set(true));
step('app icon', () => followAppIcon());

const windowOpen = signal(true);

const SCREENS: Array<[Screen, string]> = [
    ['chat', 'Chat'],
    ['overview', 'Overview'],
    ['apps', 'Apps'],
    ['agents', 'Agents'],
    ['activity', 'Activity'],
    ['channels', 'Channels'],
    ['signals', 'Signals'],
    ['workflows', 'Workflows'],
    ['memory', 'Memory'],
    ['connectors', 'Connectors'],
    ['models', 'Models'],
    ['manual', 'Manual'],
    ['settings', 'Settings'],
];

// The menu bar: status, the approvals waiting (answerable from the menu), open, quit.
step('quit mode', () => Application.setQuitMode('explicit'));
effect(() => {
    const pending = approvals();
    step('tray', () =>
        Tray.set({
            icon: trayIcon(),
            tooltip: 'Sedge',
            title: pending.length ? [{ text: ` ${pending.length}` }] : [],
            menu: [
                {
                    label: `Sedge: ${daemon.status() === 'connected' ? (status()?.running.length ? 'working' : 'idle') : daemon.status()}`,
                    disabled: true,
                },
                { type: 'separator' },
                ...(pending.length
                    ? pending.map((held) => ({
                          label: `${threadLabel(held.thread)}: ${held.summary.replace(/\s+/g, ' ').slice(0, 50)}${held.untrusted ? ' (outside content)' : ''}`,
                          submenu: [
                              // One that needs secrets is approved where they can be typed.
                              held.needs?.some((need) => !need.optional)
                                  ? {
                                        label: 'Approve',
                                        onSelect: () => {
                                            activityTab.set('Approvals');
                                            showWindow('activity');
                                        },
                                    }
                                  : {
                                        label: 'Approve',
                                        onSelect: () => void decide(held.id, true),
                                    },
                              { label: 'Deny', onSelect: () => void decide(held.id, false) },
                          ],
                      }))
                    : [{ label: 'No approvals waiting', disabled: true }]),
                { type: 'separator' },
                {
                    label: 'Open Sedge',
                    shortcut: 'mod+o',
                    onSelect: () => (console.log('window: tray menu Open Sedge'), showWindow()),
                },
                { label: updateLabel, onSelect: () => void checkForUpdates(false) },
                { label: 'New Chat', onSelect: () => newChat() },
                { type: 'separator' },
                { role: 'quit' },
            ],
            onClick: () => (console.log('window: tray clicked'), showWindow()),
        }),
    );
});

/**
 * Opens the main window (made again when it was closed) and brings it forward. Each step is in
 * the log, so a window that doesn't come back says where it stopped.
 */
function showWindow(to?: Screen, focus = true) {
    if (to) screen.set(to);
    const was = windowOpen();
    console.log(`window: show${to ? ` ${to}` : ''} (it was ${was ? 'open' : 'closed'})`);
    windowOpen.set(true);
    void Dock.setVisible(true);
    if (!focus) return;
    const bringForward = (when: string) => {
        const main = Window.get('main');
        console.log(`window: focus ${when}: ${main ? 'found' : 'no main window yet'}`);
        main?.focus();
    };
    bringForward('now');
    // A closed window is made again on the next commit: focus it once it's there.
    if (!was) setTimeout(() => bringForward('after reopening'), 150);
}

// The OS asks the app to show itself: a Dock click on macOS, a second launch on Windows and Linux
// (which reports `reopen` first, then `secondInstance` with its arguments). A maintenance launch
// (an installer's or uninstaller's) is not a request for the window: the show waits a moment so
// its `secondInstance` can call it off.
let pendingShow: ReturnType<typeof setTimeout> | undefined;
step('reopen', () =>
    Application.on('reopen', () => {
        console.log('window: reopen asked');
        clearTimeout(pendingShow);
        pendingShow = setTimeout(() => showWindow(), 120);
    }),
);
step('second launch', () =>
    Application.on('secondInstance', ({ args }) => {
        console.log(`window: second launch (${args.length ? args.join(' ') : 'no arguments'})`);
        if (isMaintenance(args)) {
            clearTimeout(pendingShow);
            console.log('window: a maintenance launch, so the window stays as it is');
        }
    }),
);
// "Keep running after you quit" off: quitting the app stops sedge too (its own run finishes first).
step('quit', () =>
    Application.on('quit', async () => {
        // The chat process ends with the app, and isn't started again.
        console.log('quit: ending the chats');
        for (const chat of sessions()) chat.stop();
        endTerminals();
        if (prefs().quitStopsSedge) stoppingWithTheApp();
        if (prefs().quitStopsSedge)
            await daemon.call('Shutdown', { restart: false }).catch(() => undefined);
    }),
);
step('appearance', () => {
    applyAppearance();
    void prefsLoaded.then(restoreAppearance);
});
// The scale, the window's size in points and (Windows) in pixels with its DPI: at start-up and
// whenever they change, so a log says what the drawing and the clicks were working with.
step('display log', () => logDisplay());

// The application menu (macOS's menu bar) with the usual shortcuts. On Windows and Linux NSH's
// window model v2 doesn't show an application menu yet, so the same shortcuts go to `bindKeys`.
// Quitting is never the app's own key: Command+Q is the menu's Quit role, and Control+Q quits
// through NSH itself on Windows and Linux (binding it there throws).
const isMac = process.platform === 'macos';
const moveThread = (by: number) => {
    const list = threads();
    const at = list.indexOf(selected());
    selected.set(list[(at + by + list.length) % list.length] ?? 'main');
    screen.set('conversations');
};
/** ⌘N: a plain chat (sedge's workspace); ⇧⌘N: a new chat in the open chat's project. */
/** New chat (⌘N, the sidebar): the blank chat if one is open, else a new one. */
const newChat = () => (void openChatTab(null), showWindow('chat'));
/** New tab (⌘T, the tab bar's +): always a tab of its own. */
const newTab = () => (void openChatTab(null, undefined, true), showWindow('chat'));
const newProjectChat = () => (
    void openIn(project()).catch((e) => pi.fail('start a new chat', e)),
    showWindow('chat')
);
const openSettings = () => showWindow('settings');
/** ⌘W: the tab. */
const closeFront = () => {
    // The last one leaves an empty chat behind it: closing the window is ⇧⌘W.
    if (tabs().length === 1 && !pi.items().length && screen() === 'chat') return;
    if (activeTab()) closeTab(activeTab()!);
};
effect(() => {
    const go = SCREENS.map(([id, label]) => ({
        label,
        checked: screen() === id,
        onSelect: () => showWindow(id),
    }));
    const chat = currentChat();
    step('menus', () =>
        Menu.setApplicationMenu([
            {
                label: 'Sedge',
                submenu: [
                    { role: 'about' },
                    { type: 'separator' },
                    { label: 'Settings', shortcut: 'mod+,', onSelect: openSettings },
                    { type: 'separator' },
                    { role: 'hide' },
                    { role: 'hideOthers' },
                    { role: 'showAll' },
                    { type: 'separator' },
                    { role: 'quit' },
                ],
            },
            {
                label: 'File',
                submenu: [
                    { label: 'New Chat', shortcut: 'mod+n', onSelect: newChat },
                    { label: 'New Tab', shortcut: 'mod+t', onSelect: newTab },
                    {
                        label: 'New Chat in Project',
                        shortcut: 'mod+shift+n',
                        disabled: !project(),
                        onSelect: newProjectChat,
                    },
                    {
                        label: 'Open Folder as Project',
                        shortcut: 'mod+o',
                        onSelect: () => void openFolder(),
                    },
                    {
                        label: 'Search',
                        shortcut: 'mod+k',
                        onSelect: () => (showWindow(), switcherOpen.set(true)),
                    },
                    { type: 'separator' },
                    ...(chat ? [{ label: 'Chat', submenu: chatMenu(chat) }] : []),
                    { label: 'Archived', onSelect: () => archivedOpen.set(true) },
                    { type: 'separator' },
                    {
                        label: 'Close Tab',
                        shortcut: 'mod+w',
                        onSelect: closeFront,
                    },
                    {
                        label: 'Close Window',
                        shortcut: 'mod+shift+w',
                        onSelect: () => Window.get('main')?.close(),
                    },
                ],
            },
            {
                label: 'Edit',
                submenu: [
                    { role: 'undo' },
                    { role: 'redo' },
                    { type: 'separator' },
                    { role: 'cut' },
                    { role: 'copy' },
                    { role: 'paste' },
                    { role: 'selectAll' },
                ],
            },
            {
                label: 'View',
                submenu: [
                    ...go,
                    { type: 'separator' },
                    {
                        label: sidebarOpen() ? 'Hide Sidebar' : 'Show Sidebar',
                        shortcut: 'mod+\\',
                        onSelect: () => sidebarOpen.set(!sidebarOpen()),
                    },
                    {
                        label: terminalOpen() ? 'Hide Terminal' : 'Show Terminal',
                        shortcut: 'ctrl+`',
                        onSelect: toggleTerminal,
                    },
                    { type: 'separator' },
                    { label: 'Zoom In', shortcut: 'mod+=', onSelect: () => stepZoom(1) },
                    { label: 'Zoom Out', shortcut: 'mod+minus', onSelect: () => stepZoom(-1) },
                    { label: 'Actual Size', shortcut: 'mod+0', onSelect: () => setZoom(1) },
                    { type: 'separator' },
                    {
                        label: 'Previous Conversation',
                        shortcut: 'mod+[',
                        onSelect: () => moveThread(-1),
                    },
                    {
                        label: 'Next Conversation',
                        shortcut: 'mod+]',
                        onSelect: () => moveThread(1),
                    },
                    { type: 'separator' },
                    {
                        label: 'Stop',
                        shortcut: 'escape',
                        when: 'notEditing',
                        disabled: !pi.busy(),
                        onSelect: () => pi.abort(),
                    },
                    { role: 'toggleFullScreen' },
                ],
            },
            {
                label: 'Window',
                submenu: [
                    { role: 'minimize' },
                    { role: 'zoom' },
                    { type: 'separator' },
                    {
                        label: 'Next Tab',
                        shortcut: 'mod+shift+]',
                        onSelect: () => stepTab(1),
                    },
                    {
                        label: 'Previous Tab',
                        shortcut: 'mod+shift+[',
                        onSelect: () => stepTab(-1),
                    },
                    {
                        label: 'Open the Last Closed Tab',
                        shortcut: 'mod+shift+t',
                        disabled: !canReopen(),
                        onSelect: reopenTab,
                    },
                    { type: 'separator' },
                    ...orderedTabs()
                        .slice(0, 9)
                        .map((tab, i) => ({
                            label: tabTitle(tab).slice(0, 60),
                            shortcut: `mod+${i + 1}`,
                            checked: tab.id === activeTab(),
                            onSelect: () => (showWindow(), activate(tab.id)),
                        })),
                ],
            },
        ]),
    );
});
bindKeys(
    {
        'ctrl+tab': () => stepTab(1),
        // In a terminal too: the same key hides it.
        'ctrl+`': toggleTerminal,
        'ctrl+shift+tab': () => stepTab(-1),
        // Bound here too: macOS has a menu item of its own for it, which would win over ours.
        'mod+shift+t': reopenTab,
    },
    { when: 'always' },
);
bindKeys({ escape: () => pi.busy() && pi.abort() }, { when: 'always' });
if (!isMac) {
    bindKeys({
        'mod+,': openSettings,
        'mod+n': newChat,
        'mod+shift+n': newProjectChat,
        'mod+k': () => switcherOpen.set(true),
        'mod+t': newTab,
        'mod+w': closeFront,
        'mod+shift+w': () => Window.get('main')?.close(),
        ...Object.fromEntries(
            Array.from({ length: 9 }, (_, i) => [`mod+${i + 1}`, () => tabAt(i + 1)]),
        ),
        'mod+[': () => moveThread(-1),
        'mod+]': () => moveThread(1),
        'mod+\\': () => sidebarOpen.set(!sidebarOpen()),
        'mod+=': () => stepZoom(1),
        'mod+shift+=': () => stepZoom(1),
        'mod+minus': () => stepZoom(-1),
        'mod+0': () => setZoom(1),
    });
}

/** ⌘K: jump to a chat or a conversation by typing part of its name. */
/** One thing ⌘K finds: what it's called, what it is, its icon (or its own emoji) and where it goes. */
type Found = { label: string; kind: string; icon: IconName; emoji?: string; go: () => void };

function Switcher() {
    const query = signal('');
    const at = signal(0);
    const ROW = z(32);
    const list = listScroller(() => z(384));
    if (!workflowNames().length) void loadWorkflows();
    const toChat = (go: Promise<unknown>) => void go.then(() => screen.set('chat'));
    const all = (): Found[] => {
        const open = new Set(tabs().map((t) => t.page));
        return [
            ...tabs().map((t) => ({
                label: tabTitle(t),
                kind: 'Open tab',
                icon: tabIcon(t),
                emoji: tabEmoji(t),
                go: () => activate(t.id),
            })),
            ...Object.entries(dashboards())
                .filter(
                    ([name]) => !open.has(dashboardPage(name)) && !isArchived('dashboards', name),
                )
                .map(([name, board]) => ({
                    label: board.title,
                    kind: 'Dashboard',
                    icon: 'gauge' as IconName,
                    emoji: emojiOf(board.icon),
                    go: () => openDashboard(name),
                })),
            ...apps()
                .filter((a) => !open.has(appPage(a.name)) && !isArchived('apps', a.name))
                .map((a) => ({
                    label: a.entry.title,
                    kind: 'App',
                    icon: 'panel' as IconName,
                    emoji: emojiOf(a.entry.icon),
                    go: () => openApp(a.name),
                })),
            ...chats()
                .filter((c) => !meta().archived.includes(c.path))
                .map((c) => ({
                    label: c.title,
                    kind: c.project ? projectName(c.project) : 'Chat',
                    icon: 'chat' as IconName,
                    go: () => void openIn(c.project, c.path),
                })),
            ...SCREENS.filter(([id]) => id !== 'chat' && !open.has(id)).map(([id, label]) => ({
                label,
                kind: 'Page',
                icon: PAGES[id]?.icon ?? ('file' as IconName),
                go: () => screen.set(id),
            })),
            ...projectList()
                .filter((p) => !isArchived('projects', p))
                .map((p) => ({
                    label: projectName(p),
                    kind: 'New chat in project',
                    icon: 'folder' as IconName,
                    emoji: projectInfo(p).emoji,
                    go: () => toChat(openIn(p)),
                })),
            ...agents().map((a) => ({
                label: a.name === 'main' ? 'sedge' : a.name,
                kind: 'Agent',
                icon: 'agent' as IconName,
                go: () => openAgent(a.name),
            })),
            ...workflowNames()
                .filter((n) => !isArchived('workflows', n))
                .map((name) => ({
                    label: workflowTitle(name),
                    kind: 'Workflow',
                    icon: 'workflow' as IconName,
                    emoji: emojiOf(workflowOf(name)?.icon),
                    go: () => (screen.set('workflows'), openWorkflow(name)),
                })),
            ...threads().map((t) => ({
                label: threadLabel(t),
                kind: 'Conversation',
                icon: 'thread' as IconName,
                go: () => (selected.set(t), screen.set('conversations')),
            })),
            { label: 'New chat', kind: 'Action', icon: 'plus', go: () => toChat(openIn(null)) },
            {
                label: 'New app from scratch',
                kind: 'Action',
                icon: 'plus',
                go: () => startChat('Make me an app: '),
            },
            ...APP_STARTERS.map((s) => ({
                label: `New app: ${s.title}`,
                kind: 'Starter',
                icon: 'sparkle' as IconName,
                emoji: s.icon,
                go: () => startChat(s.prompt),
            })),
            { label: 'New dashboard', kind: 'Action', icon: 'plus', go: newDashboard },
            ...WORKFLOW_STARTERS.map((s) => ({
                label: `New workflow: ${s.title}`,
                kind: 'Starter',
                icon: 'sparkle' as IconName,
                emoji: s.icon,
                go: () => startChat(s.prompt),
            })),
            ...DASHBOARD_STARTERS.map((s) => ({
                label: `New dashboard: ${s.title}`,
                kind: 'Starter',
                icon: 'sparkle' as IconName,
                emoji: s.icon,
                go: () => startChat(s.prompt),
            })),
            { label: 'New agent', kind: 'Action', icon: 'plus', go: () => askNewAgent() },
            {
                label: 'Archive all chats',
                kind: 'Action',
                icon: 'archive',
                go: () => void archiveAllChats(),
            },
            { label: 'Archived', kind: 'Page', icon: 'archive', go: () => archivedOpen.set(true) },
            {
                label: 'Advanced settings',
                kind: 'Settings',
                icon: 'sliders',
                go: openConfiguration,
            },
        ];
    };
    const matches = () => fuzzyFilter(all(), query(), (m) => [m.label, m.kind]);
    const move = (to: number) => {
        at.set(Math.max(0, Math.min(matches().length - 1, to)));
        list.show(at() * ROW, ROW);
    };
    bindKeys(
        {
            up: () => move(at() - 1),
            down: () => move(at() + 1),
            pageup: () => move(at() - list.rows(ROW)),
            pagedown: () => move(at() + list.rows(ROW)),
        },
        { when: 'always' },
    );
    const pick = (m: Found | undefined) => {
        m?.go();
        switcherOpen.set(false);
    };
    return (
        <Popup
            label="Search everything"
            onClose={() => switcherOpen.set(false)}
            width={520}
            top={96}
            style={{ padding: S.sm, gap: z(2) }}
        >
            <Input
                autoFocus
                value={query()}
                onChange={({ value }) => (query.set(value), at.set(0), list.top())}
                onSubmit={() => pick(matches()[at()])}
                submitBehavior="submit"
                placeholder="Search chats, apps, pages, or do something"
                style={{
                    fontSize: T.title,
                    paddingHorizontal: S.md,
                    paddingVertical: S.sm + 2,
                    borderWidth: 0,
                    backgroundColor: 'transparent',
                    color: C().fg,
                    placeholderColor: C().fg3,
                }}
            />
            <View style={{ height: z(1), backgroundColor: C().border, marginVertical: S.xs }} />
            <Scroll
                ref={list.ref}
                onScroll={list.onScroll}
                style={{ maxHeight: z(384), flexShrink: 1 }}
            >
                <Each of={matches()}>
                    {(m, i) => (
                        <View
                            role="button"
                            onPress={() => pick(m())}
                            style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: S.sm,
                                paddingHorizontal: S.md,
                                height: ROW,
                                borderRadius: R.sm,
                                backgroundColor: i() === at() ? C().selected : 'transparent',
                            }}
                        >
                            <View
                                style={{
                                    width: z(18),
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                }}
                            >
                                <If when={m().emoji} else={<Icon name={m().icon} size={14} />}>
                                    <Text style={{ fontSize: z(14) }}>{m().emoji!}</Text>
                                </If>
                            </View>
                            <Text
                                style={{
                                    fontSize: T.ui,
                                    color: C().fg,
                                    flex: 1,
                                    numberOfLines: 1,
                                    textOverflow: 'ellipsis',
                                }}
                            >
                                {m().label}
                            </Text>
                            <Text style={{ fontSize: T.meta, color: C().fg3 }}>{m().kind}</Text>
                        </View>
                    )}
                </Each>
            </Scroll>
        </Popup>
    );
}

/** "Archived “…” · Undo", for a few seconds. */
function Toast() {
    return (
        <View
            style={{ position: 'absolute', bottom: z(96), left: 0, right: 0, alignItems: 'center' }}
        >
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: S.md,
                    paddingHorizontal: S.lg,
                    height: z(36),
                    borderRadius: R.round(z(36)),
                    backgroundColor: C().fg,
                    boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
                }}
            >
                <Text style={{ fontSize: T.ui, color: C().bg }}>{toast()?.text ?? ''}</Text>
                <If when={toast()?.undo}>
                    <View
                        role="button"
                        style={{ borderBottomWidth: 1, borderBottomColor: C().bg }}
                        onPress={() => (toast()?.undo?.(), toast.set(null))}
                    >
                        <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().bg }}>
                            Undo
                        </Text>
                    </View>
                </If>
            </View>
        </View>
    );
}

// DEV ONLY: the NSH dev host isn't an app bundle, so UI automation can't reach it. A command
// file in the app data folder (dev builds only) drives the same handlers the buttons, inputs and tray menu call.
type DemoCmd = {
    pi?: string;
    /** The terminal panel: shows or hides it, or opens another terminal. */
    terminal?: 'toggle' | 'new';
    /** Opens a terminal in this folder. */
    terminalIn?: string;
    /** Types into the terminal in front, as the keyboard would. */
    terminalType?: string;
    /** Runs a script in the terminal's page and logs the result. */
    terminalEval?: string;
    /** Presses keys in the terminal through the input method (Ghostty, macOS): key code, characters, unmodified, modifier flags. */
    terminalPress?: Array<[number, string, string, number]>;
    /** Answers the open question cards in every chat (`save_app`'s "Make the app…?"). */
    answer?: string;
    /** Opens an app with Ask sedge beside it and sends `text` from its panel. */
    askApp?: { app: string; text: string };
    look?: { kind: 'app' | 'dashboard' | 'project'; name: string } | null;
    /** Opens or closes Ask sedge beside apps. */
    asking?: boolean;
    say?: string;
    /** The conversation `say` posts to (default main). */
    sayTo?: string;
    pick?: 'approve' | 'deny';
    /** Answers one held call by id, answered or not (to see a stale answer's message). */
    decide?: { id: string; approve: boolean };
    screen?: Screen;
    thread?: string;
    window?: 'open' | 'close';
    scheme?: 'light' | 'dark' | 'system';
    draft?: string;
    post?: string;
    icon?: IconStyle;
    mode?: 'followUp' | 'steer';
    reveal?: boolean;
    abort?: boolean;
    send?: boolean | 'other';
    settings?: string;
    project?: string | null;
    addProject?: string;
    panel?: 'Files' | 'Changes' | 'Output' | 'Terminal' | false;
    rewind?: boolean;
    rewindAt?: number;
    openChat?: { project: string | null; path: string };
    pasteLong?: number;
    onboarding?: number | false;
    account?: Parameters<typeof devAccount>[0] & { close?: boolean };
    /** Runs an update check without NSH's prompt and installs what it finds (a test build). */
    updateTest?: boolean;
    /** Opens the Manual: a search, or a part by id. */
    manual?: { search?: string; read?: string };
    /** Sets the sidebar's filter. */
    sidebarFilter?: { text: string; only: 'all' | 'drafts' | 'loose' };
    /** Opens an agent's page. */
    agentPage?: string;
    /** Saves settings on the open agent's page, as its controls do. */
    agentSave?: Record<string, unknown>;
    /** Opens Add an AI model provider… (Settings › Accounts). */
    addModel?: boolean;
    /** Opens sedge's model list (`open`), or moves its highlight down `down` rows as ↓ does. */
    modelPicker?: { open?: boolean; down?: number; close?: boolean };
    /**
     * Opens the choice of kinds (New signal…, New channel…), the add form for a kind, or the edit
     * form of a connection; false closes it.
     */
    connectForm?:
        | {
              choose?: 'signal' | 'channel';
              kind?: string;
              edit?: string;
              settings?: Record<string, string>;
          }
        | false;
    newAgent?: boolean;
    newChat?: boolean;
    skillSearch?: string;
    skillPreview?: string;
    newTab?: boolean;
    /** DEV ONLY: a new chat with this in its composer, as a starter puts it there. */
    startChat?: string;
    /** An app's Sources or History panel, or none. */
    appPanel?: 'sources' | 'history' | null;
    /**
     * Points at an app's page: in its tab, or beside the chat. `on` turns pointing on or off, and
     * `click` clicks there (in the page's points), as a person does.
     */
    point?: {
        app: string;
        where?: 'tab' | 'beside';
        on?: boolean;
        click?: { x: number; y: number; shift?: boolean };
        probe?: boolean;
    };
    workflow?: string;
    workflowNode?: string;
    workflowPane?: 'step' | 'runs' | 'chat';
    /** DEV: scrolls Signals to its end (Named values). */
    signalsEnd?: boolean;
    /** Presses the background card's Start, Stop or Restart. */
    daemonAction?: 'start' | 'stop' | 'restart';
    noBrowser?: boolean;
    startAtLogin?: boolean;
    extSearch?: string;
    /** Opens a signal's event log on Signals. */
    eventLog?: string;
    activityAgent?: string | null;
    logPause?: boolean;
    logTest?: boolean;
    extInstall?: Parameters<typeof devInstall>[0];
    /** Closes the pages that aren't in front, so a picture shows the chats and what it's of. */
    tidyTabs?: boolean;
    /** Opens Add an endpoint with a kind's address filled in, or closes it. */
    addEndpoint?: string | false;
    /** Opens Find a model… on Models, or closes it. */
    findModel?: boolean;
    modelSignIn?: { provider: string; method: 'oauth' | 'api_key' } | false;
    hover?: string | null;
    attachPaths?: string[];
    clearAttachments?: boolean;
    projectInfo?: { path: string; name?: string; emoji?: string; color?: string };
    rewindAnswer?: 'files' | 'chat' | 'cancel';
    caret?: number;
    choose?: 'permission' | 'thinking';
    settingsQuery?: string;
    sidebar?: boolean;
    pinApp?: { name: string; pinned: boolean };
    switcher?: boolean;
    archived?: boolean;
    chatScroll?: number;
    ctab?: string;
    mcpAdd?: { name: string; cmd: string[] };
    mcpRemove?: string;
    models?: string;
    tab?: 'Inbox' | 'Runs' | 'Outbox' | 'Timers' | 'Approvals' | 'Logs' | 'Usage';
    zoom?: number;
    chatMenu?: boolean;
    act?: { on: 'user' | 'assistant'; label: string };
    note?: { agent: string; file: string; text: string };
};
if (config.dev) setInterval(() => void devCommand(), config.screenshots ? 150 : 1000);

async function devCommand() {
    // Never in a release: the file could answer held calls and post as you.
    if (!config.dev) return;
    const file = config.files.devCommand;
    let raw: string;
    try {
        raw = (await fs.readFile(file, 'utf8')) as string;
    } catch {
        return;
    }
    if (
        !(await fs.unlink(file).then(
            () => true,
            () => false,
        ))
    )
        return;
    const cmd = JSON.parse(raw) as DemoCmd;
    if (cmd.pi)
        void import('./src/slash').then(({ submit }) =>
            submit(
                pi,
                cmd.pi!,
                {
                    pickModel: () => {},
                    pickThinking: () => {},
                    pickPermissions: () => {},
                    rewind: () => {},
                    findChat: () => switcherOpen.set(true),
                    setDraft: (text) => chatDraft.set(text),
                },
                'followUp',
            ),
        );
    if (cmd.asking !== undefined) asking.set(cmd.asking);
    if (cmd.terminal === 'toggle') toggleTerminal();
    if (cmd.terminal === 'new') newTerminal();
    if (cmd.terminalIn) newTerminal(cmd.terminalIn);
    if (cmd.terminalType) typeInTerminal(cmd.terminalType);
    if (cmd.terminalEval) void evalInTerminal(cmd.terminalEval);
    if (cmd.terminalPress) await pressInTerminal(cmd.terminalPress);
    if (cmd.askApp) {
        const { app, text } = cmd.askApp;
        askAboutApp(app);
        for (let tries = 0; tries < 50 && !sendIn(`app:${app}`, text); tries++)
            await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (cmd.answer !== undefined)
        for (const chat of sessions()) {
            const open = chat.items().find((i) => i.kind === 'dialog' && !i.answered);
            if (open?.kind === 'dialog') chat.answer(open, cmd.answer);
        }
    if (cmd.say)
        await daemon
            .call('Post', { thread: cmd.sayTo ?? 'main', text: cmd.say })
            .catch((e) => console.warn(`say: ${String(e)}`));
    if (cmd.draft !== undefined) chatDraft.set(cmd.draft);
    if (cmd.screen) (closePopovers(), screen.set(cmd.screen));
    if (cmd.sidebar !== undefined) sidebarOpen.set(cmd.sidebar);
    if (cmd.pinApp) setPin('apps', cmd.pinApp.name, cmd.pinApp.pinned);
    if (cmd.archived !== undefined) archivedOpen.set(cmd.archived);
    if (cmd.chatScroll !== undefined) chatScroller.ref?.scrollTo({ y: cmd.chatScroll });
    if (cmd.tab) (activityTab.set(cmd.tab), screen.set('activity'));
    if (cmd.activityAgent !== undefined) activityAgent.set(cmd.activityAgent);
    if (cmd.models !== undefined)
        void import('./src/pickers').then(({ pickModel }) =>
            pickModel(
                pi.models().map((m) => `${m.provider}/${m.id}`),
                pi.model(),
                () => {},
            ),
        );
    if (cmd.mcpAdd)
        void runCli(`Adding ${cmd.mcpAdd.name}`, [
            'pi',
            'mcp',
            'add',
            cmd.mcpAdd.name,
            '--',
            ...cmd.mcpAdd.cmd,
        ]);
    if (cmd.mcpRemove)
        void runCli(`Removing ${cmd.mcpRemove}`, ['pi', 'mcp', 'remove', cmd.mcpRemove]);
    if (cmd.ctab) (connectorsTab.set(cmd.ctab as never), screen.set('connectors'));
    if (cmd.zoom !== undefined) setZoom(cmd.zoom);
    if (cmd.choose === 'permission')
        void import('./src/screens/conversations').then((m) => m.choosePermission());
    if (cmd.choose === 'thinking')
        void import('./src/pickers').then((m) => m.pickThinking(pi.thinking(), () => {}));
    if (cmd.addProject) addProject(cmd.addProject);
    if (cmd.project !== undefined) await openIn(cmd.project);
    if (cmd.panel !== undefined)
        cmd.panel ? (panelTab.set(cmd.panel), panelOpen.set(true)) : panelOpen.set(false);
    if (cmd.rewind) rewindPicker.set(true);
    if (cmd.openChat) (await openIn(cmd.openChat.project, cmd.openChat.path), screen.set('chat'));
    if (cmd.rewindAnswer) answerRewind(cmd.rewindAnswer);
    if (cmd.noBrowser !== undefined) openBrowser.set(!cmd.noBrowser);
    if (cmd.tidyTabs)
        closeTabs(
            tabs()
                .filter((t) => t.page && t.id !== activeTab())
                .map((t) => t.id),
        );
    if (cmd.addEndpoint !== undefined)
        cmd.addEndpoint === false ? endpointForm.set(null) : openEndpoint(cmd.addEndpoint);
    if (cmd.findModel !== undefined) cmd.findModel ? openFinder() : finding.set(false);
    if (cmd.modelSignIn === false) closeSignIn();
    if (cmd.modelSignIn) {
        const p = providers().find(
            (x) => x.id === (cmd.modelSignIn as { provider: string }).provider,
        );
        const m = p?.methods.find((x) => x.type === (cmd.modelSignIn as { method: string }).method);
        if (p && m) startSignIn(p, m);
    }
    if (cmd.extInstall) devInstall(cmd.extInstall);
    if (cmd.eventLog) (logFor.set(cmd.eventLog), screen.set('signals'));
    if (cmd.logPause !== undefined) logPaused.set(cmd.logPause);
    if (cmd.logTest) testRequest.set(testRequest() + 1);
    if (cmd.extSearch !== undefined)
        (connectorsTab.set('Extensions'), screen.set('connectors'), searchFor(cmd.extSearch));
    if (cmd.startAtLogin !== undefined)
        await setStartAtLogin(cmd.startAtLogin).catch((e) => console.warn(String(e)));
    if (cmd.account) cmd.account.close ? closeAccountSheet() : devAccount(cmd.account);
    if (cmd.addModel) addModelProvider();
    if (cmd.connectForm === false) (connectForm.set(null), kindChooser.set(null));
    else if (cmd.connectForm?.choose) kindChooser.set(cmd.connectForm.choose);
    else if (cmd.connectForm?.kind) {
        const want = cmd.connectForm.kind;
        const kind = kinds().find((k) => k.name === want);
        if (kind) openAdd(kind);
        if (kind && cmd.connectForm.settings) presetSettings(cmd.connectForm.settings);
    } else if (cmd.connectForm?.edit) {
        const want = cmd.connectForm.edit;
        const c = connections().find((x) => x.name === want);
        if (c) openEdit(c);
    }
    if (cmd.workflow)
        (screen.set('workflows'), openWorkflow(cmd.workflow, undefined, cmd.workflowNode));
    if (cmd.workflowPane) showWorkflowPane(cmd.workflowPane);
    if (cmd.skillSearch !== undefined)
        (connectorsTab.set('Skills'), screen.set('connectors'), searchSkills(cmd.skillSearch));
    if (cmd.skillPreview !== undefined)
        cmd.skillPreview ? void previewSkill(cmd.skillPreview) : closeSkillPreview();
    if (cmd.newChat) newChat();
    if (cmd.newTab) newTab();
    // A starter's prompt in a new chat, as New app, New dashboard and New workflow's starters do.
    if (cmd.startChat) startChat(cmd.startChat);
    if (cmd.appPanel !== undefined) appPanel.set(cmd.appPanel);
    if (cmd.point) {
        const { app, where, on, click } = cmd.point;
        const set = where === 'beside' ? besidePointing : pointing;
        if (on !== undefined) set.set(on);
        if (click) setTimeout(() => devClickIn(app, click.x, click.y, click.shift), 300);
        if (cmd.point.probe) devProbe(app);
    }
    if (cmd.switcher !== undefined) switcherOpen.set(cmd.switcher);
    if (cmd.look !== undefined) lookFor.set(cmd.look);
    if (cmd.newAgent === true) askNewAgent();
    if (cmd.newAgent === false) newAgentSheet.set(null);
    if (cmd.signalsEnd) setTimeout(() => signalsPage.ref?.scrollTo({ y: 1e7 }), 300);
    if (cmd.daemonAction === 'start') void startNow();
    if (cmd.daemonAction === 'stop') void stopNow();
    if (cmd.daemonAction === 'restart') void restartNow();
    if (cmd.modelPicker?.close) closePopovers();
    if (cmd.modelPicker?.open)
        pickModel(
            (models()?.available ?? []).map((m) => m.id),
            models()?.daemon?.split(':')[0] ?? null,
            () => undefined,
        );
    if (cmd.modelPicker?.down)
        console.log(
            `dev: model list down ${cmd.modelPicker.down} (${devKeys.down ? 'open' : 'not open'})`,
        );
    for (let i = 0; i < (cmd.modelPicker?.down ?? 0); i++) devKeys.down?.();
    if (cmd.agentPage) openAgent(cmd.agentPage);
    if (cmd.sidebarFilter) sidebarFilter.set(cmd.sidebarFilter);
    if (cmd.manual) {
        screen.set('manual');
        if (cmd.manual.search !== undefined) await searchManual(cmd.manual.search);
        if (cmd.manual.read) await readPart(cmd.manual.read);
    }
    if (cmd.agentSave) await saveAgent(cmd.agentSave);
    if (cmd.updateTest) await installUpdateForTest(config.files.devUpdateLog);
    if (cmd.onboarding !== undefined)
        cmd.onboarding === false
            ? onboardingOpen.set(false)
            : (onboardingStep.set(cmd.onboarding), onboardingOpen.set(true));
    if (cmd.pasteLong)
        attach([
            fromText(
                Array.from(
                    { length: cmd.pasteLong },
                    (_, i) =>
                        `Line ${i + 1}: a long pasted test line about watering the sedge bed.`,
                ).join('\n') + '\n',
            ),
        ]);
    if (cmd.hover !== undefined) devHover.set(cmd.hover);
    if (cmd.clearAttachments) chatAttachments.set([]);
    if (cmd.attachPaths) await attachFrom({ uris: cmd.attachPaths.map((p) => `file://${p}`) });
    if (cmd.projectInfo) {
        const { path, ...info } = cmd.projectInfo;
        setProjectInfo(path, info);
    }
    if (cmd.rewindAt !== undefined) {
        const last = userMessages()[cmd.rewindAt];
        if (last) void rewindTo(last, (t) => chatDraft.set(t));
    }
    if (cmd.settings) (settingsSection.set(cmd.settings), screen.set('settings'));
    if (cmd.settingsQuery !== undefined)
        (settingsQuery.set(cmd.settingsQuery), screen.set('settings'));
    if (cmd.chatMenu && currentChat())
        void Menu.popup(chatMenu(currentChat()!), { x: 140, y: 420 });
    if (cmd.thread) selected.set(cmd.thread);
    if (cmd.thread && cmd.post) void post(cmd.thread, cmd.post);
    if (cmd.scheme) (scheme.set(cmd.scheme), applyAppearance());
    if (cmd.icon) iconStyle.set(cmd.icon);
    if (cmd.mode) setPref('enterWhileBusy', cmd.mode === 'steer' ? 'steer' : 'queue');
    if (cmd.reveal !== undefined) revealActions.set(cmd.reveal);
    if (cmd.abort) pi.abort();
    if (cmd.send) void sendComposer(chatDraft(), cmd.send === 'other');
    if (cmd.act) {
        const item = pi
            .items()
            .filter((i) => i.kind === cmd.act!.on)
            .at(-1);
        const action =
            item &&
            (actionsFor(item).find((a) => 'label' in a && a.label === cmd.act!.label) as
                | { onSelect?: () => void }
                | undefined);
        action?.onSelect?.();
    }
    if (cmd.note) {
        const { store } = await memoryStore();
        await store.write(cmd.note.agent, cmd.note.file, cmd.note.text);
    }
    if (cmd.window === 'close') Window.get('main')?.close();
    // Dev commands never take the keyboard from the app you're typing in.
    if (cmd.window === 'open') showWindow(undefined, false);
    if (cmd.pick) {
        const held = approvals()[0];
        if (held) await decide(held.id, cmd.pick === 'approve');
    }
    if (cmd.decide) await decide(cmd.decide.id, cmd.decide.approve);
}

// Ghostty draws the terminal in a view of its own, over the app's: whatever the app shows over
// everything hides it while it's open.
effect(() =>
    terminalCovered.set(
        switcherOpen() ||
            archivedOpen() ||
            !!flow() ||
            !!accountSheet() ||
            !!kindChooser() ||
            !!connectForm() ||
            onboardingOpen() ||
            !!endpointForm() ||
            !!newAgentSheet() ||
            !!lookFor() ||
            choosing(),
    ),
);

function Workspace() {
    return (
        <View style={{ flex: 1, flexDirection: 'row' }}>
            <If when={sidebarOpen()}>
                <Sidebar onNewChat={newChat} onSettings={openSettings} />
            </If>
            <View style={{ flex: 1, minWidth: 0, backgroundColor: C().bg }}>
                <If when={hasTabStrip()}>
                    <TabStrip newTab={newTab} />
                </If>
                <View style={{ flex: 1, flexDirection: 'row', overflow: 'hidden' }}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                        {() => {
                            // Each chat has a screen of its own: nothing of one shows in the next.
                            if (screen() === 'chat') front();
                            switch (screen()) {
                                case 'conversations':
                                    return <Conversations />;
                                case 'chat':
                                    return <Chat />;
                                case 'channels':
                                    return <Channels />;
                                case 'signals':
                                    return <Signals />;
                                case 'workflows':
                                    return <Workflows />;
                                case 'memory':
                                    return <Memory />;
                                case 'settings':
                                    return <Settings />;
                                case 'activity':
                                    return <Activity />;
                                case 'connectors':
                                    return <Connectors />;
                                case 'configuration':
                                    // An old tab of Configuration: it's a section of Settings now.
                                    return (settingsSection.set('Advanced'), (<Settings />));
                                case 'models':
                                    return <Models />;
                                case 'agent':
                                    return <AgentPage />;
                                case 'manual':
                                    return <Manual />;
                                case 'overview':
                                    return <Overview />;
                                case 'browser':
                                    return <BrowserScreen />;
                                case 'apps':
                                    return <AppsPage />;
                                case 'agents':
                                    return <AgentsPage />;
                            }
                            return null;
                        }}
                    </View>
                    <AppTabs />
                </View>
                <TerminalPanel />
            </View>
            <If when={switcherOpen()}>
                <Switcher />
            </If>
            <If when={archivedOpen()}>
                <ArchivedSheet />
            </If>
            <If when={flow()}>
                <SignInSheet />
            </If>
            <If when={accountSheet()}>
                <AccountSheet />
            </If>
            <If when={kindChooser()}>
                <KindChooser />
            </If>
            <If when={connectForm()}>
                <ConnectForm />
            </If>
        </View>
    );
}

function App() {
    // Keep hidden controls out of keyboard navigation and the accessibility tree.
    // Chat processes and drafts live independently of the mounted workspace.
    return (
        <View style={{ flex: 1 }}>
            <If when={onboardingOpen()} else={<Workspace />}>
                <Onboarding startChat={startChat} />
            </If>
            <If when={toast()}>
                <Toast />
            </If>
            <If when={endpointForm()}>
                <EndpointSheet />
            </If>
            {/* Over a channel's or signal's form, when Handled by makes a new agent. */}
            <NewAgentSheet />
            <LookSheet />
            {/* Over everything, onboarding included: its model choice opens here. */}
            <ModelPicker />
        </View>
    );
}

// Zoom scales text and controls. Keep the window inside a smaller display's work area,
// including the system title bar and the taskbar.
const minimumSize = () => {
    const screen = Window.get('main')?.state()?.display ?? displays().find((d) => d.primary);
    const bounds = screen?.visibleBounds.size;
    const maxWidth = bounds?.width || Infinity;
    const maxHeight = bounds?.height
        ? Math.max(1, bounds.height - (config.hiddenTitleBar ? 0 : 64))
        : Infinity;
    return { width: Math.min(z(720), maxWidth), height: Math.min(z(480), maxHeight) };
};

mount(() => (
    <Window
        id="main"
        // A dev build says so in the title bar where the system draws it (macOS: by the logo).
        title={
            config.dev && !config.hiddenTitleBar && !config.screenshots
                ? 'Sedge (development build)'
                : 'Sedge'
        }
        // The docs' screenshots are all one size (scripts/screenshots.ts).
        defaultSize={
            config.screenshots ? { width: 1280, height: 800 } : { width: z(1280), height: z(820) }
        }
        minSize={minimumSize()}
        // macOS: no separate title bar (the content runs to the top, the traffic lights sit in the
        // sidebar's top bar) and the system's sidebar material behind it. Elsewhere the system's
        // title bar and no backdrop: a backdrop makes NSH compose the window with DirectComposition
        // on Windows, and where that fails (Windows Server, a remote session without a GPU) the
        // window is created but never shows.
        titleBar={
            config.hiddenTitleBar
                ? { style: 'hidden', height: BAR, controlsOffset: { x: 18, y: 18 } }
                : undefined
        }
        backdrop={config.hiddenTitleBar ? 'sidebar' : undefined}
        restoreBounds={!config.screenshots}
        open={windowOpen()}
        onFocusChange={({ focused }) => windowFocusChanged(focused)}
        onOpenChange={({ open }) => {
            console.log(`window: ${open ? 'opened' : 'closed'}`);
            windowOpen.set(open);
            // Closed: the app stays in the menu bar, out of the Dock and Cmd+Tab.
            if (!open) void Dock.setVisible(false);
        }}
    >
        {App}
    </Window>
));
