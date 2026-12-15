import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// Drive the real status refresh and lifecycle with an in-memory connection and virtual time.
vi.mock('nsh', () => {
    const effects = new Set<() => void>();
    return {
        signal<T>(value: T) {
            const read = () => value;
            read.set = (next: T) => {
                if (value === next) return;
                value = next;
                for (const run of effects) run();
            };
            return read;
        },
        computed: (read: () => unknown) => read,
        effect(run: () => void) {
            effects.add(run);
            run();
        },
        untracked: (read: () => unknown) => read(),
    };
});
vi.mock('sedge-native', () => ({ Lines: {} }));
vi.mock('fs/promises', () => ({ default: { readFile: async () => '' } }));
vi.mock('../src/config', () => ({
    config: {
        dev: true,
        sedgeHome: '/h',
        sep: '/',
        sedge: { command: 'sedge', prefix: [] },
        join: (...p: string[]) => p.join('/'),
    },
    sessionFolder: () => '',
}));
vi.mock('../src/sessions', () => ({ pi: {} }));
vi.mock('../src/prefs', () => ({ prefs: () => ({}), setPref: () => undefined }));
vi.mock('../src/run', () => ({ sedgeRun: vi.fn(), run: vi.fn() }));
vi.mock('../src/updates', () => ({ appVersion: () => null }));

const live = {
    info: { pid: 22, home: '/h', version: '0.28.0', startedAt: 0, installMethod: 'app' },
    running: [],
    pending: 0,
    timers: 0,
    update: null,
};

beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.useFakeTimers();
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
});

it('uses the first status even if the inbox fails and the service took 25 seconds to answer', async () => {
    const { daemon, refresh } = await import('../src/store');
    const { sedgeRun } = await import('../src/run');
    const { ensureDaemon, daemonWords } = await import('../src/lifecycle');
    daemon.status.set('connected');
    const pending = ensureDaemon();
    await vi.advanceTimersByTimeAsync(25_000);
    expect(daemonWords().title).toBe('Starting…');
    expect(sedgeRun).not.toHaveBeenCalled();
    vi.spyOn(daemon, 'call').mockImplementation(async (tag) => {
        if (tag === 'Inbox') throw new Error('inbox unavailable');
        return tag === 'Status' ? live : [];
    });
    await refresh();
    await vi.advanceTimersByTimeAsync(200);
    await pending;
    expect(daemonWords().title).toBe('Running');
    expect(sedgeRun).not.toHaveBeenCalled();
});

it('clears a timeout on a late reply, then forgets that reply during a restart', async () => {
    const { daemon, status } = await import('../src/store');
    const { sedgeRun } = await import('../src/run');
    const { ensureDaemon, daemonWords, stopInfo, restartNow, origin } =
        await import('../src/lifecycle');
    vi.mocked(sedgeRun).mockResolvedValue({
        code: 1,
        stderr: 'sedge: No response yet.',
        stdout: '',
    });
    const pending = ensureDaemon();
    await vi.advanceTimersByTimeAsync(3500);
    await pending;
    expect(daemonWords().title).toBe('No response yet');
    daemon.status.set('connected');
    status.set(live);
    await vi.advanceTimersByTimeAsync(1);
    expect(daemonWords().title).toBe('Running');
    expect(origin()).toBe('app');
    expect(stopInfo()).toBeNull();

    vi.spyOn(daemon, 'call').mockResolvedValue(undefined);
    await restartNow();
    daemon.status.set('offline');
    daemon.status.set('connected');
    expect(daemonWords().title).toBe('Starting…');
    status.set({ ...live, info: { ...live.info, pid: 23 } });
    await vi.advanceTimersByTimeAsync(65_000);
    expect(daemonWords().title).toBe('Running');
    expect(sedgeRun).toHaveBeenCalledTimes(1);
});

it('retries if the service disconnects before its first reply and ignores the old timeout', async () => {
    const { daemon, status } = await import('../src/store');
    const { sedgeRun } = await import('../src/run');
    const { ensureDaemon, daemonWords } = await import('../src/lifecycle');
    vi.mocked(sedgeRun).mockResolvedValue({
        code: 0,
        stderr: '',
        stdout: 'sedge running (pid 22)',
    });
    const pending = ensureDaemon();
    await vi.advanceTimersByTimeAsync(3500);
    daemon.status.set('connected');
    daemon.status.set('offline');
    await vi.advanceTimersByTimeAsync(3500);
    await pending;
    expect(sedgeRun).toHaveBeenCalledTimes(2);
    expect(daemonWords().detail).toContain('try 2');
    await vi.advanceTimersByTimeAsync(27_000);
    expect(daemonWords().title).toBe('Starting…');
    daemon.status.set('connected');
    status.set(live);
    await vi.advanceTimersByTimeAsync(5000);
    expect(daemonWords().title).toBe('Running');
});
