import { describe, expect, it } from 'vitest';
import { displayMismatch, type WindowsDisplay } from '../src/display-words';
import { isMaintenance } from '../src/launch';

/** Windows' report for one window of `points` at `dpi`, as a per-monitor aware app sees it. */
const at = (
    dpi: number,
    points: [number, number],
    awareness: WindowsDisplay['awareness'] = 'per-monitor-v2',
) => ({
    awareness,
    systemDpi: dpi,
    deviceCapsDpi: dpi,
    screen: [2560, 1440] as [number, number],
    windows: [
        {
            dpi,
            client: [Math.round((points[0] * dpi) / 96), Math.round((points[1] * dpi) / 96)] as [
                number,
                number,
            ],
        },
    ],
});

describe('checking the scale against what Windows shows', () => {
    const window = { width: 1280, height: 820 };

    for (const percent of [100, 125, 150, 175, 200]) {
        it(`finds nothing wrong at ${percent}%`, () => {
            const dpi = (96 * percent) / 100;
            expect(displayMismatch(dpi / 96, window, at(dpi, [1280, 820]))).toBeNull();
        });
    }

    it('catches content drawn at 100% in a 200% window (a Remote Desktop session at 192 DPI)', () => {
        expect(displayMismatch(1, window, at(192, [1280, 820]))).toMatch(
            /DPI is 192 \(200%\).*100%/,
        );
    });

    it('catches a window laid out for half its pixels', () => {
        // The ratio is right, but the content was laid out for the size before the DPI was known.
        expect(displayMismatch(2, { width: 1280, height: 820 }, at(192, [2560, 1640]))).toMatch(
            /5120 px wide.*2560 px/,
        );
    });

    it('catches a DPI change after start-up the app didn’t follow', () => {
        // Started at 100%; the session reconnected at 200% and the window's DPI changed with it.
        expect(displayMismatch(1, window, at(192, [1280, 820]))).not.toBeNull();
        expect(displayMismatch(2, window, at(192, [1280, 820]))).toBeNull();
    });

    it('catches a process Windows scales as a bitmap', () => {
        expect(displayMismatch(1, window, at(96, [1280, 820], 'system'))).toMatch(
            /system DPI aware/,
        );
        expect(displayMismatch(1, window, at(96, [1280, 820], 'unaware'))).toMatch(/unaware/);
    });

    it('says nothing while the window is closed', () => {
        expect(displayMismatch(2, window, { ...at(192, [1, 1]), windows: [] })).toBeNull();
    });
});

describe('a later launch', () => {
    it('shows the window for a plain launch or a pressed notification', () => {
        expect(isMaintenance([])).toBe(false);
        expect(isMaintenance(['-ToastActivated'])).toBe(false);
        expect(isMaintenance(['C:\\Users\\Ada\\notes.md'])).toBe(false);
    });

    it('leaves the window alone for an installer’s or uninstaller’s launch', () => {
        expect(isMaintenance(['--nsh-unregister'])).toBe(true);
        expect(isMaintenance(['/uninstall'])).toBe(true);
        expect(isMaintenance(['--register'])).toBe(true);
        expect(isMaintenance(['/SILENT'])).toBe(true);
    });
});
