// Sedge's browser: the Chromium sedge drives (agent-browser, run by the daemon; see daemon/browser.ts),
// live. Its screen streams over a local WebSocket as pictures; your clicks, scrolling and typing go
// back to it, so you watch what sedge does and take over when you want to (to sign in, say). It's
// one browser: what you do here, sedge sees, and the other way round. "Open in a window" shows the
// same session as a Chrome window of its own, for what a picture can't do (copy and paste, files).
import { cleanup, Image, signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import { showToast } from '../chatmeta';
import { daemon, failure } from '../store';
import { C, R, S, T, z } from '../theme';
import { Button, Header, IconButton, Muted } from '../ui';

type Status = { installed: boolean; connected: boolean; port?: number };

const frame = signal<{ src: string; width: number; height: number } | null>(null);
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
            if (message.type === 'url' && message.url) url.set(message.url);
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
    cleanup(() => {
        ended = true;
        socket?.close();
    });

    /** A point in the pane, as a point of the page (the picture is fitted into the pane). */
    const toPage = (x: number, y: number) => {
        const f = frame();
        if (!f) return null;
        const scale = Math.min(size().width / f.width, size().height / f.height);
        const left = (size().width - f.width * scale) / 2;
        const top = (size().height - f.height * scale) / 2;
        const px = (x - left) / scale;
        const py = (y - top) / scale;
        if (px < 0 || py < 0 || px > f.width || py > f.height) return null;
        return { x: Math.round(px), y: Math.round(py) };
    };

    const mouse = (eventType: string, x: number, y: number, button?: string, clickCount = 1) => {
        const at = toPage(x, y);
        if (!at) return;
        send({ type: 'input_mouse', eventType, ...at, button: button ?? 'none', clickCount });
    };

    const start = async () => {
        await go(typed() || 'https://www.google.com');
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
                    name="retry"
                    label="Reload"
                    onPress={() => void command(['reload'], 'Reloading…')}
                />
                <Input
                    value={typed() || url()}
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
                <If when={busy()}>
                    <Muted>{busy()}</Muted>
                </If>
            </View>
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
                    send({ type: 'input_keyboard', eventType: 'keyUp', key: e.key, code: e.code })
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
                            <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                                {status() === null
                                    ? 'Looking for the browser…'
                                    : 'The browser is closed'}
                            </Text>
                            <Muted>
                                Sedge opens it when it needs to browse. You can open a page
                                yourself: type an address above, or start on a search.
                            </Muted>
                            <Button
                                label="Open the browser"
                                tone="primary"
                                onPress={() => void start()}
                            />
                            <Muted>
                                The first time, sedge uses a Chrome, Edge, Brave or Chromium on this
                                computer, or downloads Chrome for Testing (about 150 MB). Its own
                                profile: your browser and its logins stay out of it.
                            </Muted>
                        </View>
                    }
                >
                    <Image src={frame()!.src} style={{ flex: 1, objectFit: 'contain' }} />
                </If>
            </View>
        </View>
    );
}
