// Sedge's browser: the Chromium sedge drives (agent-browser, run by the daemon; see daemon/browser.ts),
// live. Its screen streams over a local WebSocket as pictures; your clicks, scrolling and typing go
// back to it, so you watch what sedge does and take over when you want to (to sign in, say). It's
// one browser: what you do here, sedge sees, and the other way round. "Open in a window" shows the
// same session as a Chrome window of its own, for what a picture can't do (copy and paste, files).
import { Clipboard, cleanup, effect, Image, signal, Text, View, type InputRef } from 'nsh';
import { Input } from 'nsh/base';
import { Icon } from '../glyphs';
import { showToast } from '../chatmeta';
import { isMac, key } from '../prefs';
import { daemon, failure } from '../store';
import { C, R, S, SEDGE, SEDGE_DIM, T, z } from '../theme';
import {
    evalArgs,
    pageToPane,
    paneToPage,
    pickedMessage,
    pickScript,
    readPicked,
    viewportFor,
    type Picked,
} from '../browser-pick';
import { startChat } from './chat';
import {
    evalValue,
    findScript,
    nextZoom,
    readTabs,
    selectAllScript,
    selectionScript,
    shortcutFor,
    zoomScript,
    type BrowserAction,
    type BrowserTab,
} from '../browser-keys';
import { Button, Header, IconButton, Muted, tip } from '../ui';

type Status = { installed: boolean; connected: boolean; port?: number };

const frame = signal<{ src: string; width: number; height: number } | null>(null);
/** The frame on screen: the newest one that has finished loading. */
const shown = signal('');
/** A blank tab: the pane shows a new tab page over it. */
const blank = () => !url() || url() === 'about:blank';
/** The browser's tabs, as the stream last listed them. */
const tabs = signal<BrowserTab[]>([]);
/** The page's zoom, kept here and set again after each navigation. */
const zoom = signal(1);
const url = signal('');
const typed = signal('');
const busy = signal('');

/** One agent-browser command in sedge's session, saying how it went when it didn't. */
async function command(args: string[], doing: string) {
    busy.set(doing);
    try {
        const ran = await daemon.call<{ ok: boolean; output: string }>('Browser', { args });
        if (!ran.ok) showToast(ran.output.split('\n')[0] ?? 'It failed.');
        return ran;
    } catch (e) {
        showToast(failure(e));
        return { ok: false, output: '' };
    } finally {
        busy.set('');
    }
}

/** Runs a script on the page and gives back its value (null when it didn't run). */
async function runScript(script: string) {
    let binary = '';
    for (const byte of new TextEncoder().encode(script)) binary += String.fromCharCode(byte);
    const ran = await daemon
        .call<{ ok: boolean; output: string }>('Browser', {
            args: ['eval', '--json', '-b', btoa(binary)],
        })
        .catch(() => null);
    return ran?.ok ? evalValue(ran.output) : null;
}

const go = async (to: string) => {
    const target = /^[a-z]+:\/\//i.test(to.trim()) ? to.trim() : `https://${to.trim()}`;
    if (!to.trim()) return;
    url.set(target);
    await command(['open', target], 'Opening…');
};

/** CDP's names for the mouse buttons NSH reports. */
const BUTTON: Record<string, string> = { primary: 'left', secondary: 'right', middle: 'middle' };

export function Browser() {
    const status = signal<Status | null>(null);
    let address: InputRef | null = null;
    const finding = signal(false);
    const findText = signal('');
    let findField: InputRef | null = null;
    /** A browser's shortcut, done here: what the picture alone can't do. */
    const act = async (action: BrowserAction) => {
        switch (action) {
            case 'address':
                return address?.focus();
            case 'reload':
                return void command(['reload'], 'Reloading…');
            case 'back':
                return void command(['back'], 'Going back…');
            case 'forward':
                return void command(['forward'], 'Going forward…');
            case 'newTab':
                await command(['tab', 'new'], 'Opening a tab…');
                return address?.focus();
            case 'closeTab':
                return void command(['tab', 'close'], 'Closing the tab…');
            case 'find':
                finding.set(true);
                return void setTimeout(() => findField?.focus(), 30);
            case 'zoomIn':
            case 'zoomOut':
            case 'zoomReset':
                zoom.set(
                    action === 'zoomReset' ? 1 : nextZoom(zoom(), action === 'zoomIn' ? 1 : -1),
                );
                return void runScript(zoomScript(zoom()));
            case 'copy':
            case 'cut': {
                const text = await runScript(selectionScript);
                if (typeof text === 'string' && text) {
                    await Clipboard.writeText(text);
                    if (action === 'cut')
                        send({
                            type: 'input_keyboard',
                            eventType: 'keyDown',
                            key: 'Backspace',
                            code: 'Backspace',
                        });
                }
                return;
            }
            case 'paste': {
                const text = await Clipboard.readText().catch(() => '');
                if (text) await command(['keyboard', 'inserttext', '--', text], 'Pasting…');
                return;
            }
            case 'selectAll':
                return void runScript(selectAllScript);
        }
    };
    const find = (backwards = false) => {
        if (findText().trim()) void runScript(findScript(findText(), backwards));
    };
    const size = signal({ width: 1, height: 1 });
    let socket: WebSocket | null = null;
    let ended = false;

    const send = (message: unknown) => {
        if (socket?.readyState === 1) socket.send(JSON.stringify(message));
    };

    const connect = (port: number) => {
        socket?.close();
        socket = new WebSocket(`ws://127.0.0.1:${port}/?maxFps=15`);
        socket.onmessage = (event) => {
            let message: {
                type: string;
                data?: string;
                url?: string;
                metadata?: { deviceWidth: number; deviceHeight: number };
            };
            try {
                message = JSON.parse(
                    typeof event.data === 'string' ? event.data : '',
                ) as typeof message;
            } catch {
                return;
            }
            if (message.type === 'frame' && message.data)
                frame.set({
                    src: `data:image/jpeg;base64,${message.data}`,
                    width: message.metadata?.deviceWidth ?? 1280,
                    height: message.metadata?.deviceHeight ?? 720,
                });
            if (message.type === 'url' && message.url) {
                url.set(message.url);
                if (zoom() !== 1) void runScript(zoomScript(zoom()));
            }
            if (message.type === 'tabs') {
                tabs.set(readTabs(message));
                const front = tabs().find((t) => t.active);
                if (front) url.set(front.url);
            }
        };
        socket.onclose = () => {
            if (!ended) setTimeout(() => void look(), 2000);
        };
    };

    /** Where the browser is: connects to its stream once it's up. */
    const look = async () => {
        try {
            const now = await daemon.call<Status>('BrowserStatus');
            status.set(now);
            if (now.connected && now.port) {
                connect(now.port);
                // The address bar starts at the page it's on; navigation keeps it current.
                const at = await daemon
                    .call<{ ok: boolean; output: string }>('Browser', { args: ['get', 'url'] })
                    .catch(() => null);
                if (at?.ok && /^https?:/.test(at.output.trim())) url.set(at.output.trim());
            }
        } catch {
            status.set({ installed: false, connected: false });
        }
    };
    void look();
    // Closed, it may open any moment (sedge browses, or a window opens): look again until it does.
    const waiting = setInterval(() => {
        if (!status()?.connected) void look();
    }, 3000);
    cleanup(() => {
        ended = true;
        clearInterval(waiting);
        socket?.close();
    });

    /** A point in the pane, as a point of the page (the picture is fitted into the pane). */
    const toPage = (x: number, y: number) => {
        const f = frame();
        return f ? paneToPage(size(), f, x, y) : null;
    };

    // The page is as big as the pane, so its picture fills it: set a moment after the pane stops
    // changing size. sedge's own browsing then sees the page as you do.
    let sized = '';
    let sizing: ReturnType<typeof setTimeout> | undefined;
    effect(() => {
        const { width, height } = viewportFor(size());
        // The density is the browser's own (the daemon launches it at the screen's): only the size.
        if (!status()?.connected || size().width < 2) return;
        const want = `${width}x${height}`;
        clearTimeout(sizing);
        sizing = setTimeout(() => {
            if (want === sized) return;
            sized = want;
            void daemon
                .call('Browser', {
                    args: ['set', 'viewport', String(width), String(height)],
                })
                .catch(() => (sized = ''));
        }, 400);
    });

    // Pick: point at elements of the page instead of clicking them, and send them to sedge.
    const picking = signal(false);
    const hovered = signal<Picked | null>(null);
    const picks = signal<Array<Picked & { comment: string }>>([]);
    const overall = signal('');
    let asking = false;
    let wanted: { x: number; y: number } | null = null;
    /** What's at a point of the page: one question at a time, the latest point next. */
    const lookAt = (x: number, y: number) => {
        const at = toPage(x, y);
        if (!at) return hovered.set(null);
        wanted = at;
        if (asking) return;
        asking = true;
        void (async () => {
            while (wanted) {
                const point = wanted;
                wanted = null;
                const ran = await daemon
                    .call<{ ok: boolean; output: string }>('Browser', {
                        args: evalArgs(pickScript(point.x, point.y)),
                    })
                    .catch(() => null);
                // A failed look keeps the outline it had, so it doesn't blink.
                const found = ran?.ok ? readPicked(ran.output) : undefined;
                if (picking() && found !== undefined) hovered.set(found);
            }
            asking = false;
        })();
    };
    const pick = () => {
        const h = hovered();
        if (!h || picks().some((p) => p.selector === h.selector)) return;
        picks.set([...picks(), { ...h, comment: '' }]);
    };
    const stopPicking = () => (picking.set(false), hovered.set(null));
    const sendPicks = async () => {
        const title = await daemon
            .call<{ ok: boolean; output: string }>('Browser', { args: ['get', 'title'] })
            .catch(() => null);
        startChat(
            pickedMessage(
                { url: url(), title: title?.ok ? title.output.trim() : undefined },
                picks(),
                overall(),
            ),
        );
        picks.set([]);
        overall.set('');
        stopPicking();
    };
    const boxIn = (b: Picked['box']) => {
        const f = frame();
        return f ? pageToPane(size(), f, b) : b;
    };

    const mouse = (eventType: string, x: number, y: number, button?: string, clickCount = 1) => {
        if (picking()) {
            if (eventType === 'mouseMoved') lookAt(x, y);
            if (eventType === 'mouseReleased') pick();
            return;
        }
        const at = toPage(x, y);
        if (!at) return;
        send({ type: 'input_mouse', eventType, ...at, button: button ?? 'none', clickCount });
    };

    const start = async () => {
        // A new tab, blank: you type where to go, as in a browser.
        if (typed()) await go(typed());
        else await command(['open', 'about:blank'], 'Opening…');
        await look();
    };

    return (
        <View style={{ flex: 1 }}>
            <Header
                title="Browser"
                summary="The browser sedge uses. Watch it work, and take over any time."
            >
                <Button
                    label="Open in a window"
                    icon="output"
                    onPress={() =>
                        void (async () => {
                            await command(['close'], 'Reopening…');
                            await command(
                                ['--headed', 'open', url() || 'about:blank'],
                                'Opening a window…',
                            );
                            await look();
                        })()
                    }
                />
            </Header>
            {/* The browser's tabs: a click goes to one, × closes it, + opens one. */}
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: z(2),
                    paddingHorizontal: S.md,
                    paddingTop: S.xs,
                    height: z(34),
                }}
            >
                <Each of={tabs()} key={(t: BrowserTab) => t.tabId}>
                    {(t) => (
                        <View
                            role="button"
                            accessibilityLabel={t().title}
                            tooltip={tip(t().url || t().title)}
                            onPress={() => void command(['tab', t().tabId], 'Switching…')}
                            hoverStyle={{ backgroundColor: C().hover }}
                            style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: S.xs,
                                height: z(28),
                                maxWidth: z(220),
                                minWidth: z(80),
                                flexShrink: 1,
                                paddingLeft: S.sm,
                                paddingRight: z(4),
                                borderRadius: R.sm,
                                backgroundColor: t().active ? C().selected : 'transparent',
                            }}
                        >
                            <Text
                                style={{
                                    flex: 1,
                                    fontSize: T.meta,
                                    color: t().active ? C().fg : C().fg2,
                                    numberOfLines: 1,
                                    textOverflow: 'ellipsis',
                                }}
                            >
                                {t().title}
                            </Text>
                            <IconButton
                                name="x"
                                label="Close the tab"
                                onPress={() =>
                                    void command(['tab', 'close', t().tabId], 'Closing…')
                                }
                            />
                        </View>
                    )}
                </Each>
                <View tooltip={tip(`New tab (${key('mod+t')})`)}>
                    <IconButton name="plus" label="New tab" onPress={() => void act('newTab')} />
                </View>
            </View>
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: S.xs,
                    paddingHorizontal: S.md,
                    paddingVertical: S.sm,
                    borderBottomWidth: 1,
                    borderColor: C().border,
                }}
            >
                <IconButton
                    name="chevronLeft"
                    label="Back"
                    onPress={() => void command(['back'], 'Going back…')}
                />
                <IconButton
                    name="chevronRight"
                    label="Forward"
                    onPress={() => void command(['forward'], 'Going forward…')}
                />
                {/* While a page loads, reload is Stop, as in a browser. */}
                <If
                    when={busy()}
                    else={
                        <IconButton
                            name="retry"
                            label="Reload"
                            onPress={() => void command(['reload'], 'Reloading…')}
                        />
                    }
                >
                    <IconButton
                        name="x"
                        label="Stop"
                        onPress={() => void runScript('window.stop()').then(() => busy.set(''))}
                    />
                </If>
                <Input
                    ref={(r) => (address = r)}
                    value={typed() || (blank() ? '' : url())}
                    placeholder="Search or enter an address"
                    onChange={({ value }) => typed.set(value)}
                    onSubmit={() => void go(typed()).then(() => (typed.set(''), look()))}
                    submitBehavior="submit"
                    style={{
                        flex: 1,
                        fontSize: T.ui,
                        paddingHorizontal: S.sm,
                        paddingVertical: z(5),
                        borderWidth: 1,
                        borderColor: C().border,
                        borderRadius: R.sm,
                        color: C().fg,
                        backgroundColor: C().sunken,
                        placeholderColor: C().fg3,
                    }}
                />
                <Button
                    label={picking() ? 'Picking' : 'Pick'}
                    icon="pick"
                    tone={picking() ? 'primary' : undefined}
                    tooltip="Point at elements of the page to send them to sedge, with what you want done. Esc stops."
                    onPress={() => (picking() ? stopPicking() : picking.set(true))}
                />
            </View>
            <View style={{ flex: 1 }}>
                <View
                    style={{ flex: 1, backgroundColor: C().sunken }}
                    focusable
                    onLayout={(e) =>
                        size.set({ width: e.bounds.size.width, height: e.bounds.size.height })
                    }
                    onPressDown={(e) =>
                        mouse(
                            'mousePressed',
                            e.position.x,
                            e.position.y,
                            'left',
                            Math.max(1, e.clickCount),
                        )
                    }
                    onPressUp={(e) =>
                        mouse(
                            'mouseReleased',
                            e.position.x,
                            e.position.y,
                            'left',
                            Math.max(1, e.clickCount),
                        )
                    }
                    onMouseMove={(e) =>
                        mouse(
                            'mouseMoved',
                            e.position.x,
                            e.position.y,
                            e.pressedButton ? BUTTON[e.pressedButton] : undefined,
                            0,
                        )
                    }
                    onWheel={(e) => {
                        const at = toPage(e.position.x, e.position.y);
                        if (at)
                            send({
                                type: 'input_mouse',
                                eventType: 'mouseWheel',
                                ...at,
                                deltaX: (e as unknown as { delta?: { x: number } }).delta?.x ?? 0,
                                deltaY: (e as unknown as { delta?: { y: number } }).delta?.y ?? 0,
                            });
                    }}
                    onKeyDown={(e) => {
                        if (picking()) {
                            if (e.key === 'Escape') stopPicking();
                            return;
                        }
                        // A browser's shortcuts (⌘, or Ctrl elsewhere): done here, not sent to the page.
                        if (e.modifiers.platform || (e.modifiers.control && !isMac)) {
                            const action = shortcutFor(e.key, e.modifiers.shift);
                            if (action) return void act(action);
                        }
                        const modifiers =
                            (e.modifiers.alt ? 1 : 0) |
                            (e.modifiers.control ? 2 : 0) |
                            (e.modifiers.platform ? 4 : 0) |
                            (e.modifiers.shift ? 8 : 0);
                        send({
                            type: 'input_keyboard',
                            eventType: 'keyDown',
                            key: e.key,
                            code: e.code,
                            modifiers,
                        });
                        // Text goes as a character of its own; a shortcut (⌘, Ctrl) doesn't type.
                        const text = e.key.length === 1 ? e.key : e.key === 'Enter' ? '\r' : '';
                        if (text && !e.modifiers.platform && !e.modifiers.control)
                            send({ type: 'input_keyboard', eventType: 'char', text });
                    }}
                    onKeyUp={(e) =>
                        !picking() &&
                        send({
                            type: 'input_keyboard',
                            eventType: 'keyUp',
                            key: e.key,
                            code: e.code,
                        })
                    }
                >
                    <If
                        when={frame() && status()?.connected}
                        else={
                            <View
                                style={{
                                    flex: 1,
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: S.md,
                                    padding: S.xl,
                                }}
                            >
                                <Icon name="globe" size={34} color={C().fg3} />
                                <Text
                                    style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}
                                >
                                    New tab
                                </Text>
                                <Input
                                    value={typed()}
                                    placeholder="Search or enter an address"
                                    onChange={({ value }) => typed.set(value)}
                                    onSubmit={() => void start().then(() => typed.set(''))}
                                    submitBehavior="submit"
                                    style={{
                                        width: z(460),
                                        fontSize: T.body,
                                        paddingHorizontal: S.md,
                                        paddingVertical: S.sm,
                                        borderWidth: 1,
                                        borderColor: C().border,
                                        borderRadius: R.round(z(40)),
                                        backgroundColor: C().raised,
                                        color: C().fg,
                                        placeholderColor: C().fg3,
                                    }}
                                />
                                <Muted>
                                    Sedge browses here too, when it needs to: what you open, it
                                    sees, and what it opens, you see.
                                </Muted>
                                <Muted>
                                    The first time, sedge uses a Chrome, Edge, Brave or Chromium on
                                    this computer, or downloads Chrome for Testing (about 150 MB).
                                    Its own profile: your browser and its logins stay out of it.
                                </Muted>
                            </View>
                        }
                    >
                        {/* Two layers: the last frame stays until the next has loaded, so nothing
                        blinks between frames. */}
                        <Image
                            src={shown() || frame()!.src}
                            fadeDuration={0}
                            style={{ flex: 1, objectFit: 'contain' }}
                        />
                        <Image
                            src={frame()!.src}
                            fadeDuration={0}
                            onLoad={() => shown.set(frame()?.src ?? '')}
                            style={{
                                position: 'absolute',
                                left: 0,
                                top: 0,
                                right: 0,
                                bottom: 0,
                                objectFit: 'contain',
                                opacity: shown() === frame()!.src ? 1 : 0,
                                pointerEvents: 'none',
                            }}
                        />
                        <If when={blank() && !picking()}>
                            <View
                                style={{
                                    position: 'absolute',
                                    left: 0,
                                    right: 0,
                                    top: 0,
                                    bottom: 0,
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: S.md,
                                    backgroundColor: C().sunken,
                                }}
                            >
                                <Icon name="globe" size={34} color={C().fg3} />
                                <Text
                                    style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}
                                >
                                    New tab
                                </Text>
                                <Input
                                    autoFocus
                                    value={typed()}
                                    placeholder="Search or enter an address"
                                    onChange={({ value }) => typed.set(value)}
                                    onSubmit={() => void go(typed()).then(() => typed.set(''))}
                                    submitBehavior="submit"
                                    style={{
                                        width: z(460),
                                        fontSize: T.body,
                                        paddingHorizontal: S.md,
                                        paddingVertical: S.sm,
                                        borderWidth: 1,
                                        borderColor: C().border,
                                        borderRadius: R.round(z(40)),
                                        backgroundColor: C().raised,
                                        color: C().fg,
                                        placeholderColor: C().fg3,
                                    }}
                                />
                                <Muted>
                                    sedge browses here too: what you open, it sees, and what it
                                    opens, you see.
                                </Muted>
                            </View>
                        </If>
                        <If when={finding()}>
                            <View
                                style={{
                                    position: 'absolute',
                                    top: S.sm,
                                    right: S.md,
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: S.xs,
                                    padding: z(4),
                                    borderRadius: R.md,
                                    borderWidth: 1,
                                    borderColor: C().border,
                                    backgroundColor: C().raised,
                                    boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
                                }}
                            >
                                <Input
                                    ref={(r) => (findField = r)}
                                    value={findText()}
                                    placeholder="Find on page"
                                    onChange={({ value }) => findText.set(value)}
                                    onSubmit={() => find()}
                                    submitBehavior="submit"
                                    onKeyDown={(e) => {
                                        if (e.key === 'Escape') finding.set(false);
                                    }}
                                    style={{
                                        width: z(200),
                                        fontSize: T.ui,
                                        paddingHorizontal: S.sm,
                                        paddingVertical: z(4),
                                        borderWidth: 0,
                                        backgroundColor: 'transparent',
                                        color: C().fg,
                                        placeholderColor: C().fg3,
                                    }}
                                />
                                <IconButton
                                    name="chevronLeft"
                                    label="Previous"
                                    onPress={() => find(true)}
                                />
                                <IconButton
                                    name="chevronRight"
                                    label="Next"
                                    onPress={() => find()}
                                />
                                <IconButton
                                    name="x"
                                    label="Close find"
                                    onPress={() => finding.set(false)}
                                />
                            </View>
                        </If>
                        <If when={picking() && hovered()}>
                            <View
                                style={{
                                    position: 'absolute',
                                    left: boxIn(hovered()!.box).x,
                                    top: boxIn(hovered()!.box).y,
                                    width: boxIn(hovered()!.box).width,
                                    height: boxIn(hovered()!.box).height,
                                    borderWidth: 2,
                                    borderColor: SEDGE,
                                    borderRadius: R.xs,
                                    backgroundColor: SEDGE_DIM,
                                }}
                            >
                                <Text
                                    style={{
                                        position: 'absolute',
                                        top: -z(20),
                                        left: -2,
                                        fontSize: T.meta,
                                        color: '#ffffff',
                                        backgroundColor: SEDGE,
                                        paddingHorizontal: z(5),
                                        borderRadius: R.xs,
                                        numberOfLines: 1,
                                    }}
                                >
                                    {hovered()!.selector || hovered()!.tag}
                                </Text>
                            </View>
                        </If>
                        <Each of={picks()} key={(p: Picked & { comment: string }) => p.selector}>
                            {(p, i) => (
                                <View
                                    style={{
                                        position: 'absolute',
                                        left: boxIn(p().box).x,
                                        top: boxIn(p().box).y,
                                        width: boxIn(p().box).width,
                                        height: boxIn(p().box).height,
                                        borderWidth: 2,
                                        borderColor: SEDGE,
                                        borderRadius: R.xs,
                                    }}
                                >
                                    <View
                                        style={{
                                            position: 'absolute',
                                            top: -z(10),
                                            left: -z(10),
                                            width: z(20),
                                            height: z(20),
                                            borderRadius: R.round(z(20)),
                                            backgroundColor: SEDGE,
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                        }}
                                    >
                                        <Text
                                            style={{
                                                fontSize: T.meta,
                                                fontWeight: '600',
                                                color: '#ffffff',
                                            }}
                                        >
                                            {String(i() + 1)}
                                        </Text>
                                    </View>
                                </View>
                            )}
                        </Each>
                    </If>
                </View>
                {/* What you picked, floating over the page's corner: the page keeps its size. */}
                <If when={picks().length}>
                    <View
                        style={{
                            position: 'absolute',
                            right: S.lg,
                            bottom: S.lg,
                            width: z(440),
                            maxHeight: '70%',
                            padding: S.md,
                            gap: S.sm,
                            borderRadius: R.lg,
                            borderWidth: 1,
                            borderColor: C().border,
                            backgroundColor: C().raised,
                            boxShadow: '0 16px 40px rgba(0,0,0,0.35)',
                        }}
                    >
                        <Each of={picks()} key={(p: Picked & { comment: string }) => p.selector}>
                            {(p, i) => (
                                <View
                                    style={{
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        gap: S.sm,
                                    }}
                                >
                                    <Text
                                        style={{
                                            width: z(18),
                                            fontSize: T.meta,
                                            fontWeight: '600',
                                            color: C().accent,
                                        }}
                                    >
                                        {String(i() + 1)}
                                    </Text>
                                    <View style={{ width: z(150), gap: z(1) }}>
                                        <Text
                                            style={{
                                                fontSize: T.meta,
                                                color: C().fg,
                                                numberOfLines: 1,
                                                textOverflow: 'ellipsis',
                                                fontFamily: 'monospace',
                                            }}
                                        >
                                            {p().selector || p().tag}
                                        </Text>
                                        <Text
                                            style={{
                                                fontSize: T.meta,
                                                color: C().fg3,
                                                numberOfLines: 1,
                                                textOverflow: 'ellipsis',
                                            }}
                                        >
                                            {p().text || p().tag}
                                        </Text>
                                    </View>
                                    <Input
                                        value={p().comment}
                                        placeholder="What about it? (optional)"
                                        onChange={({ value }) =>
                                            picks.set(
                                                picks().map((q, j) =>
                                                    j === i() ? { ...q, comment: value } : q,
                                                ),
                                            )
                                        }
                                        style={{
                                            flex: 1,
                                            fontSize: T.ui,
                                            paddingHorizontal: S.sm,
                                            paddingVertical: z(4),
                                            borderWidth: 1,
                                            borderColor: C().border,
                                            borderRadius: R.sm,
                                            backgroundColor: C().sunken,
                                            color: C().fg,
                                            placeholderColor: C().fg3,
                                        }}
                                    />
                                    <IconButton
                                        name="x"
                                        label="Remove this one"
                                        onPress={() =>
                                            picks.set(picks().filter((_, j) => j !== i()))
                                        }
                                    />
                                </View>
                            )}
                        </Each>
                        <View style={{ gap: S.sm }}>
                            <Input
                                value={overall()}
                                placeholder="What should sedge do with these?"
                                onChange={({ value }) => overall.set(value)}
                                onSubmit={() => void sendPicks()}
                                submitBehavior="submit"
                                style={{
                                    flex: 1,
                                    fontSize: T.ui,
                                    paddingHorizontal: S.sm,
                                    paddingVertical: z(5),
                                    borderWidth: 1,
                                    borderColor: C().border,
                                    borderRadius: R.sm,
                                    backgroundColor: C().sunken,
                                    color: C().fg,
                                    placeholderColor: C().fg3,
                                }}
                            />
                            <View
                                style={{
                                    flexDirection: 'row',
                                    justifyContent: 'flex-end',
                                    gap: S.sm,
                                }}
                            >
                                <Button
                                    label="Clear"
                                    onPress={() => (picks.set([]), overall.set(''))}
                                />
                                <Button
                                    label="Send to sedge"
                                    tone="primary"
                                    onPress={() => void sendPicks()}
                                />
                            </View>
                        </View>
                    </View>
                </If>
            </View>
        </View>
    );
}
