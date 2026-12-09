// A dashboard's grid as plain data: tiles in square cells, 48 columns wide and as many rows as they
// need.
// Moving or resizing one keeps it where it's put and makes room: what it now overlaps moves down,
// and everything then floats up into the gaps, so the board stays tight. Dropped onto another tile,
// the two swap when they fit. No NSH imports: tested.

export interface Cell {
    readonly app: string;
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
}

/** As the daemon has it (DASHBOARD_COLUMNS in packages/core/src/apps.ts): a test keeps them one. */
export const COLUMNS = 48;
/** The tallest a tile can be, in rows. */
export const MAX_ROWS = 192;
/** A new tile's size: a third of the width, three quarters as tall. */
export const DEFAULT_SIZE = { w: 16, h: 12 };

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

/**
 * Dropped onto one other tile (its middle over that tile), the two trade places when both fit
 * there: side by side in a row they swap order along it, else each takes the other's spot. Null
 * when they don't fit, and the drop makes room by moving tiles down instead.
 */
const swap = (tiles: ReadonlyArray<Cell>, at: number, moved: Cell): Cell[] | null => {
    const a = tiles[at]!;
    const hits = tiles
        .map((t, i) => ({ t, i }))
        .filter(({ t, i }) => i !== at && overlaps(moved, t));
    if (hits.length !== 1) return null;
    const { t: b, i: other } = hits[0]!;
    const cx = moved.x + moved.w / 2;
    const cy = moved.y + moved.h / 2;
    if (cx < b.x || cx >= b.x + b.w || cy < b.y || cy >= b.y + b.h) return null;
    const [na, nb] =
        a.y === b.y
            ? b.x > a.x
                ? [
                      { ...a, x: a.x + b.w },
                      { ...b, x: a.x },
                  ]
                : [
                      { ...a, x: b.x },
                      { ...b, x: b.x + a.w },
                  ]
            : [
                  { ...a, x: b.x, y: b.y },
                  { ...b, x: a.x, y: a.y },
              ];
    const others = tiles.filter((_, i) => i !== at && i !== other);
    const fits = (c: Cell) =>
        c.x >= 0 && c.x + c.w <= COLUMNS && !others.some((o) => overlaps(o, c));
    if (!fits(na) || !fits(nb) || overlaps(na, nb)) return null;
    return settle(
        tiles.map((t, i) => (i === at ? na : i === other ? nb : t)),
        at,
    );
};

/** Moves tile `at` to cell (x, y): onto another tile, they swap if they can (`swap`). */
export const moveTile = (tiles: ReadonlyArray<Cell>, at: number, x: number, y: number) => {
    const moved = clamp({ ...tiles[at]!, x, y });
    return (
        swap(tiles, at, moved) ??
        settle(
            tiles.map((t, i) => (i === at ? moved : t)),
            at,
        )
    );
};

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
