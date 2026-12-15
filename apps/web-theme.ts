import { DARK, LIGHT, SEDGE } from './desktop/src/tokens';

// The app's surfaces and type, plus a dark green for readable links on white.
export const webDark = {
    background: DARK.bg,
    foreground: DARK.fg,
    muted: DARK.fg2,
    card: DARK.raised,
    border: '#323235',
    primary: SEDGE,
    onPrimary: DARK.onAccent,
    tint: '#1d3021',
};
export const webLight = {
    background: LIGHT.bg,
    foreground: LIGHT.fg,
    muted: LIGHT.fg2,
    card: LIGHT.sunken,
    border: '#dedee2',
    primary: '#1a7f37',
    onPrimary: LIGHT.onAccent,
    tint: '#eaf7ec',
};

// The download and sign-in Workers return standalone pages with no stylesheet request.
function variables(c: typeof webDark) {
    return `--bg: ${c.background}; --fg: ${c.foreground}; --muted: ${c.muted}; --card: ${c.card}; --border: ${c.border}; --accent: ${c.primary}; --wash: ${c.tint};`;
}
export const systemTheme = `:root { color-scheme: light dark; ${variables(webLight)} }
@media (prefers-color-scheme: dark) { :root { ${variables(webDark)} } }`;
