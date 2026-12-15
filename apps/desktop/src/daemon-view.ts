// What the app says about sedge in the background: one state for the Settings card, the status dot
// and the overview, so they agree. No NSH imports, so the tests can run it.

export type Origin = 'checking' | 'app' | 'command' | 'launchd' | 'none' | 'starting' | 'failed';
export type Stop = {
    at: number;
    /** You stopped it; it went away by itself; it didn't start. */
    reason: 'by-you' | 'crashed' | 'failed' | 'timeout';
    detail?: string;
};

// Older commands can print an Effect report on stdout, with the explanation on top and
// stack frames below it. Only the explanation belongs in Settings.
export function daemonProblem(text: string): string | undefined {
    const lines = text.split(/\r?\n/).map((line) => line.trim());
    const report = lines.findLast((line) => /^\[[\d:.]+\] (?:ERROR|FATAL)\b/.test(line));
    const line = report ?? lines.find((s) => s && !/^(?:at\s|\[[\d:.]+\] |Caused by:)/.test(s));
    const message = line
        ?.replace(/^\[[\d:.]+\] (?:ERROR|FATAL) \(#\d+\):\s*/, '')
        .replace(/^(?:sedge|DaemonUnavailable|Error):\s*/, '')
        .trim();
    if (!message || /\$bunfs|Effect\.fn|^at\s/.test(message)) return;
    return message;
}

export const noReply = {
    reason: 'timeout',
    detail: 'Sedge will reconnect automatically. If this continues, check logs/daemon.log.',
} as const;

export function startupProblem(result: { code: number | null; stdout: string; stderr: string }) {
    const detail = daemonProblem(result.stderr) ?? daemonProblem(result.stdout);
    if (
        result.code === null ||
        /^(?:No response yet\b|The daemon did not (?:re)?start\b)/i.test(detail ?? '')
    )
        return noReply;
    return {
        reason: 'failed',
        detail: detail ?? 'Check logs/daemon.log in your sedge folder.',
    } as const;
}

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
    if (
        input.starting > 0 ||
        origin === 'starting' ||
        origin === 'checking' ||
        (connection === 'connected' && origin !== 'failed')
    )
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
    startLabel?: string;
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
                    : 'Waiting for the background service to respond.',
            actions: [],
            dot: 'busy',
        };
    if (view.reason === 'timeout')
        return {
            title: 'No response yet',
            detail: view.detail ?? noReply.detail,
            actions: ['start'],
            startLabel: 'Try again',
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
