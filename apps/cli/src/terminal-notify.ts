import type { NotificationSettings } from '@sedge-hq/core';
import type { Notice } from '@sedge-hq/protocol';

/**
 * Whether the TUI sends a notice to the terminal as a notification: it's worth one, nothing else
 * pops it up (no OS notification from the daemon, no desktop app), and `notifications.terminal`
 * isn't off.
 */
export const wantsTerminal = (
    notice: Pick<Notice, 'alert' | 'popup'>,
    settings: NotificationSettings | undefined,
) => notice.alert && notice.popup === 'none' && settings?.terminal !== false;

/**
 * Text fit for an escape sequence: control characters (BEL and ESC, which would end it early and
 * hand the rest to the terminal as sequences of its own) become spaces, whitespace collapses, and
 * anything past `max` characters is cut.
 */
const flat = (text: string, max: number) => {
    let out = '';
    for (const char of text) {
        const code = char.codePointAt(0)!;
        out += code < 0x20 || (code >= 0x7f && code < 0xa0) ? ' ' : char;
    }
    const chars = Array.from(out.replace(/\s+/g, ' ').trim());
    return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
};

/** Terminals whose convention is OSC 777 (`notify;title;body`): foot, urxvt and VTE's. */
const usesOsc777 = (env: NodeJS.ProcessEnv) =>
    /^(foot|rxvt)/.test(env.TERM ?? '') || env.VTE_VERSION !== undefined;

/**
 * A terminal notification: OSC 9 (iTerm2, Ghostty, WezTerm, Kitty), or OSC 777 where that's the
 * convention, wrapped for tmux to pass through. It moves no cursor and draws nothing, so it can be
 * written between the TUI's frames.
 */
export const terminalNotification = (
    notice: { readonly title: string; readonly body: string },
    env: NodeJS.ProcessEnv = process.env,
) => {
    const title = flat(notice.title, 64) || 'sedge';
    const body = flat(notice.body, 200);
    let sequence: string;
    if (usesOsc777(env)) {
        sequence = `\x1b]777;notify;${title.replaceAll(';', ',')};${body}\x07`;
    } else {
        // `9;4;…` and other numbers after OSC 9 mean progress to some terminals: never start with one.
        const text = body ? `${title}: ${body}` : title;
        sequence = `\x1b]9;${/^\d/.test(text) ? `sedge: ${text}` : text}\x07`;
    }
    return env.TMUX ? `\x1bPtmux;${sequence.replaceAll('\x1b', '\x1b\x1b')}\x1b\\` : sequence;
};
