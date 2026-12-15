import { BunRuntime, BunServices } from '@effect/platform-bun';
import { sedgePaths, VERSION } from '@sedge-hq/core';
import {
    checkService,
    detectInstallMethod,
    installService,
    openSecretStore,
    runDaemon,
    startDaemon,
    uninstallService,
} from '@sedge-hq/daemon';
import { Console, Effect, Option } from 'effect';
import { Argument, Command, Flag } from 'effect/cli';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Daemon, DaemonLive, isListening, startAndWait, waitUntil } from './client';
import { loadPi } from './load-pi';
import { OFFICIAL, connectorList, packageSpec } from '@sedge-hq/protocol';
import { isSedgeHome } from './sedge-home';
import { TABS } from './tabs';

const paths = sedgePaths();

/** Runs `use` with a connected daemon; the connection closes when `use` finishes. */
const withDaemon = <A, E, R>(
    use: (daemon: Daemon['Service']) => Effect.Effect<A, E, R>,
    options: { readonly autostart: boolean } = { autostart: true },
) =>
    Effect.gen(function* () {
        return yield* use(yield* Daemon);
    }).pipe(Effect.provide(DaemonLive(paths, options)));

/** Says why on stderr and exits non-zero, without a stack trace. */
const refuse = (message: string) =>
    Console.error(message).pipe(Effect.andThen(Effect.sync(() => void (process.exitCode = 1))));

/**
 * `sedge` itself opens the TUI (main.ts runs it without this parser). Its flags are here so
 * completions offer them; `sedge pi --help` lists the rest of the agent's options.
 */
const sedge = Command.make(
    'sedge',
    {
        print: Flag.String('print').pipe(
            Flag.withAlias('p'),
            Flag.withDescription('Print one reply to this prompt and exit'),
            Flag.optional,
        ),
        model: Flag.String('model').pipe(
            Flag.withDescription('The model for this session, as provider/model'),
            Flag.optional,
        ),
        thinking: Flag.Literals('thinking', [
            'off',
            'minimal',
            'low',
            'medium',
            'high',
            'xhigh',
            'max',
        ]).pipe(Flag.withDescription('How hard the model thinks'), Flag.optional),
        continue: Flag.Boolean('continue').pipe(
            Flag.withAlias('c'),
            Flag.withDescription('Continue the last session'),
            Flag.withDefault(false),
        ),
        resume: Flag.Boolean('resume').pipe(
            Flag.withAlias('r'),
            Flag.withDescription('Pick a session to resume'),
            Flag.withDefault(false),
        ),
    },
    () => Console.log('Run `sedge` to open the TUI; `sedge --help` lists the commands.'),
).pipe(Command.withDescription('An always-on, event-driven agent that lives on your machine.'));

const connectors = Command.make(
    'connectors',
    {
        words: Argument.String('words').pipe(
            Argument.withDescription('Service or task, like rain or price drop'),
            Argument.variadic(),
        ),
    },
    ({ words }) => {
        const result = connectorList(words.join(' '));
        return Console.log(
            result
                ? result +
                      '\n\nUse /connectors in a chat to set one up, or sedge install <name> to install its package.'
                : 'No connectors matched. Try sedge connectors to see all channels and signals.',
        );
    },
).pipe(
    Command.withDescription(
        'Find official channels and signals without connecting to the internet.',
    ),
);

/** `sedge dash`: main.ts opens it straight away; this gives it help and completions. */
const dash = Command.make(
    'dash',
    {
        tab: Argument.Literals('tab', TABS).pipe(
            Argument.withDescription('The tab to open on'),
            Argument.optional,
        ),
        agent: Argument.String('agent').pipe(
            Argument.withDescription("Show only this agent's share"),
            Argument.optional,
        ),
    },
    ({ tab, agent }) =>
        Effect.promise(async () => {
            const { runDash } = await import('./dash');
            runDash(paths, [...Option.toArray(tab), ...Option.toArray(agent)]);
        }),
).pipe(
    Command.withDescription(
        'The dashboard, full screen: agents, inbox, runs, outbox, timers, memory, logs. ← → switch tabs, a picks an agent, q closes',
    ),
);

/** `sedge pi …` is pi's own CLI (main.ts hands it over); this names it for help and completions. */
const pi = Command.make(
    'pi',
    {
        command: Argument.Literals('command', [
            'install',
            'remove',
            'list',
            'config',
            'mcp',
            'update',
        ]).pipe(Argument.withDescription("pi's command"), Argument.optional),
    },
    () => Console.log("pi's commands run as `sedge pi <command>`; `sedge pi --help` lists them."),
).pipe(
    Command.withDescription(
        "pi's own commands: install, remove, list, config, mcp, update --extensions",
    ),
);

/** `sedge start`: make sure the daemon is running. `--foreground` is the daemon itself. */
const start = Command.make(
    'start',
    {
        foreground: Flag.Boolean('foreground').pipe(
            Flag.withDescription('Run the daemon in this process instead of in the background'),
            Flag.withDefault(false),
        ),
        service: Flag.Boolean('service').pipe(
            Flag.withDescription(
                'Also start it at login (launchd on macOS, systemd on Linux, the Run key on Windows)',
            ),
            Flag.withDefault(false),
        ),
    },
    Effect.fn(function* ({ foreground, service }) {
        if (service) {
            yield* checkService;
            const wasRunning = yield* isListening(paths);
            if (wasRunning) {
                yield* withDaemon(({ client }) => client.Shutdown({ restart: false }), {
                    autostart: false,
                });
                yield* waitUntil(paths, false);
            }
            const file = yield* startAndWait(
                paths,
                installService(paths).pipe(
                    Effect.tapError(() => (wasRunning ? startDaemon(paths) : Effect.void)),
                ),
            );
            return yield* Console.log(`Installed ${file}; sedge now starts at login.`);
        }
        if (!foreground) {
            return yield* withDaemon(({ info }) =>
                Console.log(`sedge ${info.version} running (pid ${info.pid}) on ${paths.socket}`),
            );
        }
        const restart = yield* runDaemon(paths, { loadPi }).pipe(
            Effect.catchTag('DaemonAlreadyRunning', (error) =>
                Effect.fail(new Error(`Another daemon is already running (pid ${error.pid}).`)),
            ),
        );
        // Under launchd/systemd the supervisor relaunches us; otherwise we hand over ourselves.
        if (restart && !process.env.SEDGE_SUPERVISED) {
            yield* startDaemon(paths, { SEDGE_REPLACES_PID: String(process.pid) });
        }
        // Everything is closed by now, but pi's MCP connections and HTTP agents can hold the
        // event loop open; a daemon that said "Stopping" must actually be gone.
        return yield* Effect.sync(() => process.exit(0));
    }),
).pipe(Command.withDescription('Start the background daemon'));

const stop = Command.make(
    'stop',
    {},
    Effect.fn(function* () {
        yield* uninstallService;
        if (!(yield* isListening(paths))) return yield* Console.log('The daemon is not running.');
        yield* withDaemon(({ client }) => client.Shutdown({ restart: false }), {
            autostart: false,
        });
        yield* waitUntil(paths, false);
        yield* Console.log('Stopped.');
    }),
).pipe(
    Command.withDescription('Stop the daemon after its current run (and remove the login service)'),
);

const pack = async (dir: string, destination: string): Promise<string> => {
    const proc = Bun.spawn(
        [process.execPath, 'pm', 'pack', '--destination', destination, '--quiet'],
        { cwd: dir, env: { ...process.env, BUN_BE_BUN: '1' }, stdout: 'pipe', stderr: 'inherit' },
    );
    const [code, out] = await Promise.all([proc.exited, new Response(proc.stdout).text()]);
    if (code !== 0) throw new Error(`Could not pack ${dir}`);
    return resolve(destination, out.trim().split('\n').pop()!);
};

const readJson = <A>(path: string) =>
    readFile(path, 'utf8').then(
        (text) => JSON.parse(text) as A,
        () => undefined,
    );

interface Manifest {
    readonly name?: string;
    readonly dependencies?: Record<string, string>;
    readonly workspaces?: ReadonlyArray<string> | { readonly packages?: ReadonlyArray<string> };
    overrides?: Record<string, string>;
}

/** The packages of the monorepo `dir` is in, by name, so `workspace:` dependencies can be found. */
const workspacePackages = async (dir: string) => {
    for (let current = dirname(dir); dirname(current) !== current; current = dirname(current)) {
        const root = await readJson<Manifest>(join(current, 'package.json'));
        const globs = Array.isArray(root?.workspaces)
            ? root.workspaces
            : ((root?.workspaces as { packages?: ReadonlyArray<string> } | undefined)?.packages ??
              []);
        if (globs.length === 0) continue;
        const found = new Map<string, string>();
        for (const glob of globs) {
            for await (const file of new Bun.Glob(`${glob}/package.json`).scan({ cwd: current })) {
                const pkg = await readJson<Manifest>(join(current, file));
                if (pkg?.name) found.set(pkg.name, dirname(join(current, file)));
            }
        }
        return found;
    }
    return new Map<string, string>();
};

/**
 * A package folder (one you're writing, or one inside a monorepo) is packed first, the way it would
 * be published: `workspace:` references become versions, and only its published files go in. The
 * workspace packages it depends on are packed too and pinned through `overrides`, so a package can
 * be tried before any of it is on npm. Tarballs are kept in ~/.sedge/packages/local.
 */
const localPackage = async (name: string): Promise<string | undefined> => {
    const dir = resolve(name);
    const manifest = await readJson<Manifest>(join(dir, 'package.json'));
    if (!manifest) return undefined;
    const local = join(paths.packages, 'local');
    await mkdir(local, { recursive: true });
    const destination = await mkdtemp(join(tmpdir(), 'sedge-pack-'));
    try {
        const keep = async (tarball: string) => {
            const kept = join(local, basename(tarball));
            await rename(tarball, kept).catch(() => copyFile(tarball, kept));
            return kept;
        };

        const siblings = await workspacePackages(dir);
        const overrides: Record<string, string> = {};
        const visit = async (deps: Record<string, string> | undefined) => {
            for (const [dep, range] of Object.entries(deps ?? {})) {
                const sibling = siblings.get(dep);
                if (!range.startsWith('workspace:') || !sibling || overrides[dep]) continue;
                overrides[dep] = `file:${await keep(await pack(sibling, destination))}`;
                await visit(
                    (await readJson<Manifest>(join(sibling, 'package.json')))?.dependencies,
                );
            }
        };
        await visit(manifest.dependencies);
        if (Object.keys(overrides).length > 0) {
            const file = join(paths.packages, 'package.json');
            const project = (await readJson<Manifest>(file)) ?? {};
            project.overrides = { ...project.overrides, ...overrides };
            await writeFile(file, `${JSON.stringify(project, null, 4)}\n`);
        }
        return await keep(await pack(dir, destination));
    } finally {
        await rm(destination, { recursive: true, force: true });
    }
};

/**
 * `sedge install telegram`: adds a package of channels and signals to ~/.sedge/packages, a small npm
 * project of its own. The binary installs it by running as Bun (`BUN_BE_BUN`), so neither npm nor
 * Bun has to be on the machine. A running daemon picks the new types up straight away.
 */
const install = Command.make(
    'install',
    {
        name: Argument.String('package').pipe(
            Argument.withDescription('A package: "telegram", a full npm name, or a folder path'),
        ),
    },
    Effect.fn(function* ({ name }) {
        const manifest = join(paths.packages, 'package.json');
        yield* Effect.promise(async () => {
            await mkdir(paths.packages, { recursive: true });
            await readFile(manifest).catch(() =>
                writeFile(
                    manifest,
                    `${JSON.stringify({ name: 'sedge-packages', private: true }, null, 4)}\n`,
                ),
            );
        });
        const packed = yield* Effect.promise(() => localPackage(name));
        const spec = packed ?? packageSpec(name);
        const result = yield* Effect.promise(async () => {
            // A new connector can live in a package the user installed before updating sedge.
            // Bun caches the old latest tag, even when passed @latest explicitly.
            const bare = spec.replace(/@latest$/, '');
            const official =
                bare.startsWith('@sedge-hq/') && OFFICIAL.has(bare.slice('@sedge-hq/'.length));
            const refresh = official && (await readJson<Manifest>(manifest))?.dependencies?.[bare];
            const proc = Bun.spawn(
                [process.execPath, 'add', ...(refresh ? ['--no-cache'] : []), spec],
                {
                    cwd: paths.packages,
                    env: { ...process.env, BUN_BE_BUN: '1' },
                    stdout: 'ignore',
                    stderr: 'inherit',
                },
            );
            let expired = false;
            const timer = setTimeout(() => {
                expired = true;
                proc.kill();
            }, 120_000);
            try {
                const code = await proc.exited;
                return { code, expired };
            } finally {
                clearTimeout(timer);
            }
        });
        if (result.expired)
            return yield* refuse(
                'Installing ' +
                    spec +
                    ' took too long. Check your internet connection and try again.',
            );
        if (result.code !== 0) return yield* refuse(`Could not install ${spec}`);
        if (yield* isListening(paths)) {
            const types = yield* withDaemon(({ client }) =>
                client.ReloadKinds().pipe(Effect.andThen(client.Kinds())),
            );
            return yield* Console.log(
                `Installed ${spec}. Kinds: ${types.map((t) => `${t.name} (${t.type})`).join(', ')}`,
            );
        }
        yield* Console.log(`Installed ${spec}.`);
    }),
).pipe(Command.withDescription('Install a package of channels and signals (e.g. telegram)'));

/**
 * `sedge uninstall telegram`: removes a package `sedge install` added. A package whose kinds are
 * still connected stays: disconnecting them first is what deletes their settings and secrets.
 */
const uninstallPackage = Effect.fn(function* (name: string) {
    const manifest = yield* Effect.promise(() =>
        readJson<Manifest>(join(paths.packages, 'package.json')),
    );
    const installed = Object.keys(manifest?.dependencies ?? {});
    const dependency = [packageSpec(name), name].find((n) => installed.includes(n));
    if (!dependency) {
        return yield* refuse(
            `${name} isn't installed. Installed: ${installed.join(', ') || 'nothing'}.`,
        );
    }
    const [kinds, connections] = yield* withDaemon(({ client }) =>
        Effect.all([client.Kinds(), client.Connections()]),
    );
    const provided = new Set(kinds.filter((k) => k.origin === dependency).map((k) => k.name));
    const inUse = connections.filter((c) => provided.has(c.kind)).map((c) => c.name);
    if (inUse.length > 0) {
        return yield* refuse(
            `${dependency} is still connected as ${inUse.join(', ')}. Disconnect ${inUse.length === 1 ? 'it' : 'them'} first.`,
        );
    }
    const code = yield* Effect.promise(async () => {
        const proc = Bun.spawn([process.execPath, 'remove', dependency], {
            cwd: paths.packages,
            env: { ...process.env, BUN_BE_BUN: '1' },
            stdout: 'ignore',
            stderr: 'inherit',
        });
        return proc.exited;
    });
    if (code !== 0) return yield* refuse(`Could not uninstall ${dependency}.`);
    yield* withDaemon(({ client }) => client.ReloadKinds());
    yield* Console.log(
        `Uninstalled ${dependency}${provided.size > 0 ? ` (${[...provided].join(', ')})` : ''}.`,
    );
});

const ask = async (question: string) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
        return /^y(es)?$/i.test((await rl.question(question)).trim());
    } finally {
        rl.close();
    }
};

/**
 * `sedge uninstall`: removes sedge from this machine. It stops the daemon and the login service,
 * deletes the secrets it kept in the keychain, and deletes the sedge home (memory, conversations,
 * settings, logs, packages, and the binary of a standalone install). pi's own folder, with your
 * model logins, MCP servers and skills, stays. A package manager's install is removed with the
 * package manager.
 */
const uninstallSedge = Effect.fn(function* (options: {
    readonly yes: boolean;
    readonly keepData: boolean;
}) {
    const method = detectInstallMethod(paths);
    const config = yield* Effect.promise(() =>
        readJson<{
            connections?: Record<string, { secrets?: ReadonlyArray<string> }>;
        }>(paths.config),
    );
    const secretNames = Object.entries(config?.connections ?? {}).flatMap(([name, entry]) =>
        (entry.secrets ?? []).map((field) => `${name}.${field}`),
    );
    const deletable = yield* Effect.promise(() => isSedgeHome(paths.home));
    const removed = [
        'the daemon, and starting it at login',
        ...(options.keepData
            ? method === 'standalone'
                ? [`the sedge binary (${paths.bin})`]
                : []
            : [
                  ...(secretNames.length > 0
                      ? [`${secretNames.length} secret(s) in your keychain`]
                      : []),
                  deletable
                      ? `${paths.home}: memory, conversations, settings, logs, packages${method === 'standalone' ? ', and the sedge binary' : ''}`
                      : `nothing in ${paths.home}: it doesn't look like a sedge home`,
              ]),
    ];
    yield* Console.log(
        `This removes:\n${removed.map((line) => `  - ${line}`).join('\n')}\n\nIt keeps pi's folder (model logins, MCP servers, skills).`,
    );
    if (!options.yes) {
        if (!process.stdin.isTTY) {
            return yield* refuse('Run it in a terminal to confirm, or pass --yes.');
        }
        if (!(yield* Effect.promise(() => ask('Uninstall sedge? [y/N] ')))) {
            return yield* Console.log('Nothing was removed.');
        }
    }

    yield* uninstallService;
    if (yield* isListening(paths)) {
        yield* withDaemon(({ client }) => client.Shutdown({ restart: false }), {
            autostart: false,
        }).pipe(Effect.ignore);
        yield* waitUntil(paths, false);
    }
    if (options.keepData) {
        if (method === 'standalone') {
            yield* Effect.promise(() => rm(paths.bin, { recursive: true, force: true }));
        }
    } else {
        if (secretNames.length > 0) {
            const store = yield* Effect.promise(() => openSecretStore(paths));
            for (const name of secretNames) {
                yield* Effect.promise(() => store.delete(name).catch(() => undefined));
            }
        }
        if (deletable) {
            yield* Effect.promise(() => rm(paths.home, { recursive: true, force: true }));
        }
    }

    const manager = method === 'npm' || method === 'bun' || method === 'pnpm' ? method : undefined;
    yield* Console.log(
        manager
            ? `Done. Remove the command itself with: ${manager} rm -g @sedge-hq/sedge`
            : method === 'standalone'
              ? `Done. If you added ${paths.bin} to your PATH, remove that line from your shell's startup file.`
              : 'Done.',
    );
});

const uninstall = Command.make(
    'uninstall',
    {
        name: Argument.String('package').pipe(
            Argument.withDescription(
                'An installed package ("telegram" or its npm name). Leave it out to uninstall sedge.',
            ),
            Argument.optional,
        ),
        yes: Flag.Boolean('yes').pipe(
            Flag.withDescription("Don't ask before uninstalling sedge"),
            Flag.withDefault(false),
        ),
        keepData: Flag.Boolean('keep-data').pipe(
            Flag.withDescription('Keep the sedge home: memory, conversations, settings, secrets'),
            Flag.withDefault(false),
        ),
    },
    ({ name, yes, keepData }) =>
        Option.isSome(name) ? uninstallPackage(name.value) : uninstallSedge({ yes, keepData }),
).pipe(Command.withDescription('Uninstall a package of channels and signals, or sedge itself'));

const update = Command.make(
    'update',
    {
        check: Flag.Boolean('check').pipe(
            Flag.withDescription('Only report whether an update is available'),
            Flag.withDefault(false),
        ),
    },
    Effect.fn(function* ({ check }) {
        const info = yield* withDaemon(({ client }) => client.CheckUpdate({ apply: !check }));
        if (info.installMethod === 'app')
            return yield* Console.log(
                `sedge ${info.current} is updated with the desktop app: check for updates there.`,
            );
        if (info.problem) return yield* refuse(`Couldn't check for a newer sedge: ${info.problem}`);
        if (!info.latest)
            return yield* Console.log(
                `sedge ${info.current} is up to date (${info.installMethod}).`,
            );
        if (check)
            return yield* Console.log(
                `sedge ${info.latest} is available (you have ${info.current}).`,
            );
        if (!info.applied)
            return yield* Console.log(`Could not install ${info.latest}; see the daemon log.`);
        yield* withDaemon(({ client }) => client.Shutdown({ restart: true }));
        yield* Console.log(
            `Updated to ${info.latest}. The daemon restarts now; a run it cuts short picks up where it stopped.`,
        );
    }),
).pipe(Command.withDescription('Update sedge to the latest release'));

const emit = Command.make(
    'emit',
    {
        signal: Argument.String('signal').pipe(Argument.withDescription('A connected signal')),
        text: Argument.String('text').pipe(Argument.withDescription('What happened')),
        details: Flag.String('details').pipe(
            Flag.withDescription('Details as JSON, for `when` and `per`: \'{"status":"failed"}\''),
            Flag.optional,
        ),
    },
    Effect.fn(function* ({ signal, text, details }) {
        let parsed: unknown;
        if (Option.isSome(details)) {
            try {
                parsed = JSON.parse(details.value);
            } catch {
                return yield* refuse('--details is not JSON.');
            }
        }
        const sent = yield* withDaemon(({ client }) =>
            client
                .Emit({ name: signal, text, ...(parsed === undefined ? {} : { details: parsed }) })
                .pipe(Effect.result),
        );
        if (sent._tag === 'Failure') return yield* refuse(`sedge: ${sent.failure.message}`);
        const verdicts = yield* withDaemon(({ client }) => client.SignalEvents({ name: signal }));
        yield* Console.log(
            verdicts[0] ? `${signal}: ${verdicts[0].outcome}` : `Sent to ${signal}.`,
        );
    }),
).pipe(
    Command.withDescription(
        'Hand a signal an event, as if it had reported it: from a script, a cron job or another program. Its filters and windows apply',
    ),
);

const events = Command.make(
    'events',
    {
        signal: Argument.String('signal').pipe(Argument.withDescription('A connected signal')),
        follow: Flag.Boolean('follow').pipe(
            Flag.withAlias('f'),
            Flag.withDescription('Keep printing new events as they come'),
            Flag.withDefault(false),
        ),
    },
    Effect.fn(function* ({ signal, follow }) {
        const line = (v: { at: number; text: string; outcome: string }) =>
            `${new Date(v.at).toLocaleTimeString()}  ${v.text.split('\n')[0]!.slice(0, 80)}\n          → ${v.outcome}`;
        const read = withDaemon(({ client }) =>
            client.SignalEvents({ name: signal }).pipe(Effect.result),
        );
        const first = yield* read;
        if (first._tag === 'Failure') return yield* refuse(`sedge: ${first.failure.message}`);
        for (const verdict of [...first.success].reverse()) yield* Console.log(line(verdict));
        if (!follow) return;
        let last = first.success[0]?.at ?? 0;
        while (true) {
            yield* Effect.sleep('1 second');
            const next = yield* read;
            if (next._tag === 'Failure') return yield* refuse(`sedge: ${next.failure.message}`);
            const fresh = next.success.filter((v) => v.at > last);
            for (const verdict of [...fresh].reverse()) yield* Console.log(line(verdict));
            if (fresh[0]) last = fresh[0].at;
        }
    }),
).pipe(
    Command.withDescription(
        "A signal's latest events and what became of each: woke the agent, filtered, throttled, held. --follow keeps watching",
    ),
);

const doctorCommand = Command.make('doctor', {}, () =>
    Effect.promise(() => import('./doctor')).pipe(Effect.flatMap((m) => m.doctor)),
).pipe(
    Command.withDescription(
        'Check that sedge is set up right: the config, the daemon, channels and signals, models, the sandbox',
    ),
);

/** `sedge start|stop|update`, parsed and run by Effect's CLI. */
export const runSedgeCommand = () =>
    sedge.pipe(
        Command.withSubcommands([
            start,
            stop,
            update,
            doctorCommand,
            connectors,
            install,
            uninstall,
            emit,
            events,
            dash,
            pi,
        ]),
        Command.run({ version: VERSION }),
        Effect.catchTag('DaemonUnavailable', (error) => refuse(`sedge: ${error.message}`)),
        Effect.provide(BunServices.layer),
        BunRuntime.runMain,
    );
