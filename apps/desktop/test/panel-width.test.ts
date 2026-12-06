import { describe, expect, it } from 'vitest';
import { PANEL_MAX, PANEL_MIN, panelWidth } from '../src/panel-width';

describe("a side panel's width", () => {
    it('follows its left edge: dragged left it widens, right it narrows', () => {
        expect(panelWidth(380, -100, 1)).toBe(480);
        expect(panelWidth(380, 60, 1)).toBe(320);
    });

    it('is kept at 100 %, so it stays the same size at any zoom', () => {
        // At 125 %, 125 points on screen are 100 at 100 %.
        expect(panelWidth(380, -125, 1.25)).toBe(480);
    });

    it("stops where it's still usable, however far it's dragged", () => {
        expect(panelWidth(380, 5000, 1)).toBe(PANEL_MIN);
        expect(panelWidth(380, -5000, 1)).toBe(PANEL_MAX);
    });
});
