// Keystrokes the platform keeps for itself. NSH's keymap.bind throws on one (Command+Q, Command+H,
// Command+M, Control+Command+F on macOS; Control+Q, Alt+F4, F11 on Windows and Linux), and a
// throw while the app starts takes its window with it. No NSH imports, so the tests can run it.
import type { Os } from './paths';

const MODIFIERS = ['cmd', 'ctrl', 'alt', 'shift'] as const;
const ALIASES: Record<string, string> = {
    cmdorctrl: 'mod',
    command: 'cmd',
    meta: 'cmd',
    super: 'cmd',
    win: 'cmd',
    control: 'ctrl',
    option: 'alt',
    opt: 'alt',
};

/** A keystroke as it lands on `os`: aliases resolved, `mod` made Command or Control, modifiers in one order. */
export function normalize(keystroke: string, os: Os): string {
    const parts = keystroke
        .toLowerCase()
        .split('+')
        .filter(Boolean)
        .map((p) => ALIASES[p] ?? p)
        .map((p) => (p === 'mod' ? (os === 'macos' ? 'cmd' : 'ctrl') : p));
    const mods = MODIFIERS.filter((m) => parts.includes(m));
    const keys = parts.filter((p) => !(MODIFIERS as readonly string[]).includes(p));
    return [...mods, ...keys].join('+');
}

const RESERVED: Record<'apple' | 'other', string[]> = {
    apple: ['cmd+q', 'cmd+h', 'cmd+m', 'cmd+ctrl+f'],
    other: ['ctrl+q', 'alt+f4', 'f11'],
};

/** Whether `os` keeps `keystroke` (so binding it throws). */
export const isReserved = (keystroke: string, os: Os) =>
    RESERVED[os === 'macos' || os === 'ios' ? 'apple' : 'other'].includes(normalize(keystroke, os));

/** `bindings` without the keystrokes `os` keeps, and the ones left out. */
export function splitReserved<T>(bindings: Record<string, T>, os: Os) {
    const allowed: Record<string, T> = {};
    const refused: string[] = [];
    for (const [keystroke, handler] of Object.entries(bindings))
        if (isReserved(keystroke, os)) refused.push(keystroke);
        else allowed[keystroke] = handler;
    return { allowed, refused };
}

/** Keys that move through a list: held down, they keep going, as in any list. */
const MOVES = new Set(['up', 'down', 'pageup', 'pagedown']);

/** Whether holding `keystroke` fires it again and again (NSH's default is once per press). */
export const repeats = (keystroke: string) => MOVES.has(keystroke.toLowerCase());
