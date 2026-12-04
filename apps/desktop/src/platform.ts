// The words and key names for where the app runs: "this Mac" or "this PC", the menu bar or the
// notification area, ⌘N or Ctrl+N. Every user-facing string that names the platform comes from
// here (test/platform.test.ts fails on one that doesn't). No NSH imports, so the tests can run it.
import type { Os } from './paths';

export function platformWords(os: Os) {
    const mac = os === 'macos';
    const windows = os === 'windows';
    return {
        /** "Its chats stay on this Mac." */
        computer: mac ? 'this Mac' : windows ? 'this PC' : 'this computer',
        /** "This Mac", as a heading. */
        Computer: mac ? 'This Mac' : windows ? 'This PC' : 'This computer',
        /** Where the app's icon stays with no window open: "it stays in the menu bar". */
        tray: mac ? 'the menu bar' : windows ? 'the notification area' : 'the system tray',
        /** Where the app's icon shows. */
        iconPlaces: mac
            ? 'In the Dock and the menu bar. Mono suits a menu bar that changes with the wallpaper.'
            : windows
              ? 'In the taskbar and the notification area. Mono suits a taskbar that follows the light or dark theme.'
              : 'In the dock or taskbar and the system tray. Mono suits a panel that follows the theme.',
        /** The file manager, for "Show in …". */
        fileManager: mac ? 'Finder' : windows ? 'File Explorer' : 'the file manager',
        /** Return or Enter, as the keyboard says. */
        enter: mac ? '↩' : 'Enter',
        /** The composer's hint. */
        sendHint: mac ? '↩ send · ⇧↩ new line' : 'Enter send · Shift+Enter new line',
    };
}

const MAC_SYMBOLS: Record<string, string> = { mod: '⌘', cmd: '⌘', ctrl: '⌃', alt: '⌥', shift: '⇧' };
const OTHER_NAMES: Record<string, string> = {
    mod: 'Ctrl',
    cmd: 'Win',
    ctrl: 'Ctrl',
    alt: 'Alt',
    shift: 'Shift',
};
const KEYS: Record<string, [mac: string, other: string]> = {
    enter: ['↩', 'Enter'],
    escape: ['esc', 'Esc'],
    backspace: ['⌫', 'Backspace'],
    plus: ['+', '+'],
    '=': ['+', '+'],
    minus: ['−', '−'],
};

/**
 * A keystroke (`mod+shift+n`, as keymap.bind takes it) as the platform writes it: `⇧⌘N` on a
 * Mac, `Ctrl+Shift+N` elsewhere.
 */
export function keyLabel(keystroke: string, os: Os): string {
    const parts = keystroke.toLowerCase().split('+').filter(Boolean);
    const key = parts.pop() ?? '';
    const mac = os === 'macos';
    const name = KEYS[key]?.[mac ? 0 : 1] ?? key.toUpperCase();
    if (mac) {
        // Apple's order: ⌃ ⌥ ⇧ ⌘.
        const order = ['ctrl', 'alt', 'shift', 'mod', 'cmd'];
        const mods = order.filter((m) => parts.includes(m)).map((m) => MAC_SYMBOLS[m]);
        return `${mods.join('')}${name}`;
    }
    const order = ['mod', 'ctrl', 'cmd', 'alt', 'shift'];
    const mods = [...new Set(order.filter((m) => parts.includes(m)).map((m) => OTHER_NAMES[m]))];
    return [...mods, name].join('+');
}

/**
 * What opens a page or file with the system's default app. Never through a shell: to Windows' `cmd` an
 * `&` ends the command, so a sign-in page opened without most of its address ("invalid request").
 */
export const openCommand = (os: Os, target: string): [string, ...string[]] =>
    os === 'macos'
        ? ['open', target]
        : os === 'windows'
          ? ['rundll32', 'url.dll,FileProtocolHandler', target]
          : ['xdg-open', target];
