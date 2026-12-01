// ⌘+ / ⌘− / ⌘0: one scale for the whole UI (theme.ts's zoom), kept in the app's prefs across
// restarts, shown briefly when it changes.
import { showToast } from './chatmeta';
import { prefs, prefsLoaded, setPref } from './prefs';
import { zoom, ZOOMS } from './theme';

void prefsLoaded.then(() => {
    const z = prefs().zoom;
    if (z && ZOOMS.includes(z)) zoom.set(z);
});

export function setZoom(level: number) {
    zoom.set(level);
    showToast(`${Math.round(level * 100)}%`);
    setPref('zoom', level);
}

export function stepZoom(by: 1 | -1) {
    const at = ZOOMS.indexOf(zoom());
    const next =
        ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, (at < 0 ? ZOOMS.indexOf(1) : at) + by))]!;
    if (next !== zoom()) setZoom(next);
}
