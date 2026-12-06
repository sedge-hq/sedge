// A dashboard's grid as plain data: tiles in square cells, 24 columns wide and as many rows as they
// need.
// Moving or resizing one keeps it where it's put and makes room: what it now overlaps moves down,
// and everything then floats up into the gaps, so the board stays tight. No NSH imports: tested.

export interface Cell {
    readonly app: string;
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

export const COLUMNS = 24;
/** The tallest a tile can be, in rows. */
export const MAX_ROWS = 96;
/** A new tile's size: a third of the width, three quarters as tall. */
export const DEFAULT_SIZE = { w: 8, h: 6 };

const overlaps = (a: Cell, b: Cell) =>
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

const clamp = (cell: Cell): Cell => {
    const w = Math.max(1, Math.min(COLUMNS, Math.round(cell.w)));
    const h = Math.max(1, Math.min(MAX_ROWS, Math.round(cell.h)));
    return {
        ...cell,
        w,
        h,
        x: Math.max(0, Math.min(COLUMNS - w, Math.round(cell.x))),
        y: Math.max(0, Math.round(cell.y)),
    };
};

/**
 * The tiles with `fixed` (index `at`) where it is: the others it overlaps go down below it, those
 * go down past what they then overlap, and then every tile but the fixed one floats up as far as
 * it can.
 */
const settle = (tiles: ReadonlyArray<Cell>, at: number): Cell[] => {
    const fixed = tiles[at]!;
    // Placed in reading order, the fixed one first: each other tile goes down until it's clear.
    const order = tiles
        .map((cell, i) => ({ cell, i }))
        .filter(({ i }) => i !== at)
        .sort((a, b) => a.cell.y - b.cell.y || a.cell.x - b.cell.x);
    const placed: Array<{ cell: Cell; i: number }> = [{ cell: fixed, i: at }];
    for (const { cell, i } of order) {
        let y = cell.y;
        while (placed.some((p) => overlaps(p.cell, { ...cell, y }))) y++;
        placed.push({ cell: { ...cell, y }, i });
    }
    // Float up: each one, top first, as high as nothing above stops it (the fixed one stays).
    const floated = [...placed].sort((a, b) => a.cell.y - b.cell.y || a.cell.x - b.cell.x);
    const done: Array<{ cell: Cell; i: number }> = [];
    for (const p of floated) {
        if (p.i === at) {
            done.push(p);
            continue;
        }
        let y = p.cell.y;
        while (
            y > 0 &&
            !done
                .concat(placed.filter((q) => q.i === at))
                .some((q) => q.i !== p.i && overlaps(q.cell, { ...p.cell, y: y - 1 }))
        )
            y--;
        done.push({ cell: { ...p.cell, y }, i: p.i });
    }
    const out: Cell[] = [];
    for (const { cell, i } of done) out[i] = cell;
    return out;
};

/** Moves tile `at` to cell (x, y). */
export const moveTile = (tiles: ReadonlyArray<Cell>, at: number, x: number, y: number) =>
    settle(
        tiles.map((t, i) => (i === at ? clamp({ ...t, x, y }) : t)),
        at,
    );

/** Resizes tile `at` to w × h cells, keeping its top left corner. */
export const resizeTile = (tiles: ReadonlyArray<Cell>, at: number, w: number, h: number) =>
    settle(
        tiles.map((t, i) => (i === at ? clamp({ ...t, w, h }) : t)),
        at,
    );

/** Adds a tile in the first place it fits, row by row. */
export const addTile = (
    tiles: ReadonlyArray<Cell>,
    app: string,
    w = DEFAULT_SIZE.w,
    h = DEFAULT_SIZE.h,
): Cell[] => {
    const size = clamp({ app, x: 0, y: 0, w, h });
    for (let y = 0; ; y++)
        for (let x = 0; x + size.w <= COLUMNS; x++) {
            const cell = { ...size, x, y };
            if (!tiles.some((t) => overlaps(t, cell))) return [...tiles, cell];
        }
};

/** Without tile `at`; the rest float up into its place. */
export const removeTile = (tiles: ReadonlyArray<Cell>, at: number): Cell[] => {
    const rest = tiles.filter((_, i) => i !== at);
    if (rest.length === 0) return [];
    const sorted = rest
        .map((cell, i) => ({ cell, i }))
        .sort((a, b) => a.cell.y - b.cell.y || a.cell.x - b.cell.x);
    const done: Array<{ cell: Cell; i: number }> = [];
    for (const p of sorted) {
        let y = p.cell.y;
        while (y > 0 && !done.some((q) => overlaps(q.cell, { ...p.cell, y: y - 1 }))) y--;
        done.push({ cell: { ...p.cell, y }, i: p.i });
    }
    const out: Cell[] = [];
    for (const { cell, i } of done) out[i] = cell;
    return out;
};

/** How many rows the tiles take. */
export const rowsOf = (tiles: ReadonlyArray<Cell>) => Math.max(0, ...tiles.map((t) => t.y + t.h));
