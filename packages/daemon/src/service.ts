import { selfCommand, sedgePaths, type SedgePaths } from '@sedge-hq/core';
import { Effect } from 'effect';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, win32 } from 'node:path';
import { helperApp } from './helper';

const LABEL = 'dev.sedge.daemon';

const escapeXml = (value: string) =>
    value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

const launchdFile = () => join(homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
const systemdFile = () =>
    join(
        process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'),
        'systemd',
        'user',
        'sedge.service',
    );

const plist = (job: {
    readonly label: string;
    readonly argv: ReadonlyArray<string>;
    readonly env: Readonly<Record<string, string>>;
    readonly keepAlive: boolean;
    readonly interactive: boolean;
    readonly log: string;
}) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key><string>${job.label}</string>
    <key>ProgramArguments</key>
    <array>
${job.argv.map((arg) => `        <string>${escapeXml(arg)}</string>`).join('\n')}
    </array>
    <key>EnvironmentVariables</key>
    <dict>
${Object.entries(job.env)
    .map(
        ([key, value]) =>
            `        <key>${escapeXml(key)}</key><string>${escapeXml(value)}</string>`,
    )
    .join('\n')}
    </dict>
    ${job.interactive ? '<key>ProcessType</key><string>Interactive</string>\n    ' : ''}<key>RunAtLoad</key><true/>
    <key>KeepAlive</key><${job.keepAlive}/>
    <key>StandardOutPath</key><string>${escapeXml(job.log)}</string>
    <key>StandardErrorPath</key><string>${escapeXml(job.log)}</string>
</dict>
</plist>
`;

/** Where a daemon that runs in the background writes what it says. */
export const daemonLog = (paths: SedgePaths) => join(paths.logs, 'daemon.log');

// The desktop waits for replies over a Unix socket. launchd throttles ordinary jobs under
// load, and its Adaptive class can only see XPC requests. Keep terminal services unchanged.
export const launchdPlist = (paths: SedgePaths, fromApp = false) =>
    plist({
        label: LABEL,
        argv: selfCommand('start', '--foreground'),
        env: {
            SEDGE_HOME: paths.home,
            SEDGE_SUPERVISED: '1',
            PATH: process.env.PATH ?? '/usr/bin:/bin',
        },
        keepAlive: true,
        interactive: fromApp,
        log: daemonLog(paths),
    });

/** The jobs `startOnce` makes for this home: one per start. */
const oncePrefix = (home: string) =>
    `${LABEL}.once.${createHash('sha256').update(home).digest('hex').slice(0, 8)}.`;

/**
 * What a daemon started by launchd gets of the starter's environment: all of it, but what says which
 * app or job the starter is, and what XML can't hold.
 */
export const jobEnv = (env: Readonly<Record<string, string | undefined>>) =>
    Object.fromEntries(
        Object.entries(env).filter(
            (entry): entry is [string, string] =>
                entry[1] !== undefined &&
                !/^(XPC_|__CF)/.test(entry[0]) &&
                // eslint-disable-next-line no-control-regex
                !/[\0-\x08\x0b\x0c\x0e-\x1f]/.test(entry.join('')),
        ),
    );

/** The jobs in `launchctl list` under `prefix` whose process has ended. */
export const endedJobs = (list: string, prefix: string) =>
    list
        .split('\n')
        .map((line) => line.split('\t'))
        .filter(([pid, , label]) => pid === '-' && label?.startsWith(prefix))
        .map(([, , label]) => label!);

/**
 * macOS: has launchd load the job `file` describes, through sedge's helper app; false when there's no
 * helper or the job isn't there after it. macOS keeps a quit app's Dock icon ("Running in Background")
 * while anything it started runs, or any job is there that it, or what it started, had launchd load.
 * The helper is opened as an app of its own, so the job isn't the desktop app's.
 */
const loadAsHelper = (file: string, label: string) =>
    Effect.gen(function* () {
        const app = helperApp();
        if (!app) return false;
        if (!(yield* sh(['/usr/bin/open', '-g', '-n', app, '--args', 'load', file]))) return false;
        for (let i = 0; i < 100; i++) {
            if (yield* sh(['launchctl', 'print', `${domain()}/${label}`])) return true;
            yield* Effect.sleep('50 millis');
        }
        return false;
    });

const domain = () => `gui/${process.getuid!()}`;

/**
 * macOS: starts the daemon as a job of launchd's, for this login only, so that it isn't part of the
 * desktop app; false when it can't. It isn't a login item: its file is gone once launchd has read it,
 * and launchd doesn't start it again.
 */
export const startOnce = (paths: SedgePaths, env: Readonly<Record<string, string | undefined>>) =>
    Effect.gen(function* () {
        const prefix = oncePrefix(paths.home);
        const label = `${prefix}${Date.now().toString(36)}`;
        // Earlier starts' jobs stay listed after their process ended.
        for (const ended of endedJobs(yield* output(['launchctl', 'list']), prefix))
            yield* sh(['launchctl', 'bootout', `${domain()}/${ended}`]);
        const file = join(paths.home, `${label}.plist`);
        const job = plist({
            label,
            argv: selfCommand('start', '--foreground'),
            env: jobEnv(env),
            keepAlive: false,
            interactive: true,
            log: daemonLog(paths),
        });
        return yield* Effect.promise(() => writeFile(file, job, { mode: 0o600 })).pipe(
            Effect.andThen(loadAsHelper(file, label)),
            Effect.ensuring(Effect.promise(() => rm(file, { force: true }))),
        );
    });

export const systemdUnit = (paths: SedgePaths) => `[Unit]
Description=Sedge always-on agent

[Service]
ExecStart=${selfCommand('start', '--foreground')
    .map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg))
    .join(' ')}
Environment=SEDGE_HOME=${paths.home}
Environment=SEDGE_SUPERVISED=1
Restart=always
RestartSec=2

[Install]
WantedBy=default.target
`;

const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';

/**
 * Windows: the script the user's Run key starts at login. `sedge` is a console program, so the
 * Run key starts it through Windows Script Host, which runs it hidden: no console window at
 * sign-in. It starts the daemon (`sedge start`, which runs it in the background) with this sedge home.
 */
export const windowsLoginScript = (home: string, command: ReadonlyArray<string>) => {
    const line = command.map((arg) => `"${arg}"`).join(' ');
    const vbs = (value: string) => `"${value.replaceAll('"', '""')}"`;
    return [
        "' sedge starts at login (sedge start --service); sedge stop removes this.",
        'Set shell = CreateObject("WScript.Shell")',
        `shell.Environment("PROCESS")("SEDGE_HOME") = ${vbs(home)}`,
        `shell.Run ${vbs(line)}, 0, False`,
        '',
    ].join('\r\n');
};

/** The Run key's value: Windows Script Host on the login script, quietly. */
export const windowsLoginCommand = (script: string) =>
    `"${win32.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'wscript.exe')}" //B //Nologo "${script}"`;

const windowsLoginFile = (paths: SedgePaths) => join(paths.home, 'start-at-login.vbs');

const sh = (cmd: Array<string>) =>
    Effect.promise(async () => {
        if (!Bun.which(cmd[0]!)) return false;
        const proc = Bun.spawn(cmd, { stdout: 'ignore', stderr: 'ignore' });
        return (await proc.exited) === 0;
    });

const output = (cmd: Array<string>) =>
    Effect.promise(() =>
        new Response(Bun.spawn(cmd, { stdout: 'pipe', stderr: 'ignore' }).stdout).text(),
    );

/** Whether a login service's file (launchd's or systemd's) starts the daemon of this sedge home. */
export const servesHome = (file: string, home: string) =>
    file.includes(`<key>SEDGE_HOME</key><string>${escapeXml(home)}</string>`) ||
    file.split('\n').includes(`Environment=SEDGE_HOME=${home}`);

/**
 * Starts the daemon through this home's login service, when there is one: false without. Started any
 * other way, the two would compete for the lock, and one started by the desktop app belongs to the
 * app: macOS keeps the app's Dock icon for as long as it runs.
 */
export const startLoginService = (paths: SedgePaths) =>
    Effect.gen(function* () {
        const read = (file: string) => Effect.promise(() => readFile(file, 'utf8').catch(() => ''));
        if (process.platform === 'darwin') {
            if (!servesHome(yield* read(launchdFile()), paths.home)) return false;
            const job = `${domain()}/${LABEL}`;
            if (!(yield* sh(['launchctl', 'print', job]))) return false;
            // Nothing to do when launchd has it running already, waiting for the lock.
            yield* sh(['launchctl', 'kickstart', job]);
            return true;
        }
        if (process.platform === 'linux') {
            if (!servesHome(yield* read(systemdFile()), paths.home)) return false;
            return yield* sh(['systemctl', '--user', 'start', 'sedge.service']);
        }
        return false;
    });

/** Check the manager before a running daemon is asked to step aside. */
export const checkService = Effect.gen(function* () {
    if (
        process.platform === 'linux' &&
        !(yield* sh(['systemctl', '--user', 'show', '--property=Version']))
    )
        return yield* Effect.fail(
            new Error(
                'Starting at login needs a running systemd user session. Use sedge start to run in the background instead.',
            ),
        );
});

/**
 * Registers the daemon with the OS so it starts at login and comes back after a crash. A
 * supervised daemon still restarts itself after an update; launchd/systemd simply bring it back
 * if that ever fails.
 */
export const installService = (paths: SedgePaths) =>
    Effect.gen(function* () {
        yield* Effect.promise(() => mkdir(paths.logs, { recursive: true }));
        if (process.platform === 'darwin') {
            const file = join(homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);
            yield* Effect.promise(() =>
                mkdir(join(homedir(), 'Library', 'LaunchAgents'), { recursive: true }),
            );
            yield* sh(['launchctl', 'unload', file]);
            const fromApp = process.env.SEDGE_INSTALLED_BY === 'desktop';
            yield* Effect.promise(() => writeFile(file, launchdPlist(paths, fromApp)));
            yield* sh(['launchctl', 'enable', `${domain()}/${LABEL}`]);
            if (!fromApp || !(yield* loadAsHelper(file, LABEL)))
                yield* sh(['launchctl', 'load', '-w', file]);
            return file;
        }
        if (process.platform === 'linux') {
            const file = systemdFile();
            yield* Effect.promise(() => mkdir(dirname(file), { recursive: true }));
            yield* Effect.promise(() => writeFile(file, systemdUnit(paths)));
            yield* sh(['systemctl', '--user', 'daemon-reload']);
            if (!(yield* sh(['systemctl', '--user', 'enable', '--now', 'sedge.service'])))
                return yield* Effect.fail(
                    new Error(
                        'Could not start sedge at login. Check systemctl --user status sedge.service.',
                    ),
                );
            return file;
        }
        if (process.platform === 'win32') {
            // The user's Run key, no administrator needed; started now the same way.
            const file = windowsLoginFile(paths);
            yield* Effect.promise(() =>
                writeFile(file, windowsLoginScript(paths.home, selfCommand('start'))),
            );
            const ok = yield* sh([
                'reg',
                'add',
                RUN_KEY,
                '/v',
                'sedge',
                '/t',
                'REG_SZ',
                '/d',
                windowsLoginCommand(file),
                '/f',
            ]);
            if (!ok) return yield* Effect.fail(new Error(`Could not write ${RUN_KEY}\\sedge`));
            yield* sh(['wscript.exe', '//B', '//Nologo', file]);
            return `${RUN_KEY}\\sedge`;
        }
        return yield* Effect.fail(
            new Error(`No service manager support for ${process.platform} yet`),
        );
    });

export const uninstallService = Effect.gen(function* () {
    if (process.platform === 'darwin') {
        const file = launchdFile();
        if (
            !servesHome(
                yield* Effect.promise(() => readFile(file, 'utf8').catch(() => '')),
                sedgePaths().home,
            )
        )
            return;
        yield* sh(['launchctl', 'unload', '-w', file]);
        yield* Effect.promise(() => rm(file, { force: true }));
    } else if (process.platform === 'linux') {
        const file = systemdFile();
        if (
            !servesHome(
                yield* Effect.promise(() => readFile(file, 'utf8').catch(() => '')),
                sedgePaths().home,
            )
        )
            return;
        yield* sh(['systemctl', '--user', 'disable', '--now', 'sedge.service']);
        yield* Effect.promise(() => rm(file, { force: true }));
        yield* sh(['systemctl', '--user', 'daemon-reload']);
    } else if (process.platform === 'win32') {
        const file = windowsLoginFile(sedgePaths());
        const entry = yield* output(['reg', 'query', RUN_KEY, '/v', 'sedge']);
        if (entry.toLowerCase().includes(file.toLowerCase()))
            yield* sh(['reg', 'delete', RUN_KEY, '/v', 'sedge', '/f']);
        yield* Effect.promise(() => rm(file, { force: true }));
    }
});
