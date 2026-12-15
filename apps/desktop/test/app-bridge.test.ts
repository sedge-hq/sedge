import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { BRIDGE as NAMES } from '../../../packages/core/src/apps';
import { BRIDGE } from '../src/app-page';

/** Runs the bridge script against a stand-in window and returns `window.sedge`. */
const bridge = () => {
    const window = {
        nsh: { postMessage: () => undefined },
        addEventListener: () => undefined,
    } as Record<string, unknown>;
    runInNewContext(BRIDGE, {
        window,
        document: { documentElement: { dataset: {} } },
        queueMicrotask: () => undefined,
    });
    return window.sedge as object;
};

describe("an app page's bridge", () => {
    it('has exactly what save_app tells a model it has, so a page that passes the check runs', () => {
        expect(Object.keys(bridge()).toSorted()).toEqual([...NAMES].toSorted());
    });

    it('takes hidden pages out of keyboard navigation without losing their data', async () => {
        let receive!: (event: { data: string }) => Promise<void>;
        const window: Record<string, unknown> = {
            addEventListener: (type: string, listener: typeof receive) => {
                if (type === 'message') receive = listener;
            },
            nsh: { postMessage: () => undefined },
        };
        const root = { inert: false, dataset: {} };
        runInNewContext(BRIDGE, {
            window,
            document: { documentElement: root },
            queueMicrotask: () => undefined,
        });
        const send = (body: unknown) => receive({ data: JSON.stringify(body) });
        const api = window.sedge as {
            on: (k: string, listener: (visible: boolean) => void) => void;
            state: unknown;
        };
        const changes: boolean[] = [];
        api.on('visibility', (value) => changes.push(value));
        await send({ kind: 'state', state: { records: [{ id: 'draft' }] } });
        const before = api.state;
        await send({ kind: 'visibility', visible: false });
        expect(root.inert).toBe(true);
        await send({ kind: 'visibility', visible: false });
        await send({ kind: 'visibility', visible: true });
        expect(root.inert).toBe(false);
        expect(api.state).toBe(before);
        expect(changes).toEqual([false, true]);
    });

    it('gives pages crypto.randomUUID, which the web view leaves out of pages like these', () => {
        const crypto = {
            getRandomValues: (bytes: Uint8Array) =>
                bytes.map(() => Math.floor(Math.random() * 256)),
        } as { getRandomValues: (b: Uint8Array) => Uint8Array; randomUUID?: () => string };
        const window = {
            nsh: { postMessage: () => undefined },
            addEventListener: () => undefined,
            crypto,
        };
        runInNewContext(BRIDGE, {
            window,
            crypto,
            document: { documentElement: { dataset: {} } },
            queueMicrotask: () => undefined,
        });
        const ids = Array.from({ length: 50 }, () => crypto.randomUUID!());
        for (const id of ids)
            expect(id).toMatch(
                /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
            );
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('routes in the page: # links and pushState add to its history, and back and forward walk it', () => {
        // A stand-in for the web view: pushState and replaceState change the hash and nothing
        // navigates, like WebKit's about:blank page; back and forward are left doing nothing.
        const location = { href: 'about:blank', hash: '' };
        const at = (url: string | undefined) => {
            if (url === undefined) return;
            location.hash = url.includes('#') ? `#${url.split('#')[1]}` : '';
            location.href = `about:blank${location.hash}`;
        };
        const history = {
            state: null as unknown,
            pushState: (state: unknown, _t: string, url?: string) => (
                (history.state = state),
                at(url)
            ),
            replaceState: (state: unknown, _t: string, url?: string) => (
                (history.state = state),
                at(url)
            ),
            back: () => undefined,
            forward: () => undefined,
            go: () => undefined,
        };
        const heard: string[] = [];
        const listeners = new Map<string, Array<(e: unknown) => void>>();
        const window = {
            nsh: { postMessage: () => undefined },
            addEventListener: (type: string, fn: (e: unknown) => void) =>
                listeners.set(type, [...(listeners.get(type) ?? []), fn]),
        };
        class Event {
            constructor(
                readonly type: string,
                readonly init: Record<string, unknown> = {},
            ) {}
        }
        class Element_ {}
        runInNewContext(BRIDGE, {
            window,
            history,
            location,
            addEventListener: window.addEventListener,
            dispatchEvent: (e: Event) => heard.push(`${e.type} ${location.hash}`),
            PopStateEvent: Event,
            HashChangeEvent: Event,
            Element: Element_,
            setInterval: () => 0,
            document: { documentElement: { dataset: {} } },
            queueMicrotask: () => undefined,
        });
        history.pushState(null, '', '#/posts');
        history.pushState({ id: 7 }, '', '#/posts/7');
        history.back();
        expect(location.hash).toBe('#/posts');
        expect(heard).toEqual(['popstate #/posts', 'hashchange #/posts']);
        history.forward();
        expect(location.hash).toBe('#/posts/7');
        expect(history.state).toEqual({ id: 7 });
        // A # link goes there without navigating, and is in the history too.
        const link = { closest: () => ({ getAttribute: () => '#/tags' }) };
        Object.setPrototypeOf(link, Element_.prototype);
        let prevented = false;
        for (const fn of listeners.get('click') ?? [])
            fn({ target: link, button: 0, preventDefault: () => (prevented = true) });
        expect(prevented).toBe(true);
        expect(location.hash).toBe('#/tags');
        history.back();
        expect(location.hash).toBe('#/posts/7');
    });
});
