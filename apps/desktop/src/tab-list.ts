// The open tabs as plain data: what opens where, what's in front after one closes, and what's kept for
// next time. No NSH imports, so the tests can run it.

/** A chat (its saved file, none while nothing was said; and its project's folder), or one of the pages. */
export type Tab = {
    id: string;
    page?: string;
    file?: string | null;
    folder?: string | null;
    /** A chat's title when it was last open: shown until its file is read again. */
    title?: string;
    pinned?: boolean;
};
export type Open = { tabs: Tab[]; active: string | null };

export const isChat = (tab: Tab) => tab.page === undefined;

/** Next to the tab you're in, where what you open from it is looked for; pinned ones stay in front. */
export const insert = ({ tabs, active }: Open, tab: Tab): Open => {
    const at = tabs.findIndex((t) => t.id === active);
    const firstLoose = tabs.filter((t) => t.pinned).length;
    const to = Math.max(at < 0 ? tabs.length : at + 1, firstLoose);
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

/** Moves a tab to a place in the row. Pinned tabs stay together in front, and so do the others after. */
export const move = (tabs: Tab[], id: string, to: number): Tab[] => {
    const tab = tabs.find((t) => t.id === id);
    if (!tab) return tabs;
    const rest = tabs.filter((t) => t !== tab);
    const pinned = rest.filter((t) => t.pinned).length;
    const at = tab.pinned ? Math.min(to, pinned) : Math.max(to, pinned);
    return [...rest.slice(0, at), tab, ...rest.slice(at)];
};

/** Pins it (after the other pinned ones) or lets it go (first of the rest). */
export const pin = (tabs: Tab[], id: string, on: boolean): Tab[] => {
    const tab = tabs.find((t) => t.id === id);
    if (!tab) return tabs;
    const rest = tabs.filter((t) => t !== tab);
    const pinned = rest.filter((t) => t.pinned).length;
    return [...rest.slice(0, pinned), { ...tab, pinned: on }, ...rest.slice(pinned)];
};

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
        const what = t?.page ?? t?.file;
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

/** Where you go when tabs close: the most recent tab you were on that's still open, if any. */
export const previousTab = (
    recent: ReadonlyArray<string>,
    closing: ReadonlyArray<string>,
    open: ReadonlyArray<{ id: string }>,
) => recent.find((id) => !closing.includes(id) && open.some((t) => t.id === id));
