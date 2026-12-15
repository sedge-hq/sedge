// The open tabs as plain data: what opens where, what's in front after one closes, and what's kept for
// next time. No NSH imports, so the tests can run it.

/** A chat (its saved file, none while nothing was said; and its project's folder), or one of the pages. */
export type Tab = {
    id: string;
    page?: string;
    /** The daemon conversation on this tab. An old tab opens the main thread. */
    thread?: string;
    file?: string | null;
    folder?: string | null;
    /** A chat's title when it was last open: shown until its file is read again. */
    title?: string;
};
export type Open = { tabs: Tab[]; active: string | null };

export const isChat = (tab: Tab) => tab.page === undefined;

export const samePage = (tab: Tab, page: string, thread?: string) =>
    tab.page === page &&
    (page !== 'conversations' || (tab.thread ?? 'main') === (thread ?? 'main'));

/** A contiguous set of tabs for the available width. Keep the current one in view. */
export function visibleTabs(tabs: readonly Tab[], active: string | null, slots: number) {
    const count = Math.max(1, Math.floor(slots));
    const index = tabs.findIndex((t) => t.id === active);
    const start = Math.max(0, Math.min(index - Math.floor(count / 2), tabs.length - count));
    return tabs.slice(start, start + count);
}

/** Next to the tab you're in, where what you open from it is looked for. */
export const insert = ({ tabs, active }: Open, tab: Tab): Open => {
    const at = tabs.findIndex((t) => t.id === active);
    const to = at < 0 ? tabs.length : at + 1;
    return { tabs: [...tabs.slice(0, to), tab, ...tabs.slice(to)], active: tab.id };
};

/** Without these tabs. In front is then what was beside the closed one: the next, else the one before. */
export const without = ({ tabs, active }: Open, ids: ReadonlyArray<string>): Open => {
    const left = tabs.filter((t) => !ids.includes(t.id));
    if (!active || !ids.includes(active)) return { tabs: left, active };
    const at = tabs.findIndex((t) => t.id === active);
    const next =
        tabs.slice(at + 1).find((t) => !ids.includes(t.id)) ??
        tabs.slice(0, at).findLast((t) => !ids.includes(t.id));
    return { tabs: left, active: next?.id ?? null };
};

/**
 * The tabs in the sidebar's order: those whose item has a row in Pinned first, then the Open
 * section's. ⌃Tab and ⌘1 to ⌘9 go by it.
 */
export const sidebarOrder = (tabs: ReadonlyArray<Tab>, inPinned: (tab: Tab) => boolean): Tab[] => [
    ...tabs.filter(inPinned),
    ...tabs.filter((t) => !inPinned(t)),
];

/** The tab `by` places along, around the ends. */
export const beside = ({ tabs, active }: Open, by: number): string | null => {
    if (tabs.length === 0) return null;
    const at = tabs.findIndex((t) => t.id === active);
    return tabs[(at + by + tabs.length) % tabs.length]!.id;
};

/** What's kept for the next start: chats something was said in, and pages. */
export const toKeep = ({ tabs, active }: Open): Open => {
    const kept = tabs.filter((t) => t.page || t.file);
    return { tabs: kept, active: kept.some((t) => t.id === active) ? active : null };
};

/** What was kept, as far as it still makes sense: known pages once each, chats whose file is there. */
export const restore = (
    kept: unknown,
    pages: ReadonlyArray<string> | ((page: string) => boolean),
    exists: (file: string) => boolean,
): Open => {
    const { tabs = [], active = null } = (kept ?? {}) as Partial<Open>;
    const seen = new Set<string>();
    const good = (Array.isArray(tabs) ? tabs : []).filter((t) => {
        if (
            t?.page === 'conversations' &&
            t.thread !== undefined &&
            (typeof t.thread !== 'string' || !t.thread)
        )
            return false;
        const what =
            t?.page === 'conversations'
                ? 'conversations:' + (t.thread ?? 'main')
                : (t?.page ?? t?.file);
        if (!t?.id || !what || seen.has(what)) return false;
        seen.add(what);
        return t.page
            ? typeof pages === 'function'
                ? pages(t.page)
                : pages.includes(t.page)
            : exists(t.file!);
    });
    return {
        tabs: good,
        // Nothing kept was in front: it was an empty chat.
        active: good.some((t) => t.id === active) ? active : ((active && good.at(-1)?.id) ?? null),
    };
};

/** A page can open from a notification before restore finishes. A window reload can also
 * leave the same tabs in memory. Preserve the incoming selection without repeating rows. */
export const mergeStartupTabs = (kept: Open, current: Open): Open => {
    const tabs = [...kept.tabs];
    let active = current.active;
    for (const tab of current.tabs) {
        const prior = tabs.find(
            (t) =>
                t.id === tab.id ||
                (tab.page ? samePage(t, tab.page, tab.thread) : !!tab.file && t.file === tab.file),
        );
        if (!prior) tabs.push(tab);
        else if (tab.id === current.active) active = prior.id;
    }
    return { tabs, active };
};

/** Where you go when tabs close: the most recent tab you were on that's still open, if any. */
export const previousTab = (
    recent: ReadonlyArray<string>,
    closing: ReadonlyArray<string>,
    open: ReadonlyArray<{ id: string }>,
) => recent.find((id) => !closing.includes(id) && open.some((t) => t.id === id));
