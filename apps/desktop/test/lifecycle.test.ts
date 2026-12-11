// Which sedge the app counts as its own decides whether it restarts it into the app's newer version
// after an update; one left running old answers "Unknown request tag" to what the update added.
import { describe, expect, test, vi } from 'vitest';

vi.mock('nsh', () => ({
    signal<T>(value: T) {
        const read = () => value;
        read.set = (next: T) => void (value = next);
        return read;
    },
    effect: () => undefined,
}));
vi.mock('sedge-native', () => ({ Proc: {}, Paths: {} }));
vi.mock('../src/config', () => ({
    config: { sedgeHome: '/h', join: (...p: string[]) => p.join('/') },
}));
vi.mock('../src/store', () => ({ daemon: {}, status: () => null }));
vi.mock('../src/prefs', () => ({ prefs: () => ({}), setPref: () => undefined }));
vi.mock('../src/run', () => ({
    run: async () => ({ code: 1 }),
    sedgeRun: async () => ({ code: 1 }),
}));
vi.mock('../src/updates', () => ({ appVersion: () => null }));

const { originOf, newer } = await import('../src/lifecycle');

describe('the sedge the app counts as its own', () => {
    test('is the one it started', () => {
        expect(originOf({ pid: 7, started: 7, service: false })).toBe('app');
    });

    test('is still its own after restarting itself under a new pid', () => {
        expect(originOf({ pid: 8, started: 7, installMethod: 'app', service: false })).toBe('app');
    });

    test("is the login service's when that runs", () => {
        expect(originOf({ pid: 8, started: 7, installMethod: 'app', service: true })).toBe(
            'launchd',
        );
    });

    test("is the terminal's otherwise, and is left alone", () => {
        expect(originOf({ pid: 8, started: 7, installMethod: 'npm', service: false })).toBe(
            'command',
        );
        expect(originOf({ pid: 8, service: false })).toBe('command');
    });

    test('is restarted only into a newer version', () => {
        expect(newer('0.26.1', '0.26.0')).toBe(true);
        expect(newer('0.27.0', '0.26.9')).toBe(true);
        expect(newer('0.26.0', '0.26.0')).toBe(false);
        expect(newer('0.25.9', '0.26.0')).toBe(false);
    });
});
