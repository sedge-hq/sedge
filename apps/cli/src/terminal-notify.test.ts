import { describe, expect, it } from 'vitest';
import { terminalNotification, wantsTerminal } from './terminal-notify';

describe('a terminal notification', () => {
    it('is OSC 9 for most terminals', () => {
        expect(
            terminalNotification(
                { title: 'Timer finished', body: 'water the plants' },
                { TERM: 'xterm-ghostty' },
            ),
        ).toBe('\x1b]9;Timer finished: water the plants\x07');
    });

    it('is OSC 777 where that’s the convention, with no stray field separators in the title', () => {
        expect(
            terminalNotification(
                { title: 'a;b', body: 'c;d' },
                { TERM: 'foot', VTE_VERSION: '7600' },
            ),
        ).toBe('\x1b]777;notify;a,b;c;d\x07');
    });

    it('can’t end early: control characters in the text never reach the terminal', () => {
        const sequence = terminalNotification(
            { title: 'hi\x07\x1b[2J', body: 'there\x1b]0;owned\x07\nnext' },
            {},
        );
        // One ESC to start, one BEL to end, nothing in between.
        expect(sequence.split('\x1b')).toHaveLength(2);
        expect(sequence.split('\x07')).toHaveLength(2);
        expect(sequence.endsWith('\x07')).toBe(true);
        expect(sequence).toBe('\x1b]9;hi [2J: there ]0;owned next\x07');
    });

    it('never starts with a number, which some terminals read as progress', () => {
        expect(terminalNotification({ title: '4 tasks done', body: '' }, {})).toBe(
            '\x1b]9;sedge: 4 tasks done\x07',
        );
    });

    it('is wrapped for tmux to pass through', () => {
        expect(
            terminalNotification({ title: 't', body: 'b' }, { TMUX: '/tmp/tmux-1/default' }),
        ).toBe('\x1bPtmux;\x1b\x1b]9;t: b\x07\x1b\\');
    });
});

describe('whether the TUI sends one', () => {
    it('does for what nothing else pops up, unless notifications.terminal is off', () => {
        expect(wantsTerminal({ alert: true, popup: 'none' }, undefined)).toBe(true);
        expect(wantsTerminal({ alert: true, popup: 'none' }, { terminal: false })).toBe(false);
        // The daemon showed it, or the desktop app does: not twice.
        expect(wantsTerminal({ alert: true, popup: 'system' }, {})).toBe(false);
        expect(wantsTerminal({ alert: true, popup: 'app' }, {})).toBe(false);
        // Not worth one (a delivered message, a kind turned off).
        expect(wantsTerminal({ alert: false, popup: 'none' }, {})).toBe(false);
    });
});
