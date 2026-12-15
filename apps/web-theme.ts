import { DARK, LIGHT } from './desktop/src/tokens';

// Follow the app's surfaces, type and action colors in each appearance.
export const webDark = {
    background: DARK.bg,
    foreground: DARK.fg,
    muted: DARK.fg2,
    card: DARK.raised,
    border: '#323235',
    primary: DARK.accent,
    onPrimary: DARK.onAccent,
    tint: DARK.tint,
};
export const webLight = {
    background: LIGHT.bg,
    foreground: LIGHT.fg,
    muted: LIGHT.fg2,
    card: LIGHT.sunken,
    border: '#dedee2',
    primary: LIGHT.accent,
    onPrimary: LIGHT.onAccent,
    tint: LIGHT.tint,
};

// The download and sign-in Workers return standalone pages with no stylesheet request.
function variables(c: typeof webDark) {
    return `--bg: ${c.background}; --fg: ${c.foreground}; --muted: ${c.muted}; --card: ${c.card}; --border: ${c.border}; --accent: ${c.primary}; --wash: ${c.tint};`;
}
export const systemTheme = `:root { color-scheme: light dark; ${variables(webLight)} }
@media (prefers-color-scheme: dark) { :root { ${variables(webDark)} } }`;
