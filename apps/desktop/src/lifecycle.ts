// sedge in the background, from the app's side. The app uses whatever sedge answers on the socket:
// one the `sedge` command started, one the system starts at login, or one the app started. When
// nothing answers, it starts its own: the `sedge` inside the app (a dev build: the repo's source).
// Start at login is sedge's own login service (`sedge start --service`: launchd on macOS, systemd
// on Linux, the Run key on Windows), so the app and the command never run two. A dev build never
// installs it: on macOS and Linux it writes the launchd job into its throwaway home, where nothing
// loads it, and on Windows it only logs.
import fs from 'fs/promises';
import { effect, signal } from 'nsh';
import { config } from './config';
import { daemonView, viewWords, type Stop } from './daemon-view';
import { prefs, setPref } from './prefs';
import { run, sedgeRun } from './run';
import { daemon, status } from './store';
import { appVersion } from './updates';

const LABEL = 'dev.sedge.daemon';
const DEV_PLIST = `${config.sedgeHome}/home/Library/LaunchAgents/${LABEL}.plist`;

/** Who started the sedge the app is using. */
export const origin = signal<
    'checking' | 'app' | 'command' | 'launchd' | 'none' | 'starting' | 'failed'
>('checking');
export const lastError = signal<string | null>(null);
/**
 * Start at login is sedge's own login service everywhere: launchd on macOS, systemd on Linux, the
 * user's Run key on Windows (`sedge start --service`).
 */
export const loginSupported = signal(config.dev || config.os !== 'linux');
export const changingLogin = signal(false);
async function detectLogin() {
    if (config.dev || config.os !== 'linux') return;
    const result = await run('systemctl', ['--user', 'show', '--property=Version'], {
        timeoutMs: 4000,
    }).catch(() => null);
    loginSupported.set(result?.code === 0);
}

const until = (ok: () => boolean, ms: number) =>
    new Promise<boolean>((resolve) => {
        const start = Date.now();
        const tick = setInterval(() => {
            if (ok() || Date.now() - start > ms) (clearInterval(tick), resolve(ok()));
        }, 150);
    });

async function serviceLoaded() {
    if (config.dev) return false;
    if (config.os === 'linux')
        return (
            (
                await run('systemctl', ['--user', 'is-enabled', '--quiet', 'sedge.service'], {
                    timeoutMs: 4000,
                }).catch(() => null)
            )?.code === 0
        );
    if (config.os === 'windows')
        return (
            (
                await run('reg', [
                    'query',
                    'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
                    '/v',
                    'sedge',
                ]).catch(() => ({ code: 1 }))
            ).code === 0
        );
    if (config.os !== 'macos') return false;
    const uid = (await run('id', ['-u'])).stdout.trim();
    return (
        (await run('launchctl', ['print', `gui/${uid}/${LABEL}`]).catch(() => ({ code: 1 })))
            .code === 0
    );
}

/** Why sedge last stopped, and when (null while it runs, or before it ever did). */
export const stopInfo = signal<Stop | null>(null);
/** The start the app is making now: 0 when none, 1 at launch, more when it recovers. */
export const starting = signal(0);

/** sedge's state as the Settings card, the status dot and the overview all show it. */
export const daemonNow = () =>
    daemonView({
        connection: daemon.status(),
        status: status(),
        origin: origin(),
        stop: stopInfo(),
        starting: starting(),
    });
export const daemonWords = () => viewWords(daemonNow());

/** The end of sedge's own log, where a start that failed or a crash says why. */
async function logTail(lines = 12) {
    const file = config.join(config.sedgeHome, 'logs', 'daemon.log');
    const text = (await fs.readFile(file, 'utf8').catch(() => '')) as string;
    return { file, tail: text.trimEnd().split('\n').slice(-lines).join('\n') };
}

/** Starts the sedge inside the app (`sedge start`), logging the command and how it ended. */
async function startDaemon(why: string, attempt = 1): Promise<boolean> {
    starting.set(attempt);
    origin.set('starting');
    const command = [config.sedge.command, ...config.sedge.prefix, 'start'].join(' ');
    console.log(`daemon: starting (${why}, try ${attempt}): ${command}`);
    const r = await sedgeRun(['start'], 60_000).catch((e) => ({
        code: 1,
        stdout: '',
        stderr: String(e),
    }));
    const pid = Number(/pid (\d+)/.exec(r.stdout)?.[1] ?? 0);
    console.log(
        `daemon: start exited ${r.code}${pid ? ` (pid ${pid})` : ''}${r.stderr.trim() ? `; stderr: ${r.stderr.trim().slice(-600)}` : ''}`,
    );
    if (r.code !== 0 || !pid) {
        const reason = (r.stderr || r.stdout).trim().split('\n').pop() || "it didn't say why";
        const log = await logTail();
        console.warn(`daemon: didn't start; the end of ${log.file}:\n${log.tail || '(empty)'}`);
        starting.set(0);
        origin.set('failed');
        lastError.set(reason);
        stopInfo.set({ at: Date.now(), reason: 'failed', detail: reason });
        return false;
    }
    setPref('daemonPid', pid);
    const up = await until(() => daemon.status() === 'connected' && !!status(), 15_000);
    starting.set(0);
    if (!up) {
        const log = await logTail();
        console.warn(`daemon: started but never answered; the end of ${log.file}:\n${log.tail}`);
        origin.set('failed');
        stopInfo.set({
            at: Date.now(),
            reason: 'failed',
            detail: `it never answered (see ${log.file})`,
        });
        return false;
    }
    stopInfo.set(null);
    await classify();
    return true;
}

/** Uses a sedge that is already running, or starts the app's own. */
export async function ensureDaemon() {
    void detectLogin();
    watchDaemon();
    if (await until(() => daemon.status() === 'connected' && !!status(), 3000)) return classify();
    await startDaemon('none was running at launch');
}

// Stopped on purpose (Stop, quitting with "stop sedge too"), or a restart sedge does itself: not a
// crash to recover from.
let stoppedOnPurpose = false;
let restartingUntil = 0;
let recoveries = 0;
let watching = false;

/**
 * Follows the connection: a sedge that goes away by itself is started again, twice at most (after
 * 3 and then 15 seconds), unless it was stopped on purpose; each time is logged.
 */
function watchDaemon() {
    if (watching) return;
    watching = true;
    let was = daemon.status();
    let healthy: ReturnType<typeof setTimeout> | undefined;
    effect(() => {
        const now = daemon.status();
        if (now === was) return;
        const before = was;
        was = now;
        if (now === 'connected') {
            // Up for two minutes: a later crash gets its two tries again.
            clearTimeout(healthy);
            healthy = setTimeout(() => (recoveries = 0), 120_000);
            return;
        }
        if (before !== 'connected' || now !== 'offline') return;
        clearTimeout(healthy);
        if (stoppedOnPurpose) {
            console.log('daemon: stopped on purpose');
            stopInfo.set({ at: Date.now(), reason: 'by-you' });
            origin.set('none');
            return;
        }
        if (Date.now() < restartingUntil) return console.log('daemon: restarting itself');
        void logTail().then(({ file, tail }) => {
            const last = tail.split('\n').filter(Boolean).pop();
            console.warn(`daemon: went away by itself; the end of ${file}:\n${tail || '(empty)'}`);
            stopInfo.set({ at: Date.now(), reason: 'crashed', detail: last });
            origin.set('none');
            if (recoveries >= 2)
                return console.warn('daemon: not starting it again (twice already)');
            const attempt = ++recoveries;
            setTimeout(
                () => {
                    if (daemon.status() !== 'connected' && !stoppedOnPurpose)
                        void startDaemon('it went away', attempt + 1);
                },
                attempt === 1 ? 3000 : 15_000,
            );
        });
    });
}

/** Start: the sedge inside the app, now (the card's Start). */
export async function startNow() {
    stoppedOnPurpose = false;
    recoveries = 0;
    await startDaemon('you asked');
}

/** Stop: sedge stops after its current run and stays stopped until you start it. */
export async function stopNow() {
    stoppedOnPurpose = true;
    console.log('daemon: stopping (you asked)');
    await daemon
        .call('Shutdown', { restart: false })
        .catch((e) => console.warn(`daemon: stop: ${String(e)}`));
}

/** Restart: sedge restarts itself into the same binary. */
export async function restartNow() {
    restartingUntil = Date.now() + 60_000;
    console.log('daemon: restarting (you asked)');
    await daemon
        .call('Shutdown', { restart: true })
        .catch((e) => console.warn(`daemon: restart: ${String(e)}`));
}

/** The app is quitting and stops sedge with it: not a crash. */
export const stoppingWithTheApp = () => {
    stoppedOnPurpose = true;
};

async function classify() {
    const info = status()?.info;
    const service = await serviceLoaded();
    if (
        !config.dev &&
        !changingLogin() &&
        (service || prefs().startAtLogin !== undefined) &&
        prefs().startAtLogin !== service
    )
        setPref('startAtLogin', service);
    origin.set(
        originOf({
            pid: info?.pid,
            installMethod: info?.installMethod,
            started: prefs().daemonPid,
            service,
        }),
    );
    await restartIfOlder();
}

/**
 * Who runs the sedge that answered: the app, when it's the one the app started or the app's own
 * sedge (installMethod), which keeps saying so after it restarted itself under a new pid; its
 * login service; or else the terminal's.
 */
export const originOf = (it: {
    readonly pid?: number | undefined;
    readonly installMethod?: string | undefined;
    readonly started?: number | undefined;
    readonly service: boolean;
}): 'app' | 'launchd' | 'command' => {
    if (it.pid && it.pid === it.started) return 'app';
    if (it.service) return 'launchd';
    return it.installMethod === 'app' ? 'app' : 'command';
};

/** "0.18.0" > "0.17.2". */
export const newer = (a: string, b: string) => {
    const [x, y] = [a, b].map((v) => v.split(/[.-]/).map((n) => Number(n) || 0));
    for (let i = 0; i < 3; i++)
        if ((x![i] ?? 0) !== (y![i] ?? 0)) return (x![i] ?? 0) > (y![i] ?? 0);
    return false;
};

/**
 * After the app updated, the sedge it started (or its login service, which runs the bundled one)
 * is still the old version: it restarts into the new binary, once its current run is done. Until
 * it does, what the new version added fails ("Unknown request tag"). A sedge you started from the
 * terminal is yours, and stays.
 */
async function restartIfOlder() {
    const running = status()?.info.version;
    const mine = appVersion();
    if (!running || !mine || config.dev) return;
    if (origin() !== 'app' && origin() !== 'launchd') return;
    if (!newer(mine, running)) return;
    restartingUntil = Date.now() + 120_000;
    console.log(`daemon: restarting ${running} into ${mine}`);
    await daemon.call('Shutdown', { restart: true }).catch(() => undefined);
}

export const originWords = () =>
    ({
        checking: 'Looking for sedge…',
        app: 'Started by this app.',
        command: 'Started by the sedge command; the app uses that one.',
        launchd: 'Started at login; the app uses that one.',
        none: 'Not running.',
        starting: 'Starting sedge…',
        failed: `Couldn't start: ${lastError() ?? 'unknown error'}`,
    })[origin()];

/**
 * Start at login: sedge's login service. Turning it off removes the service, which stops sedge;
 * the app starts it again without one.
 */
export async function setStartAtLogin(on: boolean, replace = false) {
    if (changingLogin() || (!loginSupported() && on)) return;
    if (config.dev) {
        setPref('startAtLogin', on);
        // Never a real login item from a dev build: the job is written where nothing loads it.
        if (config.os === 'windows') {
            console.log(`login: a dev build doesn't start sedge at login (asked: ${on})`);
            return;
        }
        if (on)
            await run('mkdir', ['-p', DEV_PLIST.slice(0, DEV_PLIST.lastIndexOf('/'))]).then(() =>
                run('touch', [DEV_PLIST]),
            );
        else await run('rm', ['-f', DEV_PLIST]);
        return;
    }
    changingLogin.set(true);
    try {
        if (!replace && on === (await serviceLoaded())) {
            setPref('startAtLogin', on);
            return;
        }
        restartingUntil = Date.now() + 60_000;
        const result = await sedgeRun(on ? ['start', '--service'] : ['stop'], 60_000);
        if (result.code !== 0)
            throw new Error(
                (result.stderr || result.stdout).trim().split('\n').filter(Boolean)[0] ||
                    'Could not change start at login.',
            );
        setPref('startAtLogin', on);
        if (!on) await startDaemon('start at login turned off');
        else {
            await until(() => daemon.status() === 'connected' && !!status(), 15_000);
            await classify();
        }
    } catch (error) {
        if (daemon.status() === 'offline' && !stoppedOnPurpose)
            await startDaemon('could not change start at login');
        throw error;
    } finally {
        changingLogin.set(false);
        restartingUntil = 0;
    }
}
