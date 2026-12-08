import { describe, expect, it } from 'vitest';
import { DASHBOARD_COLUMNS } from '../../../packages/core/src/apps';
import {
    addTile,
    type Cell,
    COLUMNS,
    MAX_ROWS,
    moveTile,
    removeTile,
    resizeTile,
    rowsOf,
} from '../src/dashboard-grid';

const overlapping = (tiles: Cell[]) =>
    tiles.some((a, i) =>
        tiles.some(
            (b, j) =>
                i !== j && a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y,
        ),
    );

// Two tiles side by side across the top, a wide one under them.
const board: Cell[] = [
    { app: 'issues', x: 0, y: 0, w: 24, h: 12 },
    { app: 'deploys', x: 24, y: 0, w: 24, h: 12 },
    { app: 'todo', x: 0, y: 12, w: 48, h: 16 },
];

describe('a dashboard grid', () => {
    it('is 48 columns wide, as the daemon has it, so tiles can take a third, a quarter or a sixth of a row', () => {
        expect(COLUMNS).toBe(DASHBOARD_COLUMNS);
        expect(COLUMNS).toBe(48);
        const thirds = addTile(addTile(addTile([], 'a', 16, 6), 'b', 16, 6), 'c', 16, 6);
        expect(thirds.map((t) => [t.x, t.y])).toEqual([
            [0, 0],
            [16, 0],
            [32, 0],
        ]);
        const sixths = Array.from({ length: 6 }).reduce<Cell[]>(
            (t, _, i) => addTile(t, `s${i}`, 8, 8),
            [],
        );
        expect(sixths.every((t) => t.y === 0)).toBe(true);
    });

    it('puts a new tile in the first place it fits', () => {
        expect(addTile(board.slice(0, 1), 'chart', 24, 12)[1]).toEqual({
            app: 'chart',
            x: 24,
            y: 0,
            w: 24,
            h: 12,
        });
        // A full board: it goes below everything.
        expect(addTile(board, 'chart', 6, 4)[3]).toMatchObject({ x: 0, y: 28 });
    });

    it('moves a tile where it is dropped, and the ones there make room', () => {
        const moved = moveTile(board, 2, 0, 0);
        expect(moved[2]).toMatchObject({ x: 0, y: 0, w: 48 });
        expect(overlapping(moved)).toBe(false);
        expect(moved[0]).toMatchObject({ x: 0, y: 16 });
        expect(moved[1]).toMatchObject({ x: 24, y: 16 });
    });

    it('swaps two tiles side by side when one is dropped onto the other, whatever their widths', () => {
        // A wide departure board and a narrower clock beside it: drop the board onto the clock.
        const row: Cell[] = [
            { app: 'board', x: 0, y: 0, w: 32, h: 16 },
            { app: 'clock', x: 32, y: 0, w: 16, h: 16 },
            { app: 'notes', x: 0, y: 16, w: 48, h: 8 },
        ];
        const swapped = moveTile(row, 0, 24, 0);
        expect(swapped[1]).toMatchObject({ x: 0, y: 0 });
        expect(swapped[0]).toMatchObject({ x: 16, y: 0 });
        expect(swapped[2]).toMatchObject({ x: 0, y: 16 });
        expect(overlapping(swapped)).toBe(false);
    });

    it('swaps tiles in different rows when each fits in the other place, and makes room when not', () => {
        const four: Cell[] = [
            { app: 'a', x: 0, y: 0, w: 24, h: 12 },
            { app: 'b', x: 24, y: 0, w: 24, h: 12 },
            { app: 'c', x: 0, y: 12, w: 24, h: 12 },
            { app: 'd', x: 24, y: 12, w: 24, h: 12 },
        ];
        const traded = moveTile(four, 0, 24, 12);
        expect(traded[0]).toMatchObject({ x: 24, y: 12 });
        expect(traded[3]).toMatchObject({ x: 0, y: 0 });
        expect(traded[1]).toMatchObject({ x: 24, y: 0 });
        expect(overlapping(traded)).toBe(false);
        // A full-width tile can't take a half-width one's place without covering its neighbour:
        // it's dropped there and the others move down instead.
        const pushed = moveTile(board, 0, 12, 16);
        expect(pushed[0]).toMatchObject({ x: 12, y: 16 });
        expect(overlapping(pushed)).toBe(false);
    });

    it('moves a tile by one column, as finely as the grid goes', () => {
        const nudged = moveTile([{ app: 'a', x: 0, y: 0, w: 3, h: 3 }], 0, 1, 0);
        expect(nudged[0]).toMatchObject({ x: 1, y: 0 });
    });

    it('keeps a tile on the grid however far it is dragged', () => {
        const moved = moveTile(board, 0, 180, -6);
        expect(moved[0]).toMatchObject({ x: 24, y: 0 });
        expect(overlapping(moved)).toBe(false);
    });

    it('grows a tile and pushes what it now covers down, then closes gaps', () => {
        const grown = resizeTile(board, 0, 24, 20);
        expect(grown[0]).toMatchObject({ x: 0, y: 0, w: 24, h: 20 });
        expect(grown[2]).toMatchObject({ y: 20 });
        expect(grown[1]).toMatchObject({ x: 24, y: 0 });
        expect(overlapping(grown)).toBe(false);
        expect(rowsOf(grown)).toBe(36);
        // At most the width of the grid and MAX_ROWS tall, at least one cell.
        expect(resizeTile(board, 0, 99, 0)[0]).toMatchObject({ w: 48, h: 1 });
        expect(resizeTile(board, 0, 1, 999)[0]).toMatchObject({ h: MAX_ROWS });
    });

    it('closes the gap a removed tile leaves', () => {
        const left = removeTile(board, 0);
        expect(left).toHaveLength(2);
        // todo is as wide as the grid: it can't rise past deploys, so it stays under it.
        expect(left[1]).toMatchObject({ app: 'todo', y: 12 });
        expect(overlapping(left)).toBe(false);
        expect(removeTile(removeTile(board, 0), 0)[0]).toMatchObject({ app: 'todo', y: 0 });
    });
});
