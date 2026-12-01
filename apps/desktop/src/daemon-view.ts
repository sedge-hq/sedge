// What the app says about sedge in the background: one state for the Settings card, the status dot
// and the overview, so they agree. No NSH imports, so the tests can run it.

export type Origin = 'checking' | 'app' | 'command' | 'launchd' | 'none' | 'starting' | 'failed';
export type Stop = {
    at: number;
    /** You stopped it; it went away by itself; it didn't start. */
    reason: 'by-you' | 'crashed' | 'failed';
    detail?: string;
};
type Live = {
    version: string;
    since: number;
    working: string[];
    waiting: number;
};

export type DaemonView =
    | ({ state: 'running'; who: 'app' | 'command' | 'login' } & Live)
    | { state: 'starting'; attempt: number }
    | {
          state: 'stopped';
          since: number | null;
          reason: Stop['reason'] | 'unknown';
          detail?: string;
      };

export function daemonView(input: {
    connection: 'connecting' | 'connected' | 'offline';
    status: {
        info: { version: string; startedAt: number };
        running: string[];
        pending: number;
    } | null;
    origin: Origin;
    stop: Stop | null;
    /** A start this app is making now, and which one (1 at launch, more when recovering). */
    starting: number;
}): DaemonView {
    const { connection, status, origin } = input;
    // Live details only from a sedge that answers now: the last status of one that stopped is
    // history, never shown as if it ran.
    if (connection === 'connected' && status)
        return {
            state: 'running',
            who: origin === 'command' ? 'command' : origin === 'launchd' ? 'login' : 'app',
            version: status.info.version,
            since: status.info.startedAt,
            working: status.running,
            waiting: status.pending,
        };
    if (input.starting > 0 || origin === 'starting' || origin === 'checking')
        return { state: 'starting', attempt: Math.max(1, input.starting) };
    const stop = input.stop;
    return {
        state: 'stopped',
        since: stop?.at ?? null,
        reason: stop?.reason ?? 'unknown',
        detail: stop?.detail,
    };
}

const clock = (at: number) =>
    new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** The card's title and line, and what its buttons do. */
export function viewWords(view: DaemonView): {
    title: string;
    detail: string;
    actions: Array<'start' | 'restart' | 'stop'>;
    dot: 'ok' | 'busy' | 'down';
} {
    if (view.state === 'running') {
        const by =
            view.who === 'command'
                ? ' (started from the terminal)'
                : view.who === 'login'
                  ? ' (started at login)'
                  : '';
        return {
            title: `Running${by}`,
            detail: `Version ${view.version} · since ${clock(view.since)} · ${view.working.length ? `working on ${view.working.join(', ')}` : 'idle'} · ${view.waiting} waiting`,
            actions: ['restart', 'stop'],
            dot: 'ok',
        };
    }
    if (view.state === 'starting')
        return {
            title: 'Starting…',
            detail:
                view.attempt > 1
                    ? `It stopped, so the app is starting it again (try ${view.attempt}).`
                    : 'The app is starting the sedge inside it.',
            actions: [],
            dot: 'busy',
        };
    const since = view.since ? ` since ${clock(view.since)}` : '';
    const why =
        view.reason === 'by-you'
            ? 'You stopped it.'
            : view.reason === 'crashed'
              ? `It stopped unexpectedly${view.detail ? `: ${view.detail}` : '.'}`
              : view.reason === 'failed'
                ? `It didn't start${view.detail ? `: ${view.detail}` : '.'}`
                : 'Channels and signals wait until it runs.';
    return { title: `Not running${since}`, detail: why, actions: ['start'], dot: 'down' };
}
