import { describe, expect, it } from 'vitest';
import { endedAs, LINES, shellCommand, shownOutput } from '../src/command-output';

describe('a shell command in the chat', () => {
    it('shows the end of a long output and says how much is above it', () => {
        const output = `${Array.from({ length: LINES + 5 }, (_, i) => `line ${i + 1}`).join('\n')}\n`;
        const short = shownOutput(output, false);
        expect(short.hidden).toBe(5);
        expect(short.text.split('\n')[0]).toBe('line 6');
        expect(short.text.endsWith(`line ${LINES + 5}`)).toBe(true);
        expect(shownOutput(output, true)).toEqual({ text: output.trimEnd(), hidden: 0 });
    });

    it('keeps the first line’s indent, which columns line up with', () => {
        expect(shownOutput('   2 a\n  10 b\n', false).text).toBe('   2 a\n  10 b');
    });

    it('says how it ended only when that isn’t well', () => {
        expect(endedAs({ state: 'ok', exitCode: 0 })).toBe(null);
        expect(endedAs({ state: 'error', exitCode: 127 })).toBe('exit 127');
        expect(endedAs({ state: 'error', stopped: true })).toBe('stopped');
    });

    it('runs !! without the second ! (a shell’s "not"), kept from the model', () => {
        expect(shellCommand('!!ls')).toEqual({ command: 'ls', unseen: true });
        expect(shellCommand('! git status')).toEqual({ command: 'git status', unseen: false });
        expect(shellCommand('wow!')).toBe(null);
    });
});
