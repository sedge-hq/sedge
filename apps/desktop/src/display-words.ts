// Whether what NSH lays out and what Windows shows agree. No NSH imports, so the tests can run it.

/** sedge-native's `Display.report()` on Windows. */
export type WindowsDisplay = {
    awareness: 'per-monitor-v2' | 'per-monitor' | 'system' | 'unaware' | 'unknown';
    systemDpi: number;
    deviceCapsDpi: number;
    screen: [number, number];
    windows: Array<{ dpi: number; client: [number, number] }>;
};

/**
 * What doesn't add up, or null: a process Windows bitmap-scales (not per-monitor DPI aware), a
 * pixel ratio that isn't the window's DPI, or a window whose pixels aren't its points at that
 * ratio. Any of these draws the content at one size and maps clicks at another.
 */
export function displayMismatch(
    ratio: number,
    size: { width: number; height: number },
    display: WindowsDisplay,
): string | null {
    if (display.awareness !== 'per-monitor-v2' && display.awareness !== 'per-monitor')
        return `the app is ${display.awareness} DPI aware, so Windows scales its window as a bitmap`;
    // The main window: the largest the app shows.
    const main = [...display.windows].sort(
        (a, b) => b.client[0] * b.client[1] - a.client[0] * a.client[1],
    )[0];
    if (!main || main.client[0] === 0 || size.width === 0) return null;
    const scale = main.dpi / 96;
    if (Math.abs(scale - ratio) > 0.01)
        return `the window's DPI is ${main.dpi} (${Math.round(scale * 100)}%), but the app draws at ${Math.round(ratio * 100)}%`;
    const width = Math.round(size.width * ratio);
    if (Math.abs(width - main.client[0]) > Math.max(2, main.client[0] * 0.01))
        return `the window is ${main.client[0]} px wide, but its content is laid out for ${width} px (${Math.round(size.width)} pt at ${ratio}x)`;
    return null;
}
