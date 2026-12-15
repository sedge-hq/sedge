// An app's page in a web view, as a tab or a dashboard tile (see app-page.ts for the document and the
// `sedge` bridge it gets). Its records and sources come from WatchApp and go to the page as they
// change; its calls go to the daemon (AppCall), which checks them against what the app may do. Sedge
// reads and uses a page that's open through ui-sdk's agent bridge: the daemon asks (WatchPages), the
// open view of that app passes it to its page, and the answer goes back (AnswerPage).
import { cleanup, colorScheme, effect, signal, Text, untracked, View, WebView } from 'nsh';
import type { WebViewRef } from 'nsh';
import { pageDocument } from './app-page';
import { pageRequests } from './page-requests';
import { pointedPart, type PointedPart } from './point';
import { snapshots as openSnapshots } from './app-panels';
import { apps, type AppEntry, type AppSnapshot } from './apps';
import { chooseOption } from './modelpicker';
import { daemon, failure } from './store';
import { C, R, S, T, DANGER_EDGE } from './theme';
import { UI_SDK_CSS, UI_SDK_JS } from './ui-sdk.gen';
import { Button } from './ui';
import { Working } from './sprout';
import { webKitProblem } from './webkit';
import { webKit, WebKitHelp } from './webkit-help';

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

/** DEV ONLY: each app's web view shown last, for the dev command that clicks in a page. */
const devViews = new Map<string, WebViewRef>();
/**
 * DEV ONLY: the pointer moved to (`x`, `y`) of an app's page and clicked there (`shift` held), as
 * events in the page: the web view takes no input from the app without the `input` capability.
 */
export const devClickIn = (name: string, x: number, y: number, shift = false) =>
    devViews.get(name)?.injectJavaScript(
        `(() => { const at = { clientX: ${x}, clientY: ${y}, bubbles: true, cancelable: true, shiftKey: ${shift} };
        const el = document.elementFromPoint(${x}, ${y}); if (!el) return;
        for (const type of ['mousemove', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'])
          el.dispatchEvent(new MouseEvent(type, at)); })()`,
    );

/** DEV ONLY: logs what pointing holds in an app's page (point.js). */
export const devProbe = (name: string) =>
    void devViews
        .get(name)
        ?.evaluate(
            `JSON.stringify({ point: window.__sedgePoint({}), marks: [...document.querySelectorAll('[data-sedge-point]')].map((m) => m.style.cssText.slice(0, 160)) })`,
        )
        .then((r) => console.log(`dev probe: ${JSON.stringify(r.value)}`));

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
    /** A tab can keep its web view mounted without exposing it to agent actions. */
    active?: () => boolean;
    /** The page asked to be opened in a tab of its own (`sedge.open()`). */
    onOpen?: () => void;
    /** Ask sedge to fix what went wrong. */
    onFix?: (error: string) => void;
    /**
     * Look at the page's layout once it's up and settled (page-kit/check.js), and say what's
     * wrong: for an app a chat just saved.
     */
    onChecked?: (result: {
        problems: ReadonlyArray<string>;
        widths: ReadonlyArray<number>;
    }) => void;
    /** Pointing at a part of the page is on (point.js): a click picks the part under the pointer. */
    pointing?: () => boolean;
    /** The parts picked that keep their outline (by the page's id): the rest lose it. */
    pointed?: () => ReadonlyArray<number>;
    /** A part was picked (`more`: shift-click, beside the others), or null: pointing ended. */
    onPoint?: (part: PointedPart | null, more: boolean) => void;
}) {
    void webKit.check();
    const doc = signal<string | null>(null);
    const problem = signal('');
    const loaded = signal(false);
    const loading = signal(false);
    effect(() => {
        if (loaded() || problem() || webKit.blocked()) {
            loading.set(false);
            return;
        }
        const timer = setTimeout(() => loading.set(true), 300);
        return () => clearTimeout(timer);
    });
    let ref: WebViewRef | undefined;
    let entry: AppEntry | undefined;
    let last: AppSnapshot | null = null;
    let size = { width: 0, height: 0 };
    const active = () => props.active?.() ?? true;
    let generation = 0;
    let page = '';
    let awaitingFirstSnapshot = false;
    let ended = false;

    // The OS can reclaim a web content process. Reopen it only when needed.
    // Don't loop on a broken page. Manual Reload still works after a second failure.
    const terminated = signal(false);
    let recoveredAt = 0;
    effect(() => {
        if (!active() || !terminated() || Date.now() - recoveredAt < 30_000) return;
        recoveredAt = Date.now();
        terminated.set(false);
        problem.set('');
        ref?.reload();
    });

    const post = (message: unknown) => {
        if (ref && loaded()) ref.postMessage(JSON.stringify(message));
    };

    const requests = pageRequests(props.name, post);
    effect(() => {
        if (webKit.blocked()) requests.close(webKitProblem);
    });
    const sendState = () => {
        if (!loaded() || !last) return;
        post({ kind: 'state', state: shaped(last) });
        requests.opened();
    };

    /** The page, read again: when the app was saved since. */
    // Set by a reload: the page starts again even when it's the same.
    let fresh = false;
    const load = async () => {
        const mine = ++generation;
        try {
            const read = await daemon.call<{ entry: AppEntry; html: string }>('App', {
                name: props.name,
            });
            if (ended || mine !== generation) return;
            entry = read.entry;
            if (read.html === page && doc() && !fresh) return;
            fresh = false;
            page = read.html;
            loaded.set(false);
            requests.reload();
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
            if (ended || mine !== generation) return;
            problem.set(said(e));
            if (!loaded()) requests.close(said(e));
        }
    };

    // Pause the feed in the background. WatchApp delivers a snapshot on every
    // subscription. Do not redraw an unchanged page and wipe an unfinished edit.
    effect(() => {
        if (!active()) return;
        let closed = false;
        let streamId: string | undefined;
        let retry: ReturnType<typeof setTimeout> | undefined;
        const watch = () => {
            let first = true;
            void daemon
                .stream<AppSnapshot>(
                    'WatchApp',
                    { name: props.name },
                    (snapshots) => {
                        const snapshot = snapshots.at(-1);
                        if (!snapshot || closed) return;
                        if (!terminated()) problem.set('');
                        const same =
                            first && last && JSON.stringify(snapshot) === JSON.stringify(last);
                        first = false;
                        if (same) return;
                        if (last ? snapshot.page !== last.page : awaitingFirstSnapshot) void load();
                        awaitingFirstSnapshot = false;
                        last = snapshot;
                        openSnapshots.set({ ...openSnapshots(), [props.name]: snapshot });
                        sendState();
                    },
                    (id) => {
                        if (closed) daemon.interrupt(id);
                        else streamId = id;
                    },
                )
                .catch((e: unknown) => {
                    if (!closed) problem.set(said(e));
                })
                .finally(() => {
                    streamId = undefined;
                    if (!closed) retry = setTimeout(watch, 2000);
                });
        };
        untracked(watch);
        return () => {
            closed = true;
            // Switching away before the initial snapshot means we don't have
            // a page mtime against which to compare the next subscription.
            if (!last) awaitingFirstSnapshot = true;
            clearTimeout(retry);
            if (streamId) daemon.interrupt(streamId);
        };
    });

    // Its entry changed (the list says so), or a save the stream reports above: read it again.
    effect(() => {
        if (!active()) return;
        const info = apps().find((a) => a.name === props.name);
        if (!entry || !info || JSON.stringify(info.entry) !== JSON.stringify(entry))
            void untracked(load);
    });
    // Reload: the page from scratch, its state sent again once it's up.
    let reloaded = reloads()[props.name] ?? 0;
    effect(() => {
        const count = reloads()[props.name] ?? 0;
        if (count === reloaded) return;
        reloaded = count;
        terminated.set(false);
        recoveredAt = 0;
        untracked(() => {
            fresh = true;
            loaded.set(false);
            requests.reload();
            doc.set(null);
            pageErrors.set({ ...pageErrors(), [props.name]: '' });
            void load();
        });
    });
    effect(() => {
        const theme = colorScheme() === 'dark' ? 'dark' : 'light';
        untracked(() => post({ kind: 'theme', theme }));
    });

    effect(() => {
        if (!loaded()) return;
        const visible = active();
        untracked(() => post({ kind: 'visibility', visible }));
    });

    /** Whether the page points, and which picked parts stay outlined. */
    const pointMessage = () => ({
        kind: 'point',
        on: props.pointing?.() ?? false,
        keep: [...(props.pointed?.() ?? [])],
    });
    effect(() => {
        if (!loaded()) return;
        const message = pointMessage();
        untracked(() => post(message));
    });

    // Sedge's requests to this page, through ui-sdk's agent bridge.
    const ask = (op: string, input: unknown) => {
        if (webKit.blocked()) return Promise.reject(new Error(webKitProblem));
        if (!loaded() && problem()) return Promise.reject(new Error(problem()));
        return requests.ask(op, input);
    };
    effect(() => {
        if (!active()) return;
        const mine = open.get(props.name) ?? [];
        mine.push(ask);
        open.set(props.name, mine);
        if (ref) devViews.set(props.name, ref);
        return () => {
            if (devViews.get(props.name) === ref) devViews.delete(props.name);
            const left = (open.get(props.name) ?? []).filter((v) => v !== ask);
            if (left.length) open.set(props.name, left);
            else open.delete(props.name);
        };
    });

    cleanup(() => {
        ended = true;
        requests.close();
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
        // The page can finish an in-flight reply but a hidden document cannot
        // control navigation, open dialogs, or initiate new calls through the bridge.
        if (!active() && message.kind !== 'agent') {
            if (message.kind === 'call' && message.id !== undefined)
                answer(message.id, { error: 'Switch to this tab first.' });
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
            case 'agent':
                if (message.id !== undefined) requests.answer(message.id, message);
                return;
            case 'open':
                return props.onOpen?.();
            case 'point': {
                const raw = (message as { part?: unknown }).part;
                const more = (message as { more?: unknown }).more === true;
                return props.onPoint?.(raw === null ? null : pointedPart(raw), more);
            }
            case 'error':
                pageErrors.set({ ...pageErrors(), [props.name]: message.text ?? 'it failed' });
                return;
        }
    };

    return (
        <View
            style={{ flex: 1, minHeight: 0, minWidth: 0 }}
            onLayout={(e) => {
                if (!active() || !e.bounds.size.width || !e.bounds.size.height) return;
                const width = Math.round(e.bounds.size.width);
                const height = Math.round(e.bounds.size.height);
                if (size.width === width && size.height === height) return;
                size = { width, height };
                post({ kind: 'view', view: props.view, size });
            }}
        >
            <If when={webKit.blocked()}>
                <WebKitHelp />
            </If>
            <If when={webKit.ready() && doc()}>
                <WebView
                    ref={(r) => {
                        ref = r;
                        if (active()) devViews.set(props.name, r);
                    }}
                    html={doc()!}
                    incognito
                    allowNavigation={[]}
                    zoomable={false}
                    style={{ flex: 1, backgroundColor: 'transparent' }}
                    onLoad={() => {
                        loaded.set(true);
                        terminated.set(false);
                        pageErrors.set({ ...pageErrors(), [props.name]: '' });
                        post({
                            kind: 'hello',
                            app: { name: props.name, title: entry?.title ?? props.name },
                        });
                        post({ kind: 'theme', theme: colorScheme() === 'dark' ? 'dark' : 'light' });
                        post({ kind: 'view', view: props.view, size });
                        sendState();
                        // Looked at once it has drawn its data and charts have animated in.
                        const onChecked = props.onChecked;
                        if (onChecked)
                            setTimeout(() => {
                                if (ended) return;
                                ask('check', {}).then(
                                    (result) =>
                                        onChecked(
                                            result as { problems: string[]; widths: number[] },
                                        ),
                                    () => undefined,
                                );
                            }, 2500);
                    }}
                    onMessage={(e) => void onMessage(e.data)}
                    // A change of the page's own # isn't a problem: the page stays (its routing,
                    // app-page.ts), though the web view reports it as a refused navigation.
                    onError={(e) => {
                        if (e.code === 'ERR_NSH_WEBVIEW_TERMINATED') {
                            loaded.set(false);
                            requests.close('The app stopped.');
                            problem.set('The app stopped. Reload to open it again.');
                            terminated.set(true);
                            return;
                        }
                        if (!/about:blank#/.test(e.message)) {
                            problem.set(e.message);
                            if (!loaded()) requests.close(e.message);
                        }
                    }}
                />
            </If>
            <If when={loading() && !pageErrors()[props.name]}>
                <View
                    style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        right: 0,
                        bottom: 0,
                        pointerEvents: 'none',
                        alignItems: 'center',
                        justifyContent: 'center',
                    }}
                >
                    <View
                        style={{
                            paddingHorizontal: S.md,
                            paddingVertical: S.xs,
                            borderRadius: R.md,
                            borderWidth: 1,
                            borderColor: C().border,
                            backgroundColor: C().raised,
                            maxWidth: '100%',
                        }}
                    >
                        <Working label="Opening app…" />
                    </View>
                </View>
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
                    <If when={terminated()}>
                        <Button label="Reload" onPress={() => reloadApp(props.name)} />
                    </If>
                    <If
                        when={
                            !terminated() &&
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
