// A dashboard with the mouse, as the user uses it (dashboard-test-app.tsx: two tiles on a board):
// a tile goes where its header is dragged and the others make room; its corner resizes it, a
// column or a row at a time on the 48-column grid.
import { describe, expect, open, test } from 'nsh/test';

const desktop = { platform: 'macos', width: 1200, height: 800 } as const;

describe('a dashboard', () => {
    test('a narrow window shows every tile without changing the saved grid', async () => {
        const app = await open('../../dashboard-test-app.tsx', {
            platform: 'windows',
            width: 552,
            height: 480,
        });
        const first = app.layout('id:tile:todo')!;
        const second = app.layout('id:tile:prs')!;
        expect(first.x + first.width).toBeLessThanOrEqual(552);
        expect(second.width).toBeGreaterThan(490);
        expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
        await app.drag('id:tile-head:prs', { x: 70, y: -100 });
        expect(app.layout('id:tile:prs')!.y).toBe(second.y);
    });

    test('has square cells: a tile as many cells tall as it is wide is square', async () => {
        const app = await open('../../dashboard-test-app.tsx', desktop);
        // todo is 24 × 12 cells: twice as wide as tall, give or take the gaps between cells.
        const todo = app.layout('id:tile:todo')!;
        expect(Math.abs(todo.width - 2 * todo.height)).toBeLessThan(12);
    });

    test('moves a tile where its header is dragged, and keeps it there', async () => {
        const app = await open('../../dashboard-test-app.tsx', desktop);
        const before = app.layout('id:tile:prs')!;
        await app.drag('id:tile-head:prs', { x: 260, y: 0 });
        const after = app.layout('id:tile:prs')!;
        // Right by a few columns, snapped to the grid, the same height on the page.
        expect(after.x).toBeGreaterThan(before.x + 150);
        expect(Math.abs(after.y - before.y)).toBeLessThan(4);
    });

    test('drops a tile on the one beside it, and the two swap', async () => {
        const app = await open('../../dashboard-test-app.tsx', desktop);
        const todo = app.layout('id:tile:todo')!;
        const prs = app.layout('id:tile:prs')!;
        await app.drag('id:tile-head:prs', { x: todo.x - prs.x, y: 0 });
        const moved = app.layout('id:tile:prs')!;
        const swapped = app.layout('id:tile:todo')!;
        expect(Math.abs(moved.x - todo.x)).toBeLessThan(4);
        // The other one took its place beside it, in the same row, rather than going down.
        expect(Math.abs(swapped.y - moved.y)).toBeLessThan(4);
        expect(swapped.x).toBeGreaterThanOrEqual(moved.x + moved.width - 2);
    });

    test('resizes a tile from its corner, finely', async () => {
        const app = await open('../../dashboard-test-app.tsx', desktop);
        const before = app.layout('id:tile:prs')!;
        await app.drag('id:tile-corner:prs', { x: 180, y: 96 });
        const after = app.layout('id:tile:prs')!;
        expect(after.width).toBeGreaterThan(before.width + 120);
        expect(after.height).toBeGreaterThan(before.height + 60);
        expect(after.x).toBe(before.x);
    });
});
