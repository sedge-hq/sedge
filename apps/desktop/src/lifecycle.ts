// sedge in the background, from the app's side. The app uses whatever sedge answers on the socket:
// one the `sedge` command started, one the system starts at login, or one the app started. When
// nothing answers, it starts its own: the `sedge` inside the app (a dev build: the repo's source).
// Start at login is sedge's own login service (`sedge start --service`: launchd on macOS, systemd
// on Linux, the Run key on Windows), so the app and the command never run two. A dev build never
// installs it: on macOS and Linux it writes the launchd job into its throwaway home, where nothing
// loads it, and on Windows it only logs.
import { signal } from 'nsh';
import { config } from './config';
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
export const loginSupported = true;

const until = (ok: () => boolean, ms: number) =>
    new Promise<boolean>((resolve) => {
        const start = Date.now();
        const tick = setInterval(() => {
            if (ok() || Date.now() - start > ms) (clearInterval(tick), resolve(ok()));
        }, 150);
    });

async function serviceLoaded() {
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

/** Uses a sedge that is already running, or starts the app's own. */
export async function ensureDaemon() {
    if (await until(() => daemon.status() === 'connected' && !!status(), 3000)) return classify();
    origin.set('starting');
    const r = await sedgeRun(['start'], 60_000).catch((e) => ({
        code: 1,
        stdout: '',
        stderr: String(e),
    }));
    const pid = Number(/pid (\d+)/.exec(r.stdout)?.[1] ?? 0);
    if (r.code !== 0 || !pid) {
        origin.set('failed');
        lastError.set((r.stderr || r.stdout).trim().split('\n').pop() ?? "It didn't start.");
        return;
    }
    setPref('daemonPid', pid);
    if (await until(() => daemon.status() === 'connected' && !!status(), 15_000)) await classify();
}

async function classify() {
    const pid = status()?.info.pid;
    if (pid && pid === prefs().daemonPid) origin.set('app');
    else origin.set((await serviceLoaded()) ? 'launchd' : 'command');
    await restartIfOlder();
}

/** "0.18.0" > "0.17.2". */
const newer = (a: string, b: string) => {
    const [x, y] = [a, b].map((v) => v.split(/[.-]/).map((n) => Number(n) || 0));
    for (let i = 0; i < 3; i++)
        if ((x![i] ?? 0) !== (y![i] ?? 0)) return (x![i] ?? 0) > (y![i] ?? 0);
    return false;
};

/**
 * After the app updated, the sedge it started (or its login service, which runs the bundled one)
 * is still the old version: it restarts into the new binary, once its current run is done. A
 * sedge you started from the terminal is yours, and stays.
 */
async function restartIfOlder() {
    const running = status()?.info.version;
    const mine = appVersion();
    if (!running || !mine || config.dev) return;
    if (origin() !== 'app' && origin() !== 'launchd') return;
    if (!newer(mine, running)) return;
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
export async function setStartAtLogin(on: boolean) {
    setPref('startAtLogin', on);
    if (!loginSupported) return;
    if (config.dev) {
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
    if (on) await sedgeRun(['start', '--service'], 60_000);
    else {
        await sedgeRun(['stop'], 60_000);
        await ensureDaemon();
    }
}
