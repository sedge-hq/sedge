import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isReserved, splitReserved } from '../src/chords';

const here = join(import.meta.dirname, '..');

describe('keystrokes the platform keeps', () => {
    it('keeps the quit key on every desktop', () => {
        expect(isReserved('mod+q', 'windows')).toBe(true);
        expect(isReserved('mod+q', 'linux')).toBe(true);
        expect(isReserved('mod+q', 'macos')).toBe(true);
        expect(isReserved('Ctrl+Q', 'windows')).toBe(true);
    });

    it('knows each platform’s own', () => {
        expect(isReserved('alt+f4', 'windows')).toBe(true);
        expect(isReserved('f11', 'linux')).toBe(true);
        expect(isReserved('mod+h', 'macos')).toBe(true);
        expect(isReserved('ctrl+cmd+f', 'macos')).toBe(true);
        expect(isReserved('mod+h', 'windows')).toBe(false);
        expect(isReserved('cmd+q', 'windows')).toBe(false);
    });

    it('leaves the reserved ones out of a set of bindings and keeps the rest', () => {
        const noop = () => undefined;
        const { allowed, refused } = splitReserved({ 'mod+n': noop, 'mod+q': noop }, 'windows');
        expect(Object.keys(allowed)).toEqual(['mod+n']);
        expect(refused).toEqual(['mod+q']);
    });
});

describe("the app's own shortcuts", () => {
    it('never use a keystroke any desktop keeps', async () => {
        const files = [
            'App.tsx',
            ...(await readdir(join(here, 'src'), { recursive: true }))
                .filter((f) => /\.tsx?$/.test(f))
                .map((f) => join('src', f)),
        ].filter((f) => !f.endsWith('chords.ts'));
        const used: string[] = [];
        for (const file of files) {
            const text = await Bun.file(join(here, file)).text();
            // Menu shortcuts and binding keys: 'mod+k', "ctrl+shift+p", 'f11', 'alt+f4'.
            for (const m of text.matchAll(
                /['"`]((?:(?:mod|cmd|ctrl|alt|shift|cmdorctrl|control|command|option)\+)+[^'"`\s$]+|f\d{1,2})['"`]/gi,
            ))
                used.push(`${file}: ${m[1]}`);
        }
        expect(used.length).toBeGreaterThan(10);
        const reserved = used.filter((u) => {
            const key = u.slice(u.indexOf(': ') + 2);
            return ['windows', 'linux', 'macos'].some((os) => isReserved(key, os));
        });
        expect(reserved).toEqual([]);
    });
});
