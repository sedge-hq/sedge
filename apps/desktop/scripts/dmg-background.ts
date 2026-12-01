/**
 * Draws the .dmg window's background (assets/dmg/background.png and background@2x.png, 660×400
 * points) in the logo's colours: a light ground, a green glow under the app's place, the
 * sedge mark small at the top, and a quiet arrow from the app (left) to Applications (right).
 * scripts/package.ts joins the two into a Retina TIFF. Run it after changing the look:
 *
 *   bun scripts/dmg-background.ts
 */
import { deflateSync } from 'node:zlib';
import { join, resolve } from 'node:path';
import { LOGO } from '../../../packages/core/src/logo';

/** The window, in points, and where dmgbuild puts the two icons' centres (scripts/package.ts). */
export const WINDOW = { width: 660, height: 400 };
export const ICONS = { app: { x: 170, y: 190 }, applications: { x: 490, y: 190 } };

// Light: Finder draws the icons' names in dark text whatever the background.
const BG: [number, number, number] = [246, 248, 250];
const GREEN: [number, number, number] = [63, 185, 80];

const QUADRANTS: Record<string, [number, number, number, number]> = {
    ' ': [0, 0, 0, 0],
    '▗': [0, 0, 0, 1],
    '▖': [0, 0, 1, 0],
    '▝': [0, 1, 0, 0],
    '▘': [1, 0, 0, 0],
    '▐': [0, 1, 0, 1],
    '▌': [1, 0, 1, 0],
    '▞': [0, 1, 1, 0],
    '▚': [1, 0, 0, 1],
    '▜': [1, 1, 0, 1],
    '▛': [1, 1, 1, 0],
    '▙': [1, 0, 1, 1],
    '▟': [0, 1, 1, 1],
    '█': [1, 1, 1, 1],
};
const marks: Array<[number, number]> = [];
LOGO.forEach((row, y) =>
    Array.from(row).forEach((char, x) =>
        QUADRANTS[char]!.forEach((on, i) => {
            if (on) marks.push([x * 2 + (i % 2), y * 2 + Math.floor(i / 2)]);
        }),
    ),
);

const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i]! - v) * t);
const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** The colour at a point (in points): background, glow, mark and arrow, antialiased by coverage. */
function shade(x: number, y: number, px: number): number[] {
    // A slight lift towards the top, and a soft green glow behind the app's icon.
    let c = mix(BG, [255, 255, 255], clamp(1 - y / WINDOW.height) * 0.8);
    const gd = Math.hypot(x - ICONS.app.x, y - ICONS.app.y) / 150;
    c = mix(c, GREEN, 0.1 * clamp(1 - gd) ** 2);

    // The mark, small and centred at the top: 4×9-point cells (the terminal's tall pixels).
    const [cw, ch] = [4, 9];
    // The mark is 10 cells wide.
    const ox = WINDOW.width / 2 - (10 * cw) / 2;
    const oy = 34;
    const gx = Math.floor((x - ox) / cw);
    const gy = Math.floor((y - oy) / ch);
    if (marks.some(([mx, my]) => mx === gx && my === gy)) c = mix(c, GREEN, 0.85);

    // The arrow: a dashed line between the icons, and a chevron at its end.
    const y0 = ICONS.app.y;
    const [x0, x1] = [ICONS.app.x + 92, ICONS.applications.x - 92];
    const half = 1.25;
    const onDash = Math.floor((x - x0) / 9) % 2 === 0;
    const line = x >= x0 && x <= x1 - 6 && onDash ? clamp(half + px / 2 - Math.abs(y - y0)) : 0;
    const tip: [number, number] = [x1, y0];
    const arm = (ax: number, ay: number) => {
        // Distance from the point to the segment tip→(ax, ay).
        const [dx, dy] = [ax - tip[0], ay - tip[1]];
        const t = clamp(((x - tip[0]) * dx + (y - tip[1]) * dy) / (dx * dx + dy * dy));
        return Math.hypot(x - (tip[0] + t * dx), y - (tip[1] + t * dy));
    };
    const head = clamp(half + px / 2 - Math.min(arm(x1 - 11, y0 - 11), arm(x1 - 11, y0 + 11)));
    const arrow = Math.max(line, head);
    if (arrow > 0) c = mix(c, [110, 118, 129], arrow * 0.8);
    return c;
}

function png(width: number, height: number, scale: number): Uint8Array {
    const raw = Buffer.alloc((width * 3 + 1) * height);
    for (let y = 0; y < height; y++) {
        raw[y * (width * 3 + 1)] = 0;
        for (let x = 0; x < width; x++) {
            const [r, g, b] = shade((x + 0.5) / scale, (y + 0.5) / scale, 1 / scale);
            // A little noise before rounding, so the glow's gradient doesn't band into rings.
            const n = ((((x * 73856093) ^ (y * 19349663)) >>> 0) % 1000) / 1000 - 0.5;
            raw.set(
                [Math.round(r! + n), Math.round(g! + n), Math.round(b! + n)],
                y * (width * 3 + 1) + 1 + x * 3,
            );
        }
    }
    const table = Array.from({ length: 256 }, (_, n) => {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        return c >>> 0;
    });
    const crc = (bytes: Uint8Array) => {
        let c = 0xffffffff;
        for (const byte of bytes) c = table[(c ^ byte) & 0xff]! ^ (c >>> 8);
        return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (type: string, data: Buffer) => {
        const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
        const out = Buffer.alloc(12 + data.length);
        out.writeUInt32BE(data.length, 0);
        body.copy(out, 4);
        out.writeUInt32BE(crc(body), 8 + data.length);
        return out;
    };
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header.set([8, 2, 0, 0, 0], 8);
    // 72 dpi at 1×, 144 at 2×, so the TIFF's two pictures say which is which.
    const phys = Buffer.alloc(9);
    const ppm = Math.round(72 * scale * 39.3701);
    phys.writeUInt32BE(ppm, 0);
    phys.writeUInt32BE(ppm, 4);
    phys[8] = 1;
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', header),
        chunk('pHYs', phys),
        chunk('IDAT', deflateSync(raw)),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

if (import.meta.main) {
    const dir = resolve(import.meta.dirname, '..', 'assets', 'dmg');
    await Bun.write(join(dir, 'background.png'), png(WINDOW.width, WINDOW.height, 1));
    await Bun.write(join(dir, 'background@2x.png'), png(WINDOW.width * 2, WINDOW.height * 2, 2));
    console.log(`assets/dmg/background.png and @2x: ${WINDOW.width}×${WINDOW.height} points`);
}
