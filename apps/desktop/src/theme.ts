// One palette, one type scale, one spacing grid, all derived from one zoom factor (⌘+ / ⌘− / ⌘0).
// Neutral greys in both appearances, with the chosen accent for primary actions, focus and the user's
// bubble. Every size in the app goes through `z()` (or S / R / T, which do), so zooming scales
// text, spacing, icons and row heights together. The values themselves are in tokens.ts.
import { colorScheme, signal } from 'nsh';
import { ACCENTS, type Accent } from './appearance';
import { DARK, LIGHT, RADIUS, SPACE, TYPE } from './tokens';

export { DANGER, DANGER_DIM, DANGER_EDGE, SEDGE, SEDGE_DIM, SEDGE_EDGE, WARN } from './tokens';

/** The UI's scale: 1 is 100 %; ⌘+ / ⌘− step it by 10 %. */
export const zoom = signal(1);
export const ZOOMS = [0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6];

/** A size at the current zoom, in points (rounded to half points). */
export const z = (n: number) => Math.round(n * zoom() * 2) / 2;

/** The 4-point grid (tokens.ts's SPACE) at the current zoom. */
export const S = {
    get xs() {
        return z(SPACE.xs);
    },
    get sm() {
        return z(SPACE.sm);
    },
    get md() {
        return z(SPACE.md);
    },
    get lg() {
        return z(SPACE.lg);
    },
    get xl() {
        return z(SPACE.xl);
    },
    get xxl() {
        return z(SPACE.xxl);
    },
};
/** Corners (tokens.ts's RADIUS, which says which is for what) at the current zoom. */
export const R = {
    get xs() {
        return z(RADIUS.xs);
    },
    get sm() {
        return z(RADIUS.sm);
    },
    get md() {
        return z(RADIUS.md);
    },
    get lg() {
        return z(RADIUS.lg);
    },
    /** Fully round: half of `size`, its height. */
    round: (size: number) => size / 2,
};
/** The type scale (tokens.ts's TYPE) at the current zoom. */
export const T = {
    get meta() {
        return z(TYPE.meta);
    },
    get ui() {
        return z(TYPE.ui);
    },
    get body() {
        return z(TYPE.body);
    },
    get title() {
        return z(TYPE.title);
    },
};

/** Selected controls follow the user's accent. Success indicators keep the theme's green. */
export const accent = signal<Accent>('sedge');
export const actionColor = (choice: Accent = accent()) =>
    ACCENTS[choice][colorScheme() === 'dark' ? 'dark' : 'light'];

export function actionTint(alpha: number) {
    const rgb = parseInt(actionColor().slice(1), 16);
    return `rgba(${rgb >> 16},${(rgb >> 8) & 255},${rgb & 255},${alpha})`;
}

/** The palette for the current appearance (reactive: reads colorScheme()). */
export const C = () => (colorScheme() === 'dark' ? DARK : LIGHT);
