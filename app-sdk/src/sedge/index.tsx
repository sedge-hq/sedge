// sedge's side of an app: its records and sources as React state, and its calls.
import * as React from 'react';

type Source = { value: unknown; at?: number; error?: string };
export type SedgeRecord = {
    id: string;
    createdAt: number;
    updatedAt: number;
    [field: string]: unknown;
};
type State = { records: SedgeRecord[]; sources: Record<string, Source> };
type Bridge = {
    state: State;
    ready: Promise<State>;
    view: 'page' | 'tile';
    theme: 'light' | 'dark';
    size: { width: number; height: number };
    app: { name: string; title: string } | null;
    on: (event: string, listener: (value: never) => void) => () => void;
    put: (data: object, options?: { id?: string; merge?: boolean }) => Promise<SedgeRecord>;
    remove: (id: string) => Promise<void>;
    refresh: (id: string) => Promise<void>;
    emit: (text: string, details?: unknown) => Promise<void>;
    ask: (text: string) => Promise<string>;
    run: (workflow: string, text?: string) => Promise<unknown>;
    tool: (tool: string, args?: object) => Promise<unknown>;
    confirm: (text: string) => Promise<boolean>;
    open: () => void;
};
const bridge = () => (window as unknown as { sedge: Bridge }).sedge;

const subscribe = (event: string) => (notify: () => void) => bridge().on(event, notify);
const useBridge = <A,>(event: string, read: () => A) =>
    React.useSyncExternalStore(subscribe(event), read, read);

/** The app's records and sources, kept current; `ready` is false until the first arrive. */
export function useSedge() {
    const state = useBridge('change', () => bridge().state);
    const [ready, setReady] = React.useState(false);
    React.useEffect(() => void bridge().ready.then(() => setReady(true)), []);
    const b = bridge();
    return {
        ready,
        records: state.records,
        sources: state.sources,
        put: b.put,
        remove: b.remove,
        refresh: b.refresh,
        emit: b.emit,
        ask: b.ask,
        run: b.run,
        tool: b.tool,
        confirm: b.confirm,
        open: b.open,
    };
}

/** The app's records, optionally only those matching `where`. */
export function useRecords<T extends object = Record<string, unknown>>(
    where?: (record: SedgeRecord & T) => boolean,
): Array<SedgeRecord & T> {
    const { records } = useSedge();
    return React.useMemo(
        () =>
            where
                ? (records as Array<SedgeRecord & T>).filter(where)
                : (records as Array<SedgeRecord & T>),
        [records, where],
    );
}

/** One source: its latest value, when it came, and its error. */
export function useSource<T = unknown>(id: string) {
    const { sources, refresh } = useSedge();
    const source = sources[id];
    return {
        value: source?.value as T | undefined,
        at: source?.at,
        error: source?.error,
        loading: source === undefined,
        refresh: () => refresh(id),
    };
}

/** Where the app is shown: 'page' (a tab) or 'tile' (on a dashboard), and its size. */
export function useView() {
    const view = useBridge('view', () => bridge().view);
    return { view, tile: view === 'tile', size: bridge().size };
}

/** Keeps the page in sedge's light or dark appearance (shadcn's `.dark` class). */
export function SedgeTheme({ children }: { children: React.ReactNode }) {
    const theme = useBridge('theme', () => bridge().theme);
    React.useLayoutEffect(() => {
        document.documentElement.classList.toggle('dark', theme === 'dark');
    }, [theme]);
    return <>{children}</>;
}

/** "Updated 3 min. ago" for a time in ms. */
export function ago(at: number | undefined) {
    if (!at) return 'never';
    const s = Math.round((Date.now() - at) / 1000);
    if (s < 45) return 'just now';
    const m = Math.round(s / 60);
    if (m < 60) return `${m} min. ago`;
    const h = Math.round(m / 60);
    return h < 24 ? `${h} hr. ago` : `${Math.round(h / 24)} days ago`;
}
