import { describe, expect, it } from 'vitest';
import { ACCENTS, readAppearance } from '../src/appearance';
import { lightness } from '../src/backdrop-css';
import { themeCss } from '../src/app-page';
import { DARK, LIGHT } from '../src/tokens';

describe('desktop appearance', () => {
    it('restores every saved accent and keeps automatic light and dark switching', () => {
        for (const accent of Object.keys(ACCENTS)) {
            for (const scheme of ['system', 'light', 'dark']) {
                const saved = JSON.parse(JSON.stringify({ scheme, accent }));
                expect(readAppearance(saved)).toEqual({ scheme, accent });
            }
        }
    });

    it('keeps the other choice when a preference is missing or no longer recognised', () => {
        expect(readAppearance()).toEqual({ scheme: 'system', accent: 'sedge' });
        expect(readAppearance(JSON.parse('{"scheme":"light","accent":"constructor"}'))).toEqual({
            scheme: 'light',
            accent: 'sedge',
        });
        expect(readAppearance(JSON.parse('{"scheme":"night","accent":"violet"}'))).toEqual({
            scheme: 'system',
            accent: 'violet',
        });
    });

    it('keeps labels legible on every button color in both appearances', () => {
        function contrast(a: string, b: string) {
            const x = lightness(a) + 0.05;
            const y = lightness(b) + 0.05;
            expect(Math.max(x, y) / Math.min(x, y), a + ' on ' + b).toBeGreaterThanOrEqual(4.5);
        }
        for (const [scheme, palette] of [
            ['dark', DARK],
            ['light', LIGHT],
        ] as const) {
            expect(ACCENTS.sedge[scheme]).toBe(palette.accent);
            contrast(palette.accent, palette.tint);
            for (const pair of Object.values(ACCENTS)) {
                contrast(palette.onAccent, pair[scheme]);
                contrast(pair[scheme], palette.raised);
                contrast(pair[scheme], palette.bg);
            }
        }
    });

    it('uses the same readable default buttons inside custom apps as in the desktop shell', () => {
        for (const own of [false, true]) {
            const css = themeCss(own);
            for (const [selector, palette] of [
                [':root', DARK],
                [':root[data-theme="light"]', LIGHT],
            ] as const) {
                const vars = css.split(selector + ' {')[1]?.split('}')[0];
                expect(vars).toContain(`--sedge-accent: ${palette.accent};`);
                expect(vars).toContain(`--sedge-on-accent: ${palette.onAccent};`);
            }
        }
    });
});
