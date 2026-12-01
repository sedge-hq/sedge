// One palette, one type scale, one spacing grid, all derived from one zoom factor (⌘+ / ⌘− / ⌘0).
// Neutral greys in both appearances; sedge's green only for primary actions, focus and the user's
// bubble. Every size in the app goes through `z()` (or S / R / T, which do), so zooming scales
// text, spacing, icons and row heights together.
import { colorScheme, signal } from 'nsh';

export const SEDGE = '#3fb950';
export const SEDGE_DIM = 'rgba(63,185,80,0.16)';

/** The UI's scale: 1 is 100 %; ⌘+ / ⌘− step it by 10 %. */
export const zoom = signal(1);
export const ZOOMS = [0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6];

/** A size at the current zoom, in points (rounded to half points). */
export const z = (n: number) => Math.round(n * zoom() * 2) / 2;

/** 8 px grid. */
export const S = {
    get xs() {
        return z(4);
    },
    get sm() {
        return z(8);
    },
    get md() {
        return z(12);
    },
    get lg() {
        return z(16);
    },
    get xl() {
        return z(24);
    },
    get xxl() {
        return z(32);
    },
};
/** Radii: controls, cards and fields, bubbles. */
export const R = {
    get sm() {
        return z(6);
    },
    get md() {
        return z(10);
    },
    get lg() {
        return z(14);
    },
};
/** Compact type scale, as macOS sidebars and the Claude app: 11 meta, 12.5 UI, 13.5 reading, 15 titles. */
export const T = {
    get meta() {
        return z(11);
    },
    get ui() {
        return z(12.5);
    },
    get body() {
        return z(13.5);
    },
    get title() {
        return z(15);
    },
};

const DARK = {
    bg: '#161618',
    /** The sidebar shows the window's material through it. */
    sidebar: 'rgba(28,28,30,0.55)',
    /** Under pinned headers: opaque, close to the sidebar's material. */
    sidebarSolid: '#2b2b2d',
    sidebarFade: 'rgba(43,43,45,0.9)',
    raised: '#1f1f22',
    sunken: '#121214',
    fg: '#ececee',
    fg2: '#a0a0a8',
    fg3: '#6c6c74',
    border: 'rgba(255,255,255,0.08)',
    hover: 'rgba(255,255,255,0.05)',
    selected: 'rgba(255,255,255,0.09)',
    onAccent: '#0b1f0f',
    tooltip: '#2a2a2e',
};
const LIGHT: typeof DARK = {
    bg: '#ffffff',
    sidebar: 'rgba(246,246,248,0.6)',
    sidebarSolid: '#eeeef0',
    sidebarFade: 'rgba(238,238,240,0.9)',
    raised: '#ffffff',
    sunken: '#f5f5f7',
    fg: '#1d1d1f',
    fg2: '#5c5c64',
    fg3: '#8e8e96',
    border: 'rgba(0,0,0,0.09)',
    hover: 'rgba(0,0,0,0.04)',
    selected: 'rgba(0,0,0,0.07)',
    onAccent: '#ffffff',
    tooltip: '#fbfbfd',
};

/** The palette for the current appearance (reactive: reads colorScheme()). */
export const C = () => (colorScheme() === 'dark' ? DARK : LIGHT);
