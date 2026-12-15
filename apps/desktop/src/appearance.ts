import { DARK, LIGHT } from './tokens';

// Each pair works with the same onAccent label as the default green.
export const ACCENTS = {
    sedge: { light: LIGHT.accent, dark: DARK.accent },
    green: { light: '#127551', dark: '#22c55e' },
    blue: { light: '#2563eb', dark: '#60a5fa' },
    violet: { light: '#7c3aed', dark: '#a78bfa' },
    orange: { light: '#b74107', dark: '#f97316' },
};

export type Accent = keyof typeof ACCENTS;
export type Appearance = { scheme: 'system' | 'light' | 'dark'; accent: Accent };

// Preferences on disk may predate a choice, or name one we no longer offer.
export function readAppearance(saved?: Partial<Appearance>): Appearance {
    const { scheme, accent } = saved ?? {};
    return {
        scheme: scheme === 'light' || scheme === 'dark' ? scheme : 'system',
        accent: typeof accent === 'string' && Object.hasOwn(ACCENTS, accent) ? accent : 'sedge',
    };
}
