// The app's and the menu bar's icons, from sedge's logo (scripts/icons.ts draws them from LOGO).
// Settings picks the style; the tray follows at once (Tray.set), and so does the Dock icon on
// macOS through our own `Dock.setIcon` (NSH sets the app icon only when packaging).
import { colorScheme, effect, signal } from 'nsh';
import { Dock } from 'sedge-native';
import iconColour from '../assets/icon-colour.png';
import iconDev from '../assets/icon-dev.png';
import { config } from './config';
import iconDark from '../assets/icon-dark.png';
import iconLight from '../assets/icon-light.png';
import iconMono from '../assets/icon-mono.png';
import trayColour from '../assets/tray-colour.png';
import trayDark from '../assets/tray-dark.png';
import trayLight from '../assets/tray-light.png';
import trayTemplate from '../assets/tray-template.svg';

export type IconStyle = 'colour' | 'mono' | 'theme';
export const iconStyle = signal<IconStyle>('colour');

/** The tray icon for the style: mono is an SVG, which macOS draws as a template (tinted). */
export function trayIcon() {
    const dark = colorScheme() === 'dark';
    switch (iconStyle()) {
        case 'colour':
            return trayColour;
        case 'mono':
            return trayTemplate;
        case 'theme':
            return dark ? trayDark : trayLight;
    }
}

function appIcon() {
    const dark = colorScheme() === 'dark';
    // A dev build is amber, whichever style: never taken for the real app in the Dock.
    if (config.dev) return iconDev;
    switch (iconStyle()) {
        case 'colour':
            return iconColour;
        case 'mono':
            return iconMono;
        case 'theme':
            return dark ? iconDark : iconLight;
    }
}

/** Keeps the Dock icon on the chosen style (and on the scheme, for "theme"). */
export function followAppIcon() {
    effect(() => {
        const asset = appIcon();
        void fetch(asset.url)
            .then((r) => r.arrayBuffer())
            .then((bytes) => Dock.setIcon(new Uint8Array(bytes)))
            .then((ok) => console.log(`app icon ${iconStyle()}: ${ok ? 'set' : 'not set'}`))
            .catch((e) => console.warn(`app icon: ${String(e)}`));
    });
}
