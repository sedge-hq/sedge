// What the terminal panel's page looks like and where a new shell starts: kept apart from the
// panel (terminal-panel.tsx) so they can be tested without a window.
import { DARK, LIGHT, SEDGE } from './tokens';

/** Nerd Fonts, by family, the symbols-only ones first; the Mono ones keep icons one cell wide. */
export const NERD_FONTS = [
    'Symbols Nerd Font Mono',
    'Symbols Nerd Font',
    ...[
        'JetBrainsMono',
        'MesloLGS',
        'MesloLGM',
        'Hack',
        'FiraCode',
        'CaskaydiaCove',
        'Iosevka',
        'SauceCodePro',
        'UbuntuMono',
        'EnvyCodeR',
        'MonaspiceNe',
        'GeistMono',
        'ZedMono',
    ].map((font) => `${font} Nerd Font Mono`),
    'MesloLGS NF',
];

/**
 * The fonts a terminal uses. The terminal rounds a cell's width up to a whole pixel, so a font
 * whose letters are just over one (SF Mono's 8.04 at 13 points) gets a gap after each: Menlo first,
 * whose 7.83 rounds to 8. "SF Mono" by name doesn't load in a web view at all.
 */
export const TERMINAL_FONT = [
    'Menlo',
    // The icons `eza --icons`, `lsd` and prompts draw (Nerd Fonts' symbols, in Unicode's private
    // area) come from whichever Nerd Font you have: each character falls back along this list.
    ...NERD_FONTS.map((family) => `'${family}'`),
    'ui-monospace',
    "'Cascadia Mono'",
    'Consolas',
    "'DejaVu Sans Mono'",
    "'Liberation Mono'",
    'monospace',
].join(', ');

/** The text size at a zoom: 13 points at 100 %. */
export const terminalSize = (zoom: number) => Math.round(13 * zoom);

/** The terminal's colours in the app's appearance: its background and text, and ANSI colours that read on it. */
export function terminalTheme(dark: boolean) {
    const ui = dark ? DARK : LIGHT;
    const ansi = dark
        ? {
              black: '#2a2a2e',
              red: '#ff6b6b',
              green: '#6fd08c',
              yellow: '#e8c46a',
              blue: '#6aa8ff',
              magenta: '#c792ea',
              cyan: '#5fd1d6',
              white: '#d6d6dc',
              brightBlack: '#6c6c74',
              brightRed: '#ff8f8f',
              brightGreen: '#8fe3a8',
              brightYellow: '#f2d68c',
              brightBlue: '#8fbfff',
              brightMagenta: '#dbb0f5',
              brightCyan: '#86e3e7',
              brightWhite: '#ffffff',
          }
        : {
              black: '#1d1d1f',
              red: '#c4302b',
              green: '#1a7a37',
              yellow: '#9a6a00',
              blue: '#1f5fc4',
              magenta: '#8a3fb0',
              cyan: '#0f7c86',
              white: '#8e8e96',
              brightBlack: '#5c5c64',
              brightRed: '#e0483f',
              brightGreen: '#2ea152',
              brightYellow: '#b58300',
              brightBlue: '#2f74e0',
              brightMagenta: '#a352cc',
              brightCyan: '#14939f',
              brightWhite: '#3a3a40',
          };
    return {
        background: ui.bg,
        foreground: ui.fg,
        cursor: SEDGE,
        cursorAccent: ui.bg,
        selectionBackground: dark ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.16)',
        ...ansi,
    };
}

/** The page: the terminal filling it, on the app's background, running `script` (a module). */
export function terminalHtml(script: string, background: string) {
    // `</script` can't appear in the script's text, or the page would end there.
    const safe = script.replaceAll('</script', '<\\/script');
    return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<style>
html, body { margin: 0; height: 100%; overflow: hidden; background: ${background}; }
#terminal { position: absolute; inset: 4px 8px 8px 10px; }
/* The terminal takes typing through an editable element and draws its own cursor: WebKit's caret
   for that element would be a line the height of the terminal. */
#terminal, #terminal * { caret-color: transparent; outline: none; }
</style></head>
<body><div id="terminal"></div><script type="module">${safe}</script></body></html>`;
}

/** Where a new shell starts: the project of the chat in front, else your home folder. */
export const terminalFolder = (project: string | null, home: string) => project || home || null;

/** A folder as a tab names it: your home as ~, else its last part. */
export function folderLabel(folder: string, home = '') {
    const trimmed = folder.replace(/^file:\/\/[^/]*/, '').replace(/[/\\]+$/, '');
    if (home && trimmed === home.replace(/[/\\]+$/, '')) return '~';
    return trimmed.split(/[/\\]/).filter(Boolean).at(-1) ?? (trimmed || '/');
}

/**
 * A tab's name, as Ghostty's would be without the shell's own long titles: a program running in it
 * by its title (`claude`, `vim`), else the folder its shell is in now (`cwd`, which Ghostty's shell
 * integration reports at each prompt, so it changes the moment you cd), else what the shell called
 * itself (the web view's terminal, which has neither), else the folder it started in.
 */
export function terminalName(
    title: string,
    folder: string | null,
    home = '',
    cwd: string | null = null,
    running: string | null = null,
) {
    const short = (text: string) => (text.length > 40 ? `${text.slice(0, 39)}…` : text);
    if (running?.trim()) return short(running.trim());
    if (cwd) return folderLabel(cwd, home);
    const named = title.trim();
    if (named) return short(named);
    if (!folder) return 'Terminal';
    return folderLabel(folder, home);
}

/** The lowest and highest the terminal panel goes, in points at 100 %. */
export const TERMINAL_MIN = 120;
export const TERMINAL_MAX = 900;
/** Its height when it first opens. */
export const TERMINAL_HEIGHT = 280;

/** The height its top edge was dragged to: dragging up (a negative `dy`) makes it taller. */
export const terminalHeight = (start: number, dy: number, scale: number) =>
    Math.round(Math.min(TERMINAL_MAX, Math.max(TERMINAL_MIN, start - dy / scale)));

/** The cursor a terminal draws. */
export type TerminalCursor = 'block' | 'bar' | 'underline';

/**
 * The app's part of Ghostty's config (macOS, where Ghostty draws the terminal): its colours, text
 * size and cursor. Your own Ghostty config is read after it, so what you set there wins. The font
 * is Ghostty's own, with the Nerd Font symbols built in.
 */
export function ghosttyConfig(look: {
    dark: boolean;
    zoom: number;
    cursor: TerminalCursor;
    blink: boolean;
}) {
    const theme = terminalTheme(look.dark);
    const order = [
        'black',
        'red',
        'green',
        'yellow',
        'blue',
        'magenta',
        'cyan',
        'white',
        'brightBlack',
        'brightRed',
        'brightGreen',
        'brightYellow',
        'brightBlue',
        'brightMagenta',
        'brightCyan',
        'brightWhite',
    ] as const;
    return [
        `font-size = ${terminalSize(look.zoom)}`,
        `background = ${theme.background}`,
        `foreground = ${theme.foreground}`,
        `cursor-color = ${theme.cursor}`,
        // Ghostty takes solid colours only: a selection a step off the background.
        `selection-background = ${look.dark ? '#3a3a42' : '#d4d4dc'}`,
        ...order.map((name, i) => `palette = ${i}=${theme[name]}`),
        `cursor-style = ${look.cursor}`,
        `cursor-style-blink = ${look.blink}`,
        'window-padding-x = 10',
        'window-padding-y = 4,8',
        'confirm-close-surface = false',
        '',
    ].join('\n');
}
