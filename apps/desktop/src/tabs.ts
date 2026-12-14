// The open tabs, which the sidebar lists (Pinned and Open). Everything opens in one: a chat, or a page
// (Models, Activity…).
// `screen` still says what's shown, and setting it goes to that page's tab, so whatever opens a page
// needn't know about tabs. Closing a chat's tab closes nothing but the tab: the chat stays in the
// sidebar with its unsent text, and one that's working finishes first.
import type { Made } from './made';
import { readJson, writeJson } from './json-file';
import { chats as chatList } from './chats';
import { effect, signal, untracked } from 'nsh';
import { Paths } from 'sedge-native';
import { dropDraft, hasDraft } from './drafts';
import type { PiSession } from './pi';
import { isDynamicPage } from './apps';
import { config } from './config';
import {
    anyChanged,
    bringToFront,
    chatWith,
    draftKey,
    endChat,
    front,
    makeChat,
    sessions,
} from './sessions';
import { hasTabStrip, newChats, screen, selectedThread, type Screen } from './shell';
import * as list from './tab-list';
import type { Open, Tab } from './tab-list';

export type { Tab } from './tab-list';

const state = signal<Open>({ tabs: [], active: null });
export const tabs = () => state().tabs;
export const activeTab = () => state().active;

/** The tabs you were on, most recent first: closing the one in front goes back to the one before. */
let recent: string[] = [];
effect(() => {
    hasTabStrip.set(tabs().length > 1);
    const id = state().active;
    if (id) recent = [id, ...recent.filter((r) => r !== id)].slice(0, 50);
});
/** Chats that answered while another tab was in front. */
const unread = signal<Record<string, boolean>>({});

let ids = 0;
const newId = () => `${Date.now().toString(36)}${(++ids).toString(36)}`;

/** Each open chat's session: made when its tab first comes to the front. */
// A tab can render before activate() gives it a session. Wake title and status
// readers then, so they subscribe to the new chat's messages and activity.
const chats = signal<ReadonlyMap<string, PiSession>>(new Map());
const forget = (id: string) => {
    const next = new Map(untracked(chats));
    if (next.delete(id)) chats.set(next);
};
export const sessionOf = (tab: Tab) => chats().get(tab.id);
export const fileOf = (tab: Tab) => sessionOf(tab)?.sessionFile() ?? tab.file ?? null;

/** Answering, or running a command you gave it with `!`. */
const works = (chat: PiSession) =>
    chat.busy() || chat.items().some((i) => i.kind === 'tool' && i.state === 'running');
/** The draft of an empty tab's chat. */
const blankDraft = (tab: Tab) => {
    const chat = sessionOf(tab);
    return chat ? draftKey(chat) : 'new';
};
const said = (chat: PiSession) => chat.items().some((i) => i.kind === 'user');
/** Apps to show beside a chat once it has opened, by the chat's file (an Ask sedge chat from history). */
export const besideFor = signal<Record<string, Made>>({});

/** A chat tab with nothing said in it: the next new or opened chat takes its place. */
const isBlank = (tab: Tab) => {
    if (!list.isChat(tab)) return false;
    const chat = sessionOf(tab);
    if (!chat) return !tab.file;
    return !said(chat) && !chat.busy() && !chat.opening();
};

/** Chats can't start before sedge does (App.tsx): until then they wait. */
const mayStart = signal(false);
const started = new Set<PiSession>();

function wake(chat: PiSession, file: string | null) {
    if (!mayStart()) return;
    if (chat.state() === 'new' && !started.has(chat)) {
        started.add(chat);
        chat.start(file ?? undefined);
    } else if (chat.state() === 'asleep') chat.start(chat.sessionFile() ?? file ?? undefined);
}

/** How many chats in the background keep their process: a few, to go between them at once. */
const AWAKE = 4;
const usedAt = new Map<PiSession, number>();
function rest() {
    const idle = [...chats().values()].filter(
        (chat) =>
            chat !== front() &&
            chat.state() === 'ready' &&
            !works(chat) &&
            !chat.items().some((i) => i.kind === 'dialog' && !i.answered),
    );
    for (const chat of sessions())
        if (chat !== front() && !owned(chat) && chat.state() === 'new') endChat(chat);
    for (const chat of idle
        .toSorted((a, b) => (usedAt.get(b) ?? 0) - (usedAt.get(a) ?? 0))
        .slice(AWAKE))
        chat.sleep();
}

function watchChat(tab: string, chat: PiSession) {
    let was = false;
    effect(() => {
        const busy = works(chat);
        untracked(() => {
            if (was && !busy && chats().get(tab) === chat && activeTab() !== tab)
                unread.set({ ...unread(), [tab]: true });
        });
        was = busy;
    });
}

const owned = (chat: PiSession) => [...chats().values()].includes(chat);
const give = (tab: Tab, chat: PiSession) => {
    chats.set(new Map(untracked(chats)).set(tab.id, chat));
    watchChat(tab.id, chat);
};

export function activate(id: string) {
    const tab = tabs().find((t) => t.id === id);
    if (!tab) return;
    if (list.isChat(tab)) {
        let chat = sessionOf(tab);
        if (!chat && !owned(front()) && !said(front()) && !front().busy()) {
            // Running already, and nobody's: it takes this tab's chat.
            chat = front();
            give(tab, chat);
            if (tab.file || chat.folder() !== (tab.folder ?? null))
                void openInto(chat, tab.folder ?? null, tab.file ?? undefined);
            else wake(chat, null);
        } else if (!chat) {
            chat = makeChat();
            chat.folder.set(tab.folder ?? null);
            if (tab.file) chat.opening.set(true);
            give(tab, chat);
            void openInto(chat, tab.folder ?? null, tab.file ?? undefined);
        } else wake(chat, tab.file ?? null);
        usedAt.set(chat, Date.now());
        bringToFront(chat);
    }
    state.set({ ...state(), active: id });
    if (unread()[id]) unread.set({ ...unread(), [id]: false });
    if (tab.page === 'conversations') selectedThread.set(tab.thread ?? 'main');
    screen.set((tab.page as Screen | undefined) ?? 'chat');
    rest();
}

/** Runs a chat in a folder, on a saved file or empty. Set by projects.ts, which knows the folders. */
let openInto: (chat: PiSession, folder: string | null, file?: string) => Promise<void> = () =>
    Promise.resolve();
export const setOpener = (opener: typeof openInto) => (openInto = opener);

/**
 * Goes to a chat's tab, opening one if it has none. Done once the chat is on its way. A new chat
 * (no `file`) takes an empty tab's place, unless `fresh` asks for a tab of its own.
 */
export async function openChatTab(folder: string | null, file?: string, fresh = false) {
    // An Ask sedge conversation opens as a chat too, with its app beside it; only while its place's
    // panel is still working in it does it open there instead.
    const place = file ? chatList().find((c) => c.path === file)?.place : null;
    if (file && place) {
        const { releaseAsk } = await import('./screens/workflow-chat');
        if (!(await releaseAsk(file))) return (await import('./open-ask')).openAsk(place, file);
        if (place.kind === 'app')
            besideFor.set({ ...besideFor(), [file]: { kind: 'app', name: place.name } });
    }
    if (file) {
        const there = tabs().find((t) => list.isChat(t) && fileOf(t) === file);
        if (there) return activate(there.id);
        // Closed while it was working, and still at it: the same chat again, not a second one.
        const working = chatWith(file);
        if (working) {
            const tab: Tab = { id: newId(), file, folder: working.folder() };
            give(tab, working);
            state.set(list.insert(state(), tab));
            return activate(tab.id);
        }
    }
    const here = tabs().find((t) => t.id === activeTab());
    const blank = fresh ? undefined : here && isBlank(here) ? here : tabs().find(isBlank);
    // What's typed and not sent stays in its own tab when you open another chat.
    if (blank && !(file && hasDraft(blankDraft(blank)))) {
        const chat = sessionOf(blank);
        if (chat) {
            const same = chat.folder() === folder && chat.state() !== 'exited';
            activate(blank.id);
            if (!file) newChats.set(newChats() + 1);
            if (file || !same) await openInto(chat, folder, file);
            return;
        }
        state.set({
            ...state(),
            tabs: tabs().map((t) => (t === blank ? { ...t, folder, file: file ?? null } : t)),
        });
        return activate(blank.id);
    }
    const tab: Tab = { id: newId(), folder, file: file ?? null };
    state.set(list.insert(state(), tab));
    activate(tab.id);
    if (!file) newChats.set(newChats() + 1);
}

/** Keep the setup page visible while making a fresh chat. Only on a user
 * action when the last chat is busy, so setup can't interrupt a response. */
export function freshSetupChat() {
    const tab: Tab = { id: newId(), folder: null, file: null };
    const chat = makeChat();
    give(tab, chat);
    state.set({ ...state(), tabs: list.insert(state(), tab).tabs });
    usedAt.set(chat, Date.now());
    bringToFront(chat);
    wake(chat, null);
    rest();
}

/** Closed tabs, the last one first, for opening them again. */
const closed = signal<Tab[]>([]);
export const canReopen = () => closed().length > 0;

export function closeTabs(which: string[], end = false) {
    const going = tabs().filter((t) => which.includes(t.id));
    if (going.length === 0) return;
    const wasActive = going.some((t) => t.id === activeTab());
    state.set(list.without(state(), which));
    for (const tab of going) {
        const chat = sessionOf(tab);
        const file = fileOf(tab);
        if (!end && (tab.page || tab.file || (file && chat && said(chat))))
            closed.set(
                [{ ...tab, file, folder: chat?.folder() ?? tab.folder }, ...closed()].slice(0, 20),
            );
        forget(tab.id);
        if (!chat) continue;
        // An empty one's own draft goes with it; the first one's stays, as the sidebar's Draft.
        if (!said(chat) && draftKey(chat) !== 'new') dropDraft(draftKey(chat));
        // An empty one that's the last stays for the next new chat: something is always in front.
        if (chat === front() && !tabs().some(list.isChat) && !said(chat) && !works(chat)) continue;
        if (end || !works(chat)) endChat(chat);
        else finishFirst(chat);
    }
    if (!owned(front()) && (said(front()) || !sessions().includes(front()))) {
        const next = tabs().findLast((t) => list.isChat(t) && sessionOf(t));
        bringToFront(next ? sessionOf(next)! : makeChat());
        wake(front(), null);
    }
    if (!wasActive) return;
    // Back to the tab you were on before, as a browser does; else the one beside it.
    const back = list.previousTab(recent, which, tabs());
    if (back) activate(back);
    else if (state().active) activate(state().active!);
    else void openChatTab(null);
}
export const closeTab = (id: string) => closeTabs([id]);

/** A chat closed while it works goes on until it's done, unless its tab is opened again. */
function finishFirst(chat: PiSession) {
    const check = setInterval(() => {
        if (owned(chat)) return clearInterval(check);
        if (works(chat)) return;
        clearInterval(check);
        endChat(chat);
    }, 1000);
}

/** Chats that are going away (deleted, archived): their tabs too, at once. */
export const closeChats = (files: string[]) => {
    closeTabs(
        tabs()
            .filter((t) => list.isChat(t) && files.includes(fileOf(t) ?? ''))
            .map((t) => t.id),
        true,
    );
    for (const file of files) {
        const chat = chatWith(file);
        if (chat) endChat(chat);
    }
};

/** A chat's file moved to another folder: its session goes with it, in the tab it's in. */
export async function chatMoved(from: string, folder: string | null, to: string) {
    const chat = chatWith(from);
    if (chat) return openInto(chat, folder, to);
    state.set({
        ...state(),
        tabs: tabs().map((t) => (t.file === from ? { ...t, file: to, folder } : t)),
    });
}

export function reopenTab() {
    const [tab, ...rest] = closed();
    if (!tab) return;
    closed.set(rest);
    if (tab.page === 'conversations') selectedThread.set(tab.thread ?? 'main');
    if (tab.page) return screen.set(tab.page as Screen);
    void openChatTab(tab.folder ?? null, tab.file ?? undefined);
}

/** How a chat's tab is doing: waiting for your answer, working, or with an answer you haven't seen. */
export function tabStatus(tab: Tab): 'asks' | 'working' | 'new' | null {
    const chat = sessionOf(tab);
    if (!chat) return null;
    if (chat.items().some((i) => i.kind === 'dialog' && !i.answered)) return 'asks';
    if (works(chat)) return 'working';
    return unread()[tab.id] ? 'new' : null;
}

/** Every chat reads your logins and models again: the one in front now, the others when you go to them. */
export async function chatsSignedIn() {
    for (const chat of sessions()) if (chat !== front()) chat.sleep();
    await front().signedIn();
}

const PAGES: Screen[] = [
    'conversations',
    'channels',
    'signals',
    'workflows',
    'memory',
    'settings',
    'connectors',
    'configuration',
    'activity',
    'models',
    'agent',
    'manual',
    'overview',
    'browser',
    'apps',
    'agents',
];

/** What was open last time, then the chat in front starts. After sedge is there, or couldn't be. */
export async function startTabs() {
    const saved = await readJson(config.files.tabs);
    const kept = list.restore(
        saved,
        // Apps and dashboards too: one that's gone since shows that it is.
        (page) => PAGES.includes(page as Screen) || isDynamicPage(page),
        (file) => Paths.readBytes(file, 1) !== null,
    );
    // Opened by something before this (a notification that started the app): that stays in front.
    const now = state();
    const incoming = now.tabs.find((t) => t.id === now.active && t.page);
    const alreadyOpen =
        incoming?.page && kept.tabs.find((k) => list.samePage(k, incoming.page!, incoming.thread));
    state.set({
        tabs: [
            ...kept.tabs,
            ...now.tabs.filter(
                (t) => !t.page || !kept.tabs.some((k) => list.samePage(k, t.page!, t.thread)),
            ),
        ],
        active: alreadyOpen ? alreadyOpen.id : now.active,
    });
    mayStart.set(true);
    const asked = tabs().find((t) => t.id === activeTab() && t.page);
    if (asked) return (activate(asked.id), wakeFront());
    const blank = tabs().find(isBlank);
    if (kept.active) {
        // The empty chat the window opened on goes, unless you have something typed in it.
        // Its chat is the one in front still, for a page that shows its model.
        if (blank && !hasDraft('new')) {
            state.set(list.without(state(), [blank.id]));
            forget(blank.id);
        }
        activate(kept.active);
        wakeFront();
        return;
    }
    if (blank) activate(blank.id);
    else void openChatTab(null);
}
/** The chat in front starts even while a page is: the pages show its model. */
function wakeFront() {
    const tab = tabs().find((t) => sessionOf(t) === front());
    wake(front(), tab?.file ?? null);
}

// The window opens on an empty chat, before anything is read.
const first: Tab = { id: newId(), file: null, folder: null };
give(first, front());
state.set({ tabs: [first], active: first.id });

// Whoever shows a page or the chat (the sidebar, a notification, a command) sets `screen`.
effect(() => {
    const to = screen();
    const thread = to === 'conversations' ? selectedThread() : undefined;
    untracked(() => {
        const at = tabs().find((t) => t.id === activeTab());
        if (to === 'chat') {
            if (at && list.isChat(at)) return;
            const last =
                tabs().find((t) => sessionOf(t) === front()) ?? tabs().findLast(list.isChat);
            if (last) activate(last.id);
            else void openChatTab(null);
            return;
        }
        if (at && list.samePage(at, to, thread)) return;
        const there = tabs().find((t) => list.samePage(t, to, thread));
        if (there) return activate(there.id);
        const tab: Tab = { id: newId(), page: to, ...(thread ? { thread } : {}) };
        state.set(list.insert(state(), tab));
    });
});

// Kept as it changes, so a crash loses nothing. Files and folders change when a chat moves or branches.
let saving: ReturnType<typeof setTimeout> | undefined;
effect(() => {
    if (!mayStart()) return;
    anyChanged();
    const open = state();
    const now = {
        ...open,
        tabs: open.tabs.map((tab) => {
            const chat = sessionOf(tab);
            return chat && said(chat)
                ? { ...tab, file: chat.sessionFile(), folder: chat.folder() }
                : tab;
        }),
    };
    clearTimeout(saving);
    saving = setTimeout(
        () => void writeJson(config.files.tabs, list.toKeep(now)).catch(() => undefined),
        500,
    );
});
