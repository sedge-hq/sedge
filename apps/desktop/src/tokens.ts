// Sedge's look as plain values, with nothing of nsh: theme.ts scales them with the zoom for the
// app, and app-page.ts writes them as CSS for apps' pages, so a change here reaches both.

export const SEDGE = '#3fb950';
export const SEDGE_DIM = 'rgba(63,185,80,0.16)';
/** A border or outline in sedge's green: what's being dragged, where it lands, what's yours. */
export const SEDGE_EDGE = 'rgba(63,185,80,0.6)';
/** Failures, destructive actions and what needs fixing: the same red in both appearances. */
export const DANGER = '#e5534b';
export const DANGER_DIM = 'rgba(229,83,75,0.12)';
export const DANGER_EDGE = 'rgba(229,83,75,0.5)';
/** Waiting on you, not broken: a server to sign in to, outside content. */
export const WARN = '#d29922';

/** The 4-point grid, in points at 100 %. */
export const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;

/**
 * Every corner, in points at 100 % (test/styles.test.ts refuses any other):
 * - `xs`: small marks inside something else (a key cap, a badge, a segment in a segmented control).
 * - `sm`: controls (buttons, chips, fields, rows, menu items).
 * - `md`: cards, notices, tiles, icon tiles and menus.
 * - `lg`: panels, popups, the composer and chat bubbles.
 * Fully round things (dots, pills, toggles, avatars) take half their height: `R.round(size)`.
 */
export const RADIUS = { xs: 3, sm: 6, md: 10, lg: 14 } as const;

/** Compact type scale, as macOS sidebars and the Claude app: 11 meta, 12.5 UI, 13.5 reading, 15 titles. */
export const TYPE = { meta: 11, ui: 12.5, body: 13.5, title: 15 } as const;

export const DARK = {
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
    accent: SEDGE,
    tint: '#1d3021',
    onAccent: '#0b1f0f',
    tooltip: '#2a2a2e',
};
export const LIGHT: typeof DARK = {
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
    // Darken the action color on white. Keep the logo itself the same in both appearances.
    accent: '#1a7f37',
    tint: '#eaf7ec',
    onAccent: '#ffffff',
    tooltip: '#fbfbfd',
};

/**
 * Dashboard backgrounds (`background.fill` in a dashboard): each a dark and a light version, quiet
 * enough that tiles stay what you look at. Colours are fills; gradients are CSS drawn over the bg.
 */
export const BACKDROP_COLORS = {
    sage: { dark: '#16201a', light: '#edf4ef' },
    sky: { dark: '#141c25', light: '#ebf2f9' },
    sand: { dark: '#221e16', light: '#f6f1e6' },
    rose: { dark: '#251819', light: '#f9edef' },
    violet: { dark: '#1d1a27', light: '#f1eef9' },
    slate: { dark: '#1b1d22', light: '#eef0f4' },
} as const;
export const BACKDROP_GRADIENTS = {
    dawn: {
        dark: 'linear-gradient(160deg, #2b1c25 0%, #1c1a26 55%, #161618 100%)',
        light: 'linear-gradient(160deg, #fbe7e2 0%, #f2ebf8 55%, #ffffff 100%)',
    },
    dusk: {
        dark: 'linear-gradient(160deg, #1c1934 0%, #2a1a2b 60%, #161618 100%)',
        light: 'linear-gradient(160deg, #e9e6fb 0%, #f9e7f1 60%, #ffffff 100%)',
    },
    aurora: {
        dark: 'linear-gradient(140deg, #0e2a23 0%, #13233b 55%, #161618 100%)',
        light: 'linear-gradient(140deg, #e0f6ee 0%, #e4edfb 55%, #ffffff 100%)',
    },
    ocean: {
        dark: 'linear-gradient(170deg, #0e1f34 0%, #11273b 50%, #161618 100%)',
        light: 'linear-gradient(170deg, #e2effb 0%, #e8f4fa 50%, #ffffff 100%)',
    },
} as const;
/** The lines and dots of a pattern, over any fill. */
export const BACKDROP_INK = { dark: 'rgba(255,255,255,0.07)', light: 'rgba(0,0,0,0.08)' } as const;
