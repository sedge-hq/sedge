// The terminal panel's page: libghostty's terminal (ghostty-web, its VT core as WebAssembly) drawing
// one shell. The shell runs in the app (sedge-native's `Pty`); this page only draws and types, and
// talks with the app as `window.nsh.postMessage(JSON)` out and `message` events in
// (src/terminal-panel.tsx says what each one is). Bundled into src/terminal.gen.ts by
// scripts/terminal.ts.
import { FitAddon, init, Terminal, type ITheme } from 'ghostty-web';

type FromApp =
    | { k: 'out'; d: string }
    | {
          k: 'look';
          theme: ITheme;
          font: string;
          size: number;
          cursor: 'block' | 'bar' | 'underline';
          blink: boolean;
      }
    | { k: 'focus' };

declare global {
    interface Window {
        nsh: { postMessage(data: string): void };
        /** The terminal, for the app's dev checks: what it shows, read from its buffer. */
        terminalText?: () => string;
        /** Its cursor and colours, for the same checks. */
        terminalLook?: () => { cursor: string; blink: boolean; background?: string };
    }
}

const post = (message: Record<string, unknown>) => window.nsh.postMessage(JSON.stringify(message));
const isMac = /Mac/.test(navigator.platform);

// Links (⌘-click, Ctrl-click) open in your browser, through the app: the page can't navigate.
window.open = (url?: string | URL) => {
    if (url) post({ k: 'open', url: String(url) });
    return null;
};

await init();
const host = document.getElementById('terminal')!;
let term: Terminal | null = null;
const early: FromApp[] = [];

function start(look: Extract<FromApp, { k: 'look' }>) {
    const t = new Terminal({
        cursorBlink: look.blink,
        cursorStyle: look.cursor,
        fontFamily: look.font,
        fontSize: look.size,
        theme: look.theme,
        scrollback: 10_000,
    });
    const fit = new FitAddon();
    t.loadAddon(fit);
    t.open(host);
    // A hidden panel has no size: the shell keeps the one it had.
    const refit = () => host.clientWidth > 0 && host.clientHeight > 0 && fit.fit();
    refit();
    new ResizeObserver(refit).observe(host);
    // Copy goes through the app's clipboard: the page has none of its own.
    t.attachCustomKeyEventHandler((e) => {
        const copy = isMac
            ? e.metaKey && e.code === 'KeyC'
            : e.ctrlKey && e.shiftKey && e.code === 'KeyC';
        if (e.type === 'keydown' && copy && t.hasSelection()) {
            post({ k: 'copy', text: t.getSelection() });
            return true;
        }
        return false;
    });
    t.onData((d) => post({ k: 'in', d }));
    t.onResize(({ cols, rows }) => post({ k: 'size', cols, rows }));
    t.onTitleChange((title) => post({ k: 'title', title }));
    term = t;
    window.terminalText = () => {
        const lines: string[] = [];
        const buffer = t.buffer.active;
        for (let y = 0; y < buffer.length; y++)
            lines.push(buffer.getLine(y)?.translateToString(true) ?? '');
        return lines.join('\n').trimEnd();
    };
    window.terminalLook = () => ({
        cursor: t.options.cursorStyle,
        blink: t.options.cursorBlink,
        background: t.options.theme.background,
    });
    post({ k: 'ready', cols: t.cols, rows: t.rows });
    t.focus();
}

function handle(message: FromApp) {
    if (!term) {
        if (message.k === 'look') return start(message);
        early.push(message);
        return;
    }
    switch (message.k) {
        case 'out':
            return term.write(message.d);
        case 'look':
            document.body.style.background = message.theme.background ?? '';
            if (JSON.stringify(term.options.theme) !== JSON.stringify(message.theme)) {
                // ghostty-web 0.4 keeps a theme set after open() from its renderer: hand it over
                // ourselves, and redraw every line in the new colours (light ↔ dark).
                const inner = term as unknown as {
                    renderer?: { setTheme(theme: ITheme): void };
                    handleFontChange?: () => void;
                };
                inner.renderer?.setTheme(message.theme);
                Object.assign(term.options, { theme: message.theme });
                inner.handleFontChange?.();
            }
            term.options.fontFamily = message.font;
            term.options.fontSize = message.size;
            term.options.cursorStyle = message.cursor;
            term.options.cursorBlink = message.blink;
            return;
        case 'focus':
            return term.focus();
    }
}

window.addEventListener('message', (event: MessageEvent<string>) => {
    handle(JSON.parse(event.data) as FromApp);
    if (term) for (const m of early.splice(0)) handle(m);
});
// The app lets Escape and its other keys through to the shell while you're typing here.
window.addEventListener('focus', () => post({ k: 'focused', on: true }));
window.addEventListener('blur', () => post({ k: 'focused', on: false }));
post({ k: 'loaded' });
