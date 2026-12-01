import { describe, expect, it } from 'vitest';
import { daemonView, viewWords } from '../src/daemon-view';

const status = {
    info: { version: '0.17.4', startedAt: Date.UTC(2026, 0, 1, 16, 38) },
    running: [],
    pending: 0,
};
const base = { status: null, origin: 'app' as const, stop: null, starting: 0 };

describe('the sedge in the background card', () => {
    it('shows the live details and Restart and Stop while sedge answers', () => {
        const words = viewWords(daemonView({ ...base, connection: 'connected', status }));
        expect(words.title).toBe('Running');
        expect(words.detail).toMatch(/^Version 0\.17\.4 · since .* · idle · 0 waiting$/);
        expect(words.actions).toEqual(['restart', 'stop']);
        expect(words.dot).toBe('ok');
    });

    it('never shows a stopped sedge’s last details, and offers Start', () => {
        // The 0.17.4 card: "Not running" over "Version 0.17.4 · since 04:38 PM · idle", Restart greyed.
        const words = viewWords(daemonView({ ...base, connection: 'offline', status }));
        expect(words.title).toBe('Not running');
        expect(words.detail).not.toMatch(/Version|idle|waiting/);
        expect(words.actions).toEqual(['start']);
        expect(words.dot).toBe('down');
    });

    it('says why it stopped', () => {
        const at = Date.UTC(2026, 0, 1, 17, 5);
        const view = (reason: 'by-you' | 'crashed' | 'failed', detail?: string) =>
            viewWords(
                daemonView({
                    ...base,
                    connection: 'offline',
                    origin: 'none',
                    stop: { at, reason, detail },
                }),
            );
        expect(view('by-you').detail).toBe('You stopped it.');
        expect(view('crashed', 'database is locked').detail).toBe(
            'It stopped unexpectedly: database is locked',
        );
        expect(view('failed', 'EACCES').detail).toBe("It didn't start: EACCES");
        expect(view('by-you').title).toMatch(/^Not running since /);
    });

    it('shows a start under way, and a recovery as a later try', () => {
        expect(
            viewWords(daemonView({ ...base, connection: 'connecting', starting: 1 })).title,
        ).toBe('Starting…');
        expect(
            viewWords(daemonView({ ...base, connection: 'offline', starting: 2 })).detail,
        ).toMatch(/try 2/);
    });

    it('names a sedge from the terminal or from login', () => {
        expect(
            viewWords(daemonView({ ...base, connection: 'connected', status, origin: 'command' }))
                .title,
        ).toBe('Running (started from the terminal)');
        expect(
            viewWords(daemonView({ ...base, connection: 'connected', status, origin: 'launchd' }))
                .title,
        ).toBe('Running (started at login)');
    });
});
