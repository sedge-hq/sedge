import { describe, expect, it } from 'vitest';
import { daemonProblem, daemonView, startupProblem, viewWords } from '../src/daemon-view';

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

    it('keeps waiting for the first status from a connected service', () => {
        const words = viewWords(daemonView({ ...base, connection: 'connected' }));
        expect(words.title).toBe('Starting…');
        expect(words.actions).toEqual([]);
    });

    it('explains a slow start even with the stack trace from an earlier release', () => {
        const stdout = [
            '[01:42:27.044] ERROR (#1): DaemonUnavailable: The daemon did not start; see /home/logs/daemon.log',
            '    at <anonymous> (/$bunfs/root/sedge:19297:7345)',
            '    at Effect.fn (definition) (/$bunfs/root/sedge:19394:1180)',
        ].join('\r\n');
        for (const result of [
            { code: 1, stderr: '', stdout },
            { code: 1, stderr: 'sedge: No response yet. Check /home/logs/daemon.log.', stdout: '' },
            { code: null, stderr: '', stdout: '' },
        ]) {
            const stop = { at: Date.now(), ...startupProblem(result) };
            const words = viewWords(
                daemonView({ ...base, connection: 'offline', origin: 'failed', stop }),
            );
            expect(words.title).toBe('No response yet');
            expect(words.dot).toBe('busy');
            expect(words.startLabel).toBe('Try again');
            expect(words.detail).toContain('reconnect automatically');
            expect(words.detail).not.toMatch(/Effect|bunfs|at <anonymous>/);
        }
    });

    it('shows the cause of a failure and never a bare stack frame', () => {
        const frame = '    at Effect.fn (definition) (/$bunfs/root/sedge:19394:1180)';
        expect(
            daemonProblem(
                '[01:42:00.000] INFO (#1): starting\n[01:42:01.000] ERROR (#1): Error: database is locked\n' +
                    frame,
            ),
        ).toBe('database is locked');
        expect(
            startupProblem({
                code: 1,
                stderr: 'sedge: Invalid JSON. Check config.json.',
                stdout: frame,
            }),
        ).toEqual({
            reason: 'failed',
            detail: 'Invalid JSON. Check config.json.',
        });
        expect(startupProblem({ code: 1, stderr: frame, stdout: '' }).detail).toContain(
            'daemon.log',
        );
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
