// The terminal panel (Ctrl+`): shells under whatever's open, as an editor has them. On macOS, when
// the app was built with libghostty, Ghostty itself draws each terminal (sedge-native's `Ghostty`):
// a native view of its own laid over a placeholder here, which says where to draw. Elsewhere each
// is a shell in a pseudo-terminal (sedge-native's `Pty`) drawn by libghostty's terminal in a web
// view (terminal/page.ts, bundled in terminal.gen.ts). Hiding the panel keeps them: their shells
// go on, scrollback and all. Closing a terminal's tab ends its shell.
//
// The page and the app talk in JSON messages. From the page: `loaded`, `ready` (its size, once the
// terminal is up: the shell starts then, at that size), `in` (typed keys), `size`, `title`, `copy`,
// `open` (a link), `focused`. To the page: `look` (colours and font), `out` (the shell's output),
// `focus`.
import { cleanup, Clipboard, colorScheme, effect, signal, Text, View, WebView } from 'nsh';
import type { Signal, ViewRef, WebViewRef } from 'nsh';
import process from 'process';
import { Ghostty, Pty } from 'sedge-native';
import { config } from './config';
import { holding } from './drag';
import { Icon } from './glyphs';
import { bindKeys } from './keys';
import { prefs, setPref } from './prefs';
import { project } from './projects';
import { openExternal } from './run';
import { TERMINAL_JS } from './terminal.gen';
import {
    ghosttyConfig,
    TERMINAL_FONT,
    TERMINAL_HEIGHT,
    terminalFolder,
    terminalHeight,
    terminalHtml,
    terminalName,
    terminalSize,
    terminalTheme,
} from './terminal-look';
import { C, R, S, SEDGE, T, z, zoom } from './theme';
import { tip } from './ui';
import { webKit, WebKitHelp } from './webkit-help';

type Term = {
    key: number;
    folder: string | null;
    html: string;
    title: Signal<string>;
    /** The folder its shell is in now, as Ghostty's shell integration reports it. */
    cwd: Signal<string | null>;
    /** The title of a program running in it (Ghostty): null at the shell's prompt. */
    running: Signal<string | null>;
    ended: Signal<boolean>;
    pty: number | null;
    /** Its Ghostty surface (macOS with Ghostty), once open. */
    ghost: number | null;
    view: WebViewRef | null;
    loaded: boolean;
    /** Messages for the page before it has loaded. */
    waiting: string[];
};

/** Whether Ghostty draws the terminals (macOS, built with libghostty). */
const native = Ghostty.available();

const terms = signal<Term[]>([]);
/** Something the app draws over everything (⌘K, a sheet): Ghostty's views hide under it. */
export const terminalCovered = signal(false);
const active = signal<number | null>(null);
/** Whether the panel shows. */
export const terminalOpen = signal(false);
/** A terminal has the keyboard: the app's own keys that a shell uses go to the shell. */
const focused = signal(false);
let keys = 0;

/** What a shell gets on top of the app's environment: a terminal that says what it can do. */
function shellEnv() {
    // A dev build's sedge home and agent folder, so `sedge` in its terminal is the one the app
    // runs on; not its HOME, which is a throwaway one.
    const sedge = Object.entries(config.env).filter(([name]) => name !== 'HOME');
    return [
        'TERM=xterm-256color',
        'COLORTERM=truecolor',
        'TERM_PROGRAM=sedge',
        ...sedge.map(([name, value]) => `${name}=${value}`),
    ];
}

/** What a Ghostty terminal gets on top of your login environment (Ghostty sets TERM itself). */
const ghosttyEnv = () => shellEnv().filter((pair) => !/^(TERM|COLORTERM)=/.test(pair));

const ghostLook = () =>
    ghosttyConfig({
        dark: colorScheme() === 'dark',
        zoom: zoom(),
        cursor: prefs().terminalCursor ?? 'block',
        blink: prefs().terminalBlink ?? true,
    });

const look = () => ({
    k: 'look',
    theme: terminalTheme(colorScheme() === 'dark'),
    font: TERMINAL_FONT,
    size: terminalSize(zoom()),
    cursor: prefs().terminalCursor ?? 'block',
    blink: prefs().terminalBlink ?? true,
});

function post(term: Term, message: Record<string, unknown>) {
    const data = JSON.stringify(message);
    if (term.view && term.loaded) term.view.postMessage(data);
    else term.waiting.push(data);
}

/** Opens a new terminal in the front chat's project (or your home folder) and shows it. */
/** Your home as your account has it: a dev build's HOME is a throwaway one. */
const home = () => Pty.home() ?? config.home;
/** Where a terminal opened now starts: the project of the chat in front, else your home. */
const here = () => terminalFolder(project(), home());

export function newTerminal(folder: string | null = here()) {
    const term: Term = {
        key: ++keys,
        folder,
        html: terminalHtml(TERMINAL_JS, terminalTheme(colorScheme() === 'dark').background),
        title: signal(''),
        cwd: signal<string | null>(null),
        running: signal<string | null>(null),
        ended: signal(false),
        pty: null,
        ghost: null,
        view: null,
        loaded: false,
        waiting: [],
    };
    terms.set([...terms(), term]);
    active.set(term.key);
    terminalOpen.set(true);
    if (native) openGhost(term);
    else void webKit.check();
}

function openGhost(term: Term) {
    listen();
    Ghostty.open(term.folder, ghosttyEnv(), ghostLook(), null).then(
        (id) => {
            // Closed before it opened.
            if (!terms().includes(term)) return void Ghostty.close(id);
            term.ghost = id;
            shown.set({ ...shown() });
        },
        (error: unknown) => {
            console.error(`terminal: Ghostty didn't open one: ${String(error)}`);
            closeTerminal(term.key);
        },
    );
}

/**
 * A shell retitles its terminal around every command (`ls`, then `~` again): a title shows once it
 * has lasted a moment, so a quick command doesn't make the tabs jump.
 */
const titleTimers = new Map<number, ReturnType<typeof setTimeout>>();
function settleTitle(term: Term, title: string) {
    clearTimeout(titleTimers.get(term.key));
    titleTimers.set(
        term.key,
        setTimeout(() => {
            titleTimers.delete(term.key);
            term.title.set(title);
        }, 400),
    );
}

/** Ghostty's surfaces by id, and what happens in them. */
const byGhost = (id: number) => terms().find((t) => t.ghost === id);
let listening = false;
function listen() {
    if (listening) return;
    listening = true;
    void (async () => {
        for (;;) {
            const raw = await Ghostty.nextEvent().catch(() => null);
            if (raw === null) return;
            const e = JSON.parse(raw) as {
                k: string;
                id: number;
                title?: string;
                pwd?: string;
                program?: string | null;
                on?: boolean;
            };
            const term = byGhost(e.id);
            if (!term) continue;
            // A title a program sets names the tab while it runs (Claude Code, vim); the shell's own,
            // at its prompt, doesn't: the folder does.
            if (e.k === 'title') term.running.set(e.program ? e.title?.trim() || e.program : null);
            // Back at the prompt: the folder its shell is in, at once.
            if (e.k === 'pwd' && e.pwd) (term.cwd.set(e.pwd), term.running.set(null));
            if (e.k === 'idle') term.running.set(null);
            // `exit` (or the shell ending any other way) closes its tab.
            if (e.k === 'exited') closeTerminal(term.key);
            if (e.k === 'focused') focused.set(e.on === true);
        }
    })();
}

/** Bumped when a surface opens, so the placeholders place it. */
const shown = signal<Record<string, never>>({});

/** Ends a terminal's shell and closes its tab; the panel closes with the last one. */
export function closeTerminal(key: number) {
    const term = terms().find((t) => t.key === key);
    if (!term) return;
    if (term.pty !== null && !term.ended()) Pty.kill(term.pty);
    if (term.ghost !== null) void Ghostty.close(term.ghost);
    const left = terms().filter((t) => t !== term);
    terms.set(left);
    if (active() === key) active.set(left.at(-1)?.key ?? null);
    if (left.length === 0) terminalOpen.set(false);
}

let toggledAt = 0;
/** Ctrl+`: shows the panel (with a terminal in it) or hides it. */
export function toggleTerminal() {
    // The menu's shortcut and the key binding can both see one press: it counts once.
    const now = Date.now();
    if (now - toggledAt < 200) return;
    toggledAt = now;
    if (terminalOpen()) return terminalOpen.set(false);
    // The terminal of where you are: the one in front if it started there, else one that did,
    // else a new one there.
    const folder = here();
    const term =
        terms().find((t) => t.key === active() && t.folder === folder) ??
        terms().findLast((t) => t.folder === folder);
    if (!term) return newTerminal(folder);
    active.set(term.key);
    terminalOpen.set(true);
    focusTerm(term);
}

function focusTerm(term: Term) {
    if (term.ghost !== null) void Ghostty.focus(term.ghost);
    else post(term, { k: 'focus' });
}

/** DEV: types `text` into the terminal in front, as its keys would. */
export function typeInTerminal(text: string) {
    const term = terms().find((t) => t.key === active());
    if (term?.ghost != null) void Ghostty.typeText(term.ghost, text);
    else if (term && live(term)) Pty.write(term.pty!, text);
}

/** DEV: runs `script` in the page of the terminal in front and logs what it gives back. */
export async function evalInTerminal(script: string) {
    const term = terms().find((t) => t.key === active());
    if (term?.ghost != null) {
        // Ghostty draws it: what it shows, as text.
        const name = terminalName(term.title(), term.folder, home(), term.cwd(), term.running());
        return console.log(
            `terminal eval: [${name}] ${JSON.stringify(await Ghostty.text(term.ghost))}`,
        );
    }
    const result = await term?.view?.evaluate(script).catch((e: unknown) => ({ value: String(e) }));
    console.log(`terminal eval: ${JSON.stringify(result?.value ?? null)}`);
}

/** DEV: presses keys in the terminal in front through the input method (Ghostty, macOS). */
export async function pressInTerminal(keys: Array<[number, string, string, number]>) {
    const term = terms().find((t) => t.key === active());
    if (term?.ghost == null) return;
    for (const [code, chars, raw, flags] of keys)
        await Ghostty.press(term.ghost, code, chars, raw, flags);
}

/** Ends every shell: the app is quitting. */
export function endTerminals() {
    for (const term of terms()) {
        if (term.pty !== null && !term.ended()) Pty.kill(term.pty);
        if (term.ghost !== null) void Ghostty.close(term.ghost);
    }
}

function start(term: Term, cols: number, rows: number) {
    if (term.pty !== null) return;
    const [program, ...args] = Pty.shell();
    try {
        term.pty = Pty.open(program!, args, term.folder, shellEnv(), cols, rows);
    } catch (error) {
        const why = error instanceof Error ? error.message : String(error);
        post(term, { k: 'out', d: `\x1b[31mThe shell didn't start: ${why}\x1b[0m\r\n` });
        term.ended.set(true);
        return;
    }
    const pty = term.pty;
    void (async () => {
        for (;;) {
            const text = await Pty.read(pty).catch(() => null);
            if (text === null) break;
            post(term, { k: 'out', d: text });
        }
        await Pty.wait(pty).catch(() => null);
        term.ended.set(true);
        // `exit` (or the shell ending any other way) closes its tab, as in an editor's terminal.
        closeTerminal(term.key);
    })();
}

const isLink = (url: string) => /^(https?:|mailto:)/i.test(url);

/** What the page says (terminal/page.ts). */
type FromPage =
    | { k: 'loaded' }
    | { k: 'ready' | 'size'; cols: number; rows: number }
    | { k: 'in'; d: string }
    | { k: 'title'; title: string }
    | { k: 'copy'; text: string }
    | { k: 'open'; url: string }
    | { k: 'focused'; on: boolean };

const live = (term: Term) => term.pty !== null && !term.ended();

function onMessage(term: Term, data: string) {
    const m = JSON.parse(data) as FromPage;
    switch (m.k) {
        case 'loaded':
            term.loaded = true;
            term.view?.postMessage(JSON.stringify(look()));
            for (const waiting of term.waiting.splice(0)) term.view?.postMessage(waiting);
            return;
        case 'ready':
            return start(term, m.cols, m.rows);
        case 'in':
            if (live(term)) Pty.write(term.pty!, m.d);
            return;
        case 'size':
            if (live(term)) Pty.resize(term.pty!, m.cols, m.rows);
            return;
        case 'title':
            return settleTitle(term, typeof m.title === 'string' ? m.title : '');
        case 'copy':
            if (typeof m.text === 'string') void Clipboard.writeText(m.text);
            return;
        case 'open':
            if (typeof m.url === 'string' && isLink(m.url)) void openExternal(m.url);
            return;
        case 'focused':
            return focused.set(m.on === true);
    }
}

// Ghostty's terminals follow the appearance, zoom and cursor setting too.
let lastLook = '';
effect(() => {
    if (!native) return;
    const now = ghostLook();
    if (now === lastLook) return;
    const first = lastLook === '';
    lastLook = now;
    if (!first) void Ghostty.configure(now);
});

// Colours and size follow the app's appearance and zoom.
effect(() => {
    const now = look();
    for (const term of terms()) if (term.loaded) term.view?.postMessage(JSON.stringify(now));
});

// While a terminal has the keyboard, Escape and the app's Control shortcuts (Windows, Linux) are
// the shell's: Escape leaves vim's insert mode, Ctrl+W deletes a word, Ctrl+K cuts a line.
// Ctrl+Tab and Ctrl+` stay the app's.
const SHELL_KEYS = [
    'escape',
    ...(process.platform === 'macos'
        ? []
        : [
              'mod+,',
              'mod+n',
              'mod+shift+n',
              'mod+k',
              'mod+t',
              'mod+w',
              'mod+shift+w',
              'mod+[',
              'mod+]',
              'mod+\\',
              'mod+=',
              'mod+shift+=',
              'mod+minus',
              'mod+0',
              ...Array.from({ length: 9 }, (_, i) => `mod+${i + 1}`),
          ]),
];
effect(() => {
    if (!focused() || !terminalOpen()) return;
    const release = bindKeys(Object.fromEntries(SHELL_KEYS.map((k) => [k, () => undefined])), {
        when: 'always',
        passThrough: true,
    });
    return release;
});

function TermTab(props: { term: Term }) {
    const hovered = signal(false);
    const on = () => active() === props.term.key;
    return (
        <View
            role="tab"
            accessibilityLabel={terminalName(
                props.term.title(),
                props.term.folder,
                home(),
                props.term.cwd(),
            )}
            onPress={() => {
                active.set(props.term.key);
                focusTerm(props.term);
            }}
            onMouseEnter={() => hovered.set(true)}
            onMouseLeave={() => hovered.set(false)}
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.xs,
                maxWidth: z(220),
                paddingLeft: S.sm,
                paddingRight: z(4),
                height: z(24),
                borderRadius: R.sm,
                backgroundColor: on() ? C().selected : hovered() ? C().hover : 'transparent',
            }}
        >
            <Icon name="terminal" size={13} color={on() ? C().fg : C().fg3} />
            <Text
                style={{
                    fontSize: T.meta,
                    color: props.term.ended() ? C().fg3 : on() ? C().fg : C().fg2,
                    numberOfLines: 1,
                    textOverflow: 'ellipsis',
                    flexShrink: 1,
                }}
            >
                {terminalName(
                    props.term.title(),
                    props.term.folder,
                    home(),
                    props.term.cwd(),
                    props.term.running(),
                )}
            </Text>
            <View
                role="button"
                accessibilityLabel="Close terminal"
                tooltip={tip('Close terminal')}
                onPress={() => closeTerminal(props.term.key)}
                style={{
                    width: z(18),
                    height: z(18),
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderRadius: R.xs,
                    opacity: hovered() || on() ? 1 : 0,
                }}
                hoverStyle={{ backgroundColor: C().hover }}
            >
                <Icon name="x" size={11} />
            </View>
        </View>
    );
}

/**
 * Where Ghostty draws a terminal: a placeholder whose place in the window its native view is put
 * on. NSH says when the placeholder's own frame changes, not when the panel moves with the window
 * or the sidebar, so while it shows it is measured again a few times a second (a move is sent only
 * when there is one).
 */
function GhostSlot(props: { term: Term }) {
    let ref: ViewRef | undefined;
    let at = '';
    const visible = () => terminalOpen() && active() === props.term.key && !terminalCovered();
    const sync = async () => {
        const id = props.term.ghost;
        if (id === null || !ref) return;
        if (!visible()) {
            if (at !== 'hidden') void Ghostty.show(id, false);
            at = 'hidden';
            return;
        }
        const m = await ref.measure();
        if (!m || m.bounds.size.width < 1 || m.bounds.size.height < 1) return;
        const { x, y } = m.pagePosition;
        const { width, height } = m.bounds.size;
        const now = `${x},${y},${width},${height}`;
        if (now === at) return;
        const appearing = at === '' || at === 'hidden';
        at = now;
        await Ghostty.place(id, x, y, width, height);
        if (appearing) {
            await Ghostty.show(id, true);
            // Showing it (the panel opening, its tab chosen) gives it the keyboard.
            await Ghostty.focus(id);
        }
    };
    effect(() => {
        visible();
        shown();
        void sync();
    });
    const timer = setInterval(() => void sync(), 250);
    cleanup(() => {
        clearInterval(timer);
        if (props.term.ghost !== null) void Ghostty.show(props.term.ghost, false);
    });
    return (
        <View
            ref={(r) => (ref = r)}
            onLayout={() => void sync()}
            accessibilityLabel="Terminal"
            style={{ flex: 1, display: active() === props.term.key ? 'flex' : 'none' }}
        />
    );
}

function BarButton(props: { icon: 'plus' | 'chevronDown'; label: string; onPress: () => void }) {
    return (
        <View
            role="button"
            accessibilityLabel={props.label}
            tooltip={tip(props.label)}
            onPress={props.onPress}
            hoverStyle={{ backgroundColor: C().hover }}
            style={{
                width: z(24),
                height: z(24),
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: R.sm,
            }}
        >
            <Icon name={props.icon} size={14} />
        </View>
    );
}

/** The panel, under the screen; it stays mounted once a terminal is open, so hiding loses nothing. */
export function TerminalPanel() {
    const dragging = signal<number | null>(null);
    const hovered = signal(false);
    const saved = () => prefs().terminalHeight ?? TERMINAL_HEIGHT;
    const height = () => dragging() ?? saved();
    let from = 0;
    const edge = holding({
        grant: () => {
            from = saved();
            dragging.set(from);
        },
        move: (_dx, dy) => dragging.set(terminalHeight(from, dy, zoom())),
        release: (_dx, dy) => {
            const end = terminalHeight(from, dy, zoom());
            dragging.set(null);
            setPref('terminalHeight', end);
        },
    });
    return (
        <If when={terms().length > 0}>
            <View
                testID="terminal-panel"
                style={{
                    // Setting `display` makes a row, as in CSS: the tabs go above the terminal.
                    display: terminalOpen() ? 'flex' : 'none',
                    flexDirection: 'column',
                    height: z(height()),
                    flexShrink: 0,
                    borderTopWidth: 1,
                    borderColor: C().border,
                    backgroundColor: C().bg,
                }}
            >
                <View
                    style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: z(2),
                        paddingHorizontal: S.sm,
                        paddingTop: z(6),
                    }}
                >
                    <View
                        role="tablist"
                        style={{
                            flexDirection: 'row',
                            gap: z(2),
                            flexShrink: 1,
                            overflow: 'hidden',
                        }}
                    >
                        <Each of={terms()} key={(t: Term) => t.key}>
                            {(term) => <TermTab term={term()} />}
                        </Each>
                    </View>
                    <BarButton icon="plus" label="New terminal" onPress={() => newTerminal()} />
                    <View style={{ flex: 1 }} />
                    <BarButton
                        icon="chevronDown"
                        label="Hide terminal (Ctrl+`)"
                        onPress={() => terminalOpen.set(false)}
                    />
                </View>
                <View style={{ flex: 1 }}>
                    <If when={!native && webKit.blocked()}>
                        <WebKitHelp />
                    </If>
                    <If when={native || webKit.ready()}>
                        <Each of={terms()} key={(t: Term) => t.key}>
                            {(item) => {
                                const term = item();
                                if (native) return <GhostSlot term={term} />;
                                return (
                                    <WebView
                                        ref={(r) => (term.view = r)}
                                        html={term.html}
                                        incognito
                                        allowNavigation={[]}
                                        zoomable={false}
                                        scrollable={false}
                                        accessibilityLabel="Terminal"
                                        style={{
                                            flex: 1,
                                            backgroundColor: 'transparent',
                                            // The terminal shows its own cursor: no ring around it.
                                            outlineStyle: 'none',
                                            display: active() === term.key ? 'flex' : 'none',
                                        }}
                                        onMessage={(e) => onMessage(term, e.data)}
                                    />
                                );
                            }}
                        </Each>
                    </If>
                </View>
                {/* The edge to drag: wider than the line it shows, so it's easy to catch. */}
                <View
                    {...edge.panHandlers}
                    tooltip={tip('Drag to resize')}
                    onMouseEnter={() => hovered.set(true)}
                    onMouseLeave={() => hovered.set(false)}
                    style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        top: -z(4),
                        height: z(8),
                        cursor: 'ns-resize',
                        justifyContent: 'center',
                    }}
                >
                    <If when={hovered() || dragging() !== null}>
                        <View style={{ height: 2, width: '100%', backgroundColor: SEDGE }} />
                    </If>
                </View>
            </View>
        </If>
    );
}
