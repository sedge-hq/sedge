import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { webDark, webLight } from '../web-theme';

function luminance(hex: string) {
    return [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
        const c = parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16) / 255;
        return sum + weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    }, 0);
}

describe('the website and manual in both appearances', () => {
    it.each([
        ['@theme', webLight],
        ['.dark', webDark],
    ] as const)('uses desktop colors and keeps text legible in %s', async (selector, colors) => {
        const css = await readFile(join(import.meta.dirname, 'app/global.css'), 'utf8');
        const rules = css.split(selector + ' {')[1]?.split('}')[0] ?? '';
        const fields = Object.fromEntries(
            Array.from(
                rules.matchAll(/--color-fd-([\w-]+):\s*(#[0-9a-f]{6});/g),
                ([, name, value]) => [name, value],
            ),
        );
        expect(fields).toMatchObject({
            background: colors.background,
            foreground: colors.foreground,
            card: colors.card,
            muted: colors.card,
            secondary: colors.card,
            border: colors.border,
            accent: colors.tint,
            ring: colors.primary,
            'card-foreground': colors.foreground,
            'muted-foreground': colors.muted,
            primary: colors.primary,
            'primary-foreground': colors.onPrimary,
        });
        const contrast = (a: string, b: string) => {
            const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
            expect((high + 0.05) / (low + 0.05), a + ' on ' + b).toBeGreaterThanOrEqual(4.5);
        };
        for (const bg of [colors.background, colors.card, colors.tint]) {
            contrast(colors.foreground, bg);
            contrast(colors.muted, bg);
            contrast(colors.primary, bg);
        }
        contrast(colors.onPrimary, colors.primary);
    });
});
