// What makes the Browser pane a browser beyond the picture: its tabs (from the stream), the shortcuts
// a browser has, and the page scripts behind find, copy and zoom. Apart from the view, so they can be
// tested.

/** A tab of sedge's browser, as the stream's `tabs` message has it. */
export interface BrowserTab {
    tabId: string;
    title: string;
    url: string;
    active: boolean;
}

/** The tabs a `tabs` message lists (an unexpected one gives none). */
export function readTabs(message: unknown): BrowserTab[] {
    const tabs = (message as { tabs?: unknown })?.tabs;
    if (!Array.isArray(tabs)) return [];
    return tabs
        .filter(
            (
                t,
            ): t is {
                tabId: string;
                title?: string;
                url?: string;
                active?: boolean;
                type?: string;
            } => !!t && typeof (t as { tabId?: unknown }).tabId === 'string',
        )
        .filter((t) => !t.type || t.type === 'page')
        .map((t) => ({
            tabId: t.tabId,
            title: !t.url || t.url === 'about:blank' ? 'New tab' : t.title || t.url,
            url: t.url ?? '',
            active: !!t.active,
        }));
}

export type BrowserAction =
    | 'address'
    | 'reload'
    | 'newTab'
    | 'closeTab'
    | 'back'
    | 'forward'
    | 'find'
    | 'zoomIn'
    | 'zoomOut'
    | 'zoomReset'
    | 'copy'
    | 'cut'
    | 'paste'
    | 'selectAll';

/** A browser's shortcut for a key pressed with ⌘ (Ctrl elsewhere), or null for one the page gets. */
export function shortcutFor(key: string, shift = false): BrowserAction | null {
    switch (key.toLowerCase()) {
        case 'l':
            return 'address';
        case 'r':
            return 'reload';
        case 't':
            return 'newTab';
        case 'w':
            return shift ? null : 'closeTab';
        case '[':
        case 'arrowleft':
            return 'back';
        case ']':
        case 'arrowright':
            return 'forward';
        case 'f':
            return 'find';
        case '=':
        case '+':
            return 'zoomIn';
        case '-':
            return 'zoomOut';
        case '0':
            return 'zoomReset';
        case 'c':
            return 'copy';
        case 'x':
            return 'cut';
        case 'v':
            return 'paste';
        case 'a':
            return 'selectAll';
        default:
            return null;
    }
}

/** The steps a browser zooms by. */
export const ZOOMS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3] as const;
/** The next zoom in or out from `now`, held to the steps' ends. */
export function nextZoom(now: number, by: 1 | -1) {
    const at = ZOOMS.findIndex((z) => z >= now - 0.001);
    const i = at === -1 ? ZOOMS.length - 1 : at;
    return ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + by))]!;
}

/** Zooms the page's content, as a browser's zoom does (kept by the pane, set again after navigating). */
export const zoomScript = (zoom: number) =>
    `document.documentElement.style.zoom = ${JSON.stringify(zoom === 1 ? '' : String(zoom))}`;

/** What's selected: in the focused field, or on the page. */
export const selectionScript = `(() => {
    const a = document.activeElement;
    if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && typeof a.selectionStart === 'number')
        return a.value.slice(a.selectionStart, a.selectionEnd);
    return String(window.getSelection() || '');
})()`;

/** Finds `text` on the page from where it is, forward or back, selecting and showing it; whether it did. */
export const findScript = (text: string, backwards = false) =>
    `window.find(${JSON.stringify(text)}, false, ${backwards}, true, false, false, false)`;

/** Selects everything: the focused field's text, or the page. */
export const selectAllScript = `(() => {
    const a = document.activeElement;
    if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) return a.select(), true;
    return document.execCommand('selectAll'), true;
})()`;

/** The value `agent-browser eval --json` printed (null when it failed or there was none). */
export function evalValue(output: string): unknown {
    try {
        const parsed = JSON.parse(output) as { success?: boolean; data?: { result?: unknown } };
        return parsed && typeof parsed === 'object' && 'data' in parsed
            ? (parsed.data?.result ?? null)
            : parsed;
    } catch {
        return null;
    }
}
