// A dashboard's own fills as CSS (dashboard-background.tsx draws them): plain values, no nsh, so
// tests can check them. The daemon has already checked every colour is `#rrggbb` and every place
// one of GRADIENT_PLACES, so nothing else reaches the CSS.

export type Place =
    | 'center'
    | 'top'
    | 'bottom'
    | 'left'
    | 'right'
    | 'top left'
    | 'top right'
    | 'bottom left'
    | 'bottom right';

/** A gradient of the user's own (core's OwnGradient). */
export interface OwnGradient {
    kind: 'linear' | 'radial' | 'conic';
    stops: string[];
    /** Degrees, 0 upwards, for a linear or conic one. */
    angle?: number;
    /** A radial or conic one's centre. */
    at?: Place;
}

export const isHex = (value: unknown): value is `#${string}` =>
    typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

export const isGradient = (value: unknown): value is OwnGradient =>
    typeof value === 'object' && value !== null && 'stops' in value;

/** The CSS for one: a conic one comes round to its first colour, so it has no seam. */
export const gradientCss = (g: OwnGradient) => {
    const stops = g.stops.join(', ');
    switch (g.kind) {
        case 'linear':
            return `linear-gradient(${g.angle ?? 180}deg, ${stops})`;
        case 'radial':
            return `radial-gradient(circle at ${g.at ?? 'center'}, ${stops})`;
        case 'conic':
            return `conic-gradient(from ${g.angle ?? 0}deg at ${g.at ?? 'center'}, ${stops}, ${g.stops[0]})`;
    }
};

/** How light a `#rrggbb` colour is, 0 to 1 (relative luminance). */
export const lightness = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
        const c = parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};

/** Whether a pattern on these colours needs dark ink (they're light, on average) or light. */
export const darkInkOn = (colors: string[]) =>
    colors.reduce((sum, c) => sum + lightness(c), 0) / colors.length > 0.4;
