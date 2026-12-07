// An app's page in a web view, as a tab or a dashboard tile (see app-page.ts for the document and the
// `sedge` bridge it gets). Its records and sources come from WatchApp and go to the page as they
// change; its calls go to the daemon (AppCall), which checks them against what the app may do. Sedge
// reads and uses a page that's open through ui-sdk's agent bridge: the daemon asks (WatchPages), the
// open view of that app passes it to its page, and the answer goes back (AnswerPage).
import { cleanup, colorScheme, effect, signal, Text, untracked, View, WebView } from 'nsh';
import type { WebViewRef } from 'nsh';
import { pageDocument } from './app-page';
import { apps, type AppEntry, type AppSnapshot } from './apps';
import { chooseOption } from './modelpicker';
import { daemon, failure } from './store';
import { C, R, S, T, DANGER_EDGE } from './theme';
import { UI_SDK_CSS, UI_SDK_JS } from './ui-sdk.gen';
import { Button } from './ui';

/** Open views by app: where sedge's requests for a page go (the one shown last, when several are). */
const open = new Map<string, Array<(op: string, input: unknown) => Promise<unknown>>>();

let watching = false;
/** Answers sedge's requests to open pages, for as long as the app runs. Called once, at start. */
export function watchPages() {
    if (watching) return;
    watching = true;
    const go = () =>
        daemon
            .stream<{ id: string; app: string; op: string; input: unknown }>(
                'WatchPages',
                null,
                (requests) => {
                    for (const request of requests) {
                        const views = open.get(request.app);
                        const view = views?.at(-1);
                        const answer = view
                            ? view(request.op, request.input).then(
                                  (value) => ({ value }),
                                  (e: unknown) => ({ error: failure(e) }),
                              )
                            : Promise.resolve({
                                  error: `${request.app} isn't open: open it from Apps in the sidebar, or on a dashboard.`,
                                  // Another window (or the app after a reload) may have it open.
                                  missing: true,
                              });
                        void answer.then((result) =>
                            daemon
                                .call('AnswerPage', { id: request.id, ...result })
                                .catch(() => undefined),
                        );
                    }
                },
            )
            .catch(() => undefined)
            // The daemon restarted, or isn't up yet: watch again shortly.
            .finally(() => setTimeout(() => void go(), 3000));
    void go();
}

/** Reloads asked for, by app: each open view of it starts its page again when its count goes up. */
const reloads = signal<Record<string, number>>({});

/**
 * Starts an app's page again in every view that has it open (a tab, tiles), as if just opened,
 * and asks its polled sources (MCP tools) for new answers now.
 */
export function reloadApp(name: string) {
    reloads.set({ ...reloads(), [name]: (reloads()[name] ?? 0) + 1 });
    const entry = apps().find((a) => a.name === name)?.entry;
    for (const source of entry?.sources ?? [])
        if (source.kind === 'mcp')
            void daemon
                .call('AppCall', { app: name, method: 'refresh', args: { id: source.id } })
                .catch(() => undefined);
}

/** What a page that hit an error said: shown over it, to fix (or ask sedge to). */
export const pageErrors = signal<Record<string, string>>({});

export function AppView(props: {
    name: string;
    view: 'page' | 'tile';
    /** The page asked to be opened in a tab of its own (`sedge.open()`). */
    onOpen?: () => void;
    /** Ask sedge to fix what went wrong. */
    onFix?: (error: string) => void;
}) {
    const doc = signal<string | null>(null);
    const problem = signal('');
    const loaded = signal(false);
    let ref: WebViewRef | undefined;
    let entry: AppEntry | undefined;
    let last: AppSnapshot | null = null;
    let size = { width: 0, height: 0 };
    let streamId: string | undefined;
    let page = '';
    let ended = false;

    const post = (message: unknown) => {
        if (ref && loaded()) ref.postMessage(JSON.stringify(message));
    };

    /** The page, read again: when the app was saved since. */
    // Set by a reload: the page starts again even when it's the same.
    let fresh = false;
    const load = async () => {
        try {
            const read = await daemon.call<{ entry: AppEntry; html: string }>('App', {
                name: props.name,
            });
            entry = read.entry;
            if (read.html === page && doc() && !fresh) return;
            fresh = false;
            page = read.html;
            loaded.set(false);
            doc.set(
                pageDocument({
                    html: read.html,
                    app: { name: props.name, title: read.entry.title },
                    theme: untracked(colorScheme) === 'dark' ? 'dark' : 'light',
                    view: props.view,
                    own: read.entry.theme === 'own',
                    uiSdk: { js: UI_SDK_JS, css: UI_SDK_CSS },
                }),
            );
            problem.set('');
        } catch (e) {
            problem.set(said(e));
        }
    };

    const watch = () => {
        void daemon
            .stream<AppSnapshot>(
                'WatchApp',
                { name: props.name },
                (snapshots) => {
                    const snapshot = snapshots.at(-1);
                    if (!snapshot) return;
                    // Back after a lost connection: what went wrong is over.
                    problem.set('');
                    // Saved again (by sedge, a workflow or you): the new page, now.
                    if (last && snapshot.page !== last.page) void load();
                    last = snapshot;
                    post({ kind: 'state', state: shaped(snapshot) });
                },
                (id) => (streamId = id),
            )
            .catch((e: unknown) => problem.set(said(e)))
            .finally(() => {
                if (!ended) setTimeout(watch, 2000);
            });
    };

    // Its entry changed (the list says so), or a save the stream reports above: read it again.
    effect(() => {
        apps();
        void untracked(load);
    });
    // Reload: the page from scratch, its state sent again once it's up.
    let reloaded = reloads()[props.name] ?? 0;
    effect(() => {
        const count = reloads()[props.name] ?? 0;
        if (count === reloaded) return;
        reloaded = count;
        untracked(() => {
            fresh = true;
            loaded.set(false);
            doc.set(null);
            pageErrors.set({ ...pageErrors(), [props.name]: '' });
            void load();
        });
    });
    watch();

    effect(() => {
        const theme = colorScheme() === 'dark' ? 'dark' : 'light';
        untracked(() => post({ kind: 'theme', theme }));
    });

    // Sedge's requests to this page, through ui-sdk's agent bridge.
    let next = 1;
    const waiting = new Map<
        number,
        { resolve: (v: unknown) => void; reject: (e: Error) => void }
    >();
    const ask = (op: string, input: unknown) =>
        new Promise<unknown>((resolve, reject) => {
            if (!loaded()) return reject(new Error(`${props.name} is still loading.`));
            const id = next++;
            waiting.set(id, { resolve, reject });
            post({ kind: 'agent', id, op, input });
            setTimeout(() => {
                if (waiting.delete(id)) reject(new Error(`${props.name}'s page didn't answer.`));
            }, 30_000);
        });
    const mine = open.get(props.name) ?? [];
    mine.push(ask);
    open.set(props.name, mine);

    cleanup(() => {
        ended = true;
        if (streamId) daemon.interrupt(streamId);
        const left = (open.get(props.name) ?? []).filter((v) => v !== ask);
        if (left.length) open.set(props.name, left);
        else open.delete(props.name);
    });

    const answer = (id: number, result: { value?: unknown; error?: string }) =>
        post({ kind: 'answer', id, ...result });

    const onMessage = async (data: string) => {
        let message: {
            kind: string;
            id?: number;
            method?: string;
            args?: unknown;
            value?: unknown;
            error?: string;
            text?: string;
        };
        try {
            message = JSON.parse(data) as typeof message;
        } catch {
            return;
        }
        switch (message.kind) {
            case 'call': {
                const id = message.id!;
                if (message.method === 'confirm') {
                    const asked = (message.args as { text?: unknown } | undefined)?.text;
                    const text = typeof asked === 'string' ? asked : '';
                    return chooseOption(
                        `${entry?.title ?? props.name}: ${text}`,
                        [
                            { value: 'yes', label: 'Yes', detail: 'Let it go ahead.' },
                            { value: 'no', label: 'No', detail: "It doesn't." },
                        ],
                        null,
                        (pick) => answer(id, { value: pick === 'yes' }),
                    );
                }
                try {
                    const value = await daemon.call('AppCall', {
                        app: props.name,
                        method: message.method,
                        args: message.args ?? {},
                    });
                    answer(id, { value });
                } catch (e) {
                    answer(id, { error: failure(e) });
                }
                return;
            }
            case 'agent': {
                const waiter = waiting.get(message.id!);
                if (!waiter) return;
                waiting.delete(message.id!);
                if (message.error !== undefined) waiter.reject(new Error(message.error));
                else waiter.resolve(message.value);
                return;
            }
            case 'open':
                return props.onOpen?.();
            case 'error':
                pageErrors.set({ ...pageErrors(), [props.name]: message.text ?? 'it failed' });
                return;
        }
    };

    return (
        <View
            style={{ flex: 1, minHeight: 0, minWidth: 0 }}
            onLayout={(e) => {
                size = {
                    width: Math.round(e.bounds.size.width),
                    height: Math.round(e.bounds.size.height),
                };
                post({ kind: 'view', view: props.view, size });
            }}
        >
            <If when={doc()}>
                <WebView
                    ref={(r) => (ref = r)}
                    html={doc()!}
                    incognito
                    allowNavigation={[]}
                    zoomable={false}
                    style={{ flex: 1, backgroundColor: 'transparent' }}
                    onLoad={() => {
                        loaded.set(true);
                        pageErrors.set({ ...pageErrors(), [props.name]: '' });
                        post({
                            kind: 'hello',
                            app: { name: props.name, title: entry?.title ?? props.name },
                        });
                        post({ kind: 'theme', theme: colorScheme() === 'dark' ? 'dark' : 'light' });
                        post({ kind: 'view', view: props.view, size });
                        if (last) post({ kind: 'state', state: shaped(last) });
                    }}
                    onMessage={(e) => void onMessage(e.data)}
                    // A change of the page's own # isn't a problem: the page stays (its routing,
                    // app-page.ts), though the web view reports it as a refused navigation.
                    onError={(e) => {
                        if (!/about:blank#/.test(e.message)) problem.set(e.message);
                    }}
                />
            </If>
            <If when={problem() || pageErrors()[props.name]}>
                <View
                    style={{
                        position: 'absolute',
                        left: S.sm,
                        right: S.sm,
                        bottom: S.sm,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: S.sm,
                        padding: S.sm,
                        borderRadius: R.md,
                        backgroundColor: C().raised,
                        borderWidth: 1,
                        borderColor: DANGER_EDGE,
                    }}
                >
                    <Text
                        style={{
                            flex: 1,
                            fontSize: T.meta,
                            color: C().fg2,
                            numberOfLines: 2,
                            userSelect: 'text',
                        }}
                    >
                        {problem() || `The page hit an error: ${pageErrors()[props.name]}`}
                    </Text>
                    <If
                        when={
                            props.onFix &&
                            (pageErrors()[props.name] || (problem() && problem() !== LOST))
                        }
                    >
                        <Button
                            label="Ask sedge to fix it"
                            onPress={() =>
                                props.onFix?.(problem() || pageErrors()[props.name] || '')
                            }
                        />
                    </If>
                </View>
            </If>
        </View>
    );
}

const LOST = 'Lost the connection to sedge. This comes back by itself once sedge is running again.';

/** A failure in words: losing the daemon is said as that, not as the socket's error. */
const said = (e: unknown) => {
    const text = failure(e);
    return /not connected|ECONNREFUSED|socket|closed/i.test(text) ? LOST : text;
};

/** What the page gets: its records as `{ id, ...data }`, and its sources. */
const shaped = (snapshot: AppSnapshot) => ({
    records: snapshot.records.map((r) => ({
        id: r.id,
        ...r.data,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
    })),
    sources: snapshot.sources,
});
