import { describe, expect, it } from 'vitest';
import { GHOSTTY_WEB_VERSION } from '../../../packages/core/src/pins';
import { TERMINAL_JS } from '../src/terminal.gen';
import {
    ghosttyConfig,
    TERMINAL_MAX,
    TERMINAL_MIN,
    terminalFolder,
    terminalHeight,
    terminalHtml,
    terminalName,
    terminalTheme,
} from '../src/terminal-look';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** WCAG's contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string) {
    const lum = (hex: string) => {
        const [r, g, bl] = [1, 3, 5].map((i) => {
            const c = parseInt(hex.slice(i, i + 2), 16) / 255;
            return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
    };
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi! + 0.05) / (lo! + 0.05);
}

describe('the terminal page', () => {
    it('runs the whole bundle, even where the script itself says </script', () => {
        const html = terminalHtml('const s = "</script><b>"; run(s);', '#161618');
        // One script element, ending where the page ends: the text inside didn't close it early.
        expect(html.match(/<\/script>/g)).toHaveLength(1);
        expect(html.indexOf('run(s)')).toBeLessThan(html.indexOf('</script>'));
        expect(html).toContain('background: #161618');
    });

    it('carries libghostty with it, since the web view loads nothing', async () => {
        expect(TERMINAL_JS).toContain('data:application/wasm;base64,');
        expect(TERMINAL_JS).not.toMatch(/fetch\(["']\.?\/?ghostty-vt\.wasm/);
        const gen = await readFile(join(import.meta.dirname, '../src/terminal.gen.ts'), 'utf8');
        expect(gen.split('\n')[0]).toContain(`ghostty-web ${GHOSTTY_WEB_VERSION}`);
    });
});

describe('the terminal’s colours', () => {
    for (const dark of [true, false]) {
        const theme = terminalTheme(dark);
        const name = dark ? 'dark' : 'light';
        it(`keep text readable on the ${name} background`, () => {
            expect(contrast(theme.foreground, theme.background)).toBeGreaterThan(12);
            // The colours programs print in (ls, git, test runners): readable, not just there.
            for (const colour of ['red', 'green', 'yellow', 'blue', 'magenta', 'cyan'] as const)
                expect(contrast(theme[colour], theme.background), colour).toBeGreaterThan(4.5);
        });
    }
});

describe('a new terminal', () => {
    it('starts in the project of the chat in front, else in your home folder', () => {
        expect(terminalFolder('/Users/me/code/site', '/Users/me')).toBe('/Users/me/code/site');
        expect(terminalFolder(null, '/Users/me')).toBe('/Users/me');
        expect(terminalFolder(null, '')).toBeNull();
    });

    it('is named by its shell’s title, else by its folder', () => {
        expect(terminalName('vim notes.md', '/Users/me')).toBe('vim notes.md');
        expect(terminalName('  ', '/Users/me/code/site')).toBe('site');
        expect(terminalName('', 'C:\\Users\\me\\code\\api')).toBe('api');
        expect(terminalName('', null)).toBe('Terminal');
        expect(terminalName('x'.repeat(80), null)).toHaveLength(40);
        // Home is ~ from the start, as the shell will title it: the tab doesn't change name.
        expect(terminalName('', '/Users/me', '/Users/me')).toBe('~');
        expect(terminalName('', '/Users/me/', '/Users/me')).toBe('~');
        expect(terminalName('', '/Users/me/code/site', '/Users/me')).toBe('site');
    });

    it('is named by the folder its shell is in now, whatever the shell titles it', () => {
        // After `cd 2026/hushos`: the folder, not the title zsh gives it.
        expect(
            terminalName('…/2026/hushos', '/Users/me', '/Users/me', '/Users/me/2026/hushos'),
        ).toBe('hushos');
        expect(terminalName('ls', '/Users/me/code', '/Users/me', '/Users/me')).toBe('~');
        expect(
            terminalName('', null, '/Users/me', 'file://mac.local/Users/me/.sedge/workspace/mail'),
        ).toBe('mail');
        expect(terminalName('', null, '/Users/me', '/')).toBe('/');
    });

    it('is named by a program running in it, by the title it sets, until the prompt is back', () => {
        expect(terminalName('', null, '/Users/me', '/Users/me', '✳ Claude Code')).toBe(
            '✳ Claude Code',
        );
        expect(terminalName('', null, '/Users/me', '/Users/me/site', 'vim')).toBe('vim');
        expect(terminalName('', null, '/Users/me', '/Users/me/site', null)).toBe('site');
    });
});

describe('the terminal panel’s height', () => {
    it('grows as its top edge is dragged up, within its bounds', () => {
        expect(terminalHeight(280, -100, 1)).toBe(380);
        expect(terminalHeight(280, 50, 1)).toBe(230);
        // At 200 % zoom a drag moves it half as far in 100 % points.
        expect(terminalHeight(280, -100, 2)).toBe(330);
        expect(terminalHeight(280, 10_000, 1)).toBe(TERMINAL_MIN);
        expect(terminalHeight(280, -10_000, 1)).toBe(TERMINAL_MAX);
    });
});

describe('what Ghostty is told (macOS)', () => {
    const parse = (text: string) =>
        text
            .split('\n')
            .filter(Boolean)
            .map((line) => line.split(' = ') as [string, string]);

    it('carries the cursor setting, the appearance and the zoom', () => {
        const lines = parse(ghosttyConfig({ dark: true, zoom: 1.25, cursor: 'bar', blink: false }));
        const value = (key: string) => lines.find(([k]) => k === key)?.[1];
        expect(value('cursor-style')).toBe('bar');
        expect(value('cursor-style-blink')).toBe('false');
        expect(value('font-size')).toBe('16');
        expect(value('background')).toBe(terminalTheme(true).background);
        expect(
            parse(ghosttyConfig({ dark: false, zoom: 1, cursor: 'block', blink: true })).find(
                ([k]) => k === 'background',
            )?.[1],
        ).toBe(terminalTheme(false).background);
    });

    it('gives all sixteen colours, each once, as Ghostty reads them', () => {
        const palette = parse(ghosttyConfig({ dark: true, zoom: 1, cursor: 'block', blink: true }))
            .filter(([k]) => k === 'palette')
            .map(([, v]) => v);
        expect(palette.map((v) => Number(v.split('=')[0]))).toEqual([...Array(16).keys()]);
        for (const v of palette) expect(v).toMatch(/^\d+=#[0-9a-f]{6}$/);
    });

    it('is only key = value lines, which a bad one would break for the rest', () => {
        for (const line of ghosttyConfig({ dark: true, zoom: 1, cursor: 'underline', blink: true })
            .split('\n')
            .filter(Boolean))
            expect(line).toMatch(/^[a-z-]+ = \S.*$/);
    });
});
