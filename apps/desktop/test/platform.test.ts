import { describe, expect, it } from 'vitest';
import { keyLabel, openCommand, platformWords } from '../src/platform';
import { READING, sources } from './sources';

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
        expect(platformWords('windows').enter).toBe('Enter');
        expect(platformWords('macos').enter).toBe('↩');
    });
});

describe('opening a page', () => {
    it('hands over the whole address, and never to a shell that would cut it at &', () => {
        const url = 'https://example.com/authorize?code=true&client_id=1&scope=a+b';
        for (const os of ['macos', 'windows', 'linux'] as const) {
            const [command, ...args] = openCommand(os, url);
            expect(args.at(-1)).toBe(url);
            expect(command).not.toMatch(/^(cmd|powershell|sh)/);
        }
    });
});

describe("the app's own text", { timeout: READING }, () => {
    it('names no Mac-only thing outside src/platform.ts', async () => {
        const found: string[] = [];
        for (const { file, text } of await sources()) {
            if (file.endsWith('platform.ts')) continue;
            const lines = text.split('\n');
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
