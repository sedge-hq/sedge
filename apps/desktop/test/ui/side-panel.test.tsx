// A side panel with the mouse (side-panel-test-app.tsx): its left edge drags it wider or
// narrower, what's beside it gives way, and it never runs off the window.
import { describe, expect, open, test } from 'nsh/test';

const desktop = { platform: 'macos', width: 1200, height: 800 } as const;

describe('a side panel', () => {
    test('widens when its left edge is dragged left, and what is beside it gives way', async () => {
        const app = await open('../../side-panel-test-app.tsx', desktop);
        const before = app.layout('id:panel:test')!;
        await app.drag('id:panel-edge:test', { x: -120, y: 0 });
        const after = app.layout('id:panel:test')!;
        const content = app.layout('id:content')!;
        expect(after.width).toBeGreaterThan(before.width + 100);
        // Still flush with the window's right edge, and nothing under it.
        expect(Math.abs(after.x + after.width - 1200)).toBeLessThan(2);
        expect(content.x + content.width).toBeLessThanOrEqual(after.x + 1);
    });

    test('narrows when dragged right, down to a width that still reads', async () => {
        const app = await open('../../side-panel-test-app.tsx', desktop);
        await app.drag('id:panel-edge:test', { x: 600, y: 0 });
        expect(app.layout('id:panel:test')!.width).toBeGreaterThanOrEqual(279);
        expect(app.layout('id:panel:test')!.width).toBeLessThan(300);
    });
});
