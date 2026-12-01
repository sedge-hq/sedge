// The display as the app sees it, in the log: NSH's pixel ratio and the window's size in points,
// and on Windows what the system reports (DPI awareness, the system DPI two ways, each window's
// DPI and client size in pixels), at start-up and after each change. A window whose pixels
// don't match its points at its scale is logged as a mismatch (scripts/smoke.ts fails on it).
import { effect, pixelRatio, windowSize } from 'nsh';
import { Display } from 'sedge-native';
import { displayMismatch, type WindowsDisplay } from './display-words';

let timer: ReturnType<typeof setTimeout> | undefined;
let last = '';

export function logDisplay() {
    effect(() => {
        const ratio = pixelRatio();
        const size = windowSize();
        clearTimeout(timer);
        // After a resize has settled, not at every step of it.
        timer = setTimeout(() => report(ratio, size), 500);
    });
}

function report(ratio: number, size: { width: number; height: number }) {
    let native: WindowsDisplay | null = null;
    try {
        const json = Display.report();
        native = json ? (JSON.parse(json) as WindowsDisplay) : null;
    } catch (error) {
        console.warn(`display: the system's report failed: ${String(error)}`);
    }
    const line =
        `display: pixelRatio ${ratio}, window ${Math.round(size.width)}x${Math.round(size.height)} pt` +
        (native
            ? `; windows: ${native.awareness} DPI awareness, system DPI ${native.systemDpi} (device caps ${native.deviceCapsDpi}), screen ${native.screen.join('x')} px, windows ${native.windows.map((w) => `${w.client.join('x')} px at DPI ${w.dpi}`).join(', ') || 'none visible'}`
            : '');
    if (line === last) return;
    last = line;
    console.log(line);
    const mismatch = native && displayMismatch(ratio, size, native);
    if (mismatch) console.warn(`display: mismatch: ${mismatch}`);
}
