import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { keyLabel, platformWords } from '../src/platform';

const here = join(import.meta.dirname, '..');

describe('the words for where the app runs', () => {
    it('says this Mac, this PC or this computer', () => {
        expect(platformWords('macos').computer).toBe('this Mac');
        expect(platformWords('windows').computer).toBe('this PC');
        expect(platformWords('linux').computer).toBe('this computer');
    });

    it('names the tray as each system does', () => {
        expect(platformWords('macos').tray).toBe('the menu bar');
        expect(platformWords('windows').tray).toBe('the notification area');
        expect(platformWords('windows').iconPlaces).not.toMatch(/Dock|menu bar/);
    });

    it('writes shortcuts as each system does', () => {
        expect(keyLabel('mod+n', 'macos')).toBe('⌘N');
        expect(keyLabel('mod+n', 'windows')).toBe('Ctrl+N');
        expect(keyLabel('mod+shift+n', 'macos')).toBe('⇧⌘N');
        expect(keyLabel('mod+shift+n', 'windows')).toBe('Ctrl+Shift+N');
        expect(keyLabel('mod+,', 'linux')).toBe('Ctrl+,');
        expect(keyLabel('mod+enter', 'windows')).toBe('Ctrl+Enter');
        expect(keyLabel('mod+\\', 'windows')).toBe('Ctrl+\\');
        expect(platformWords('windows').sendHint).toBe('Enter send · Shift+Enter new line');
    });
});

describe("the app's own text", () => {
    it('names no Mac-only thing outside src/platform.ts', async () => {
        const files = [
            'App.tsx',
            ...(await readdir(join(here, 'src'), { recursive: true }))
                .filter((f) => /\.tsx?$/.test(f) && !f.endsWith('platform.ts'))
                .map((f) => join('src', f)),
        ];
        const found: string[] = [];
        for (const file of files) {
            const lines = (await Bun.file(join(here, file)).text()).split('\n');
            lines.forEach((line, i) => {
                const code = line.trim();
                // Comments, and search keywords (which may name any system's words), aside.
                if (/^(\/\/|\*|\/\*)/.test(code) || /keywords:/.test(code)) return;
                if (/this Mac|This Mac|menu bar|⌘|\bFinder\b|the Dock|macOS starts/.test(code))
                    found.push(`${file}:${i + 1}: ${code}`);
            });
        }
        expect(found).toEqual([]);
    });
});
