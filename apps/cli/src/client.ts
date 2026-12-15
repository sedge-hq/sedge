import { BunSocket } from '@effect/platform-bun';
import { compareVersions, isDevBuild, type SedgePaths, VERSION } from '@sedge-hq/core';
import { daemonLog, startDaemon } from '@sedge-hq/daemon';
import { type DaemonInfo, PROTOCOL, SedgeRpcs } from '@sedge-hq/protocol';
import { Context, Effect, Layer, Schema } from 'effect';
import { RpcClient, RpcSerialization } from 'effect/rpc';
import { stat } from 'node:fs/promises';
import { createConnection } from 'node:net';

export class DaemonUnavailable extends Schema.TaggedError<DaemonUnavailable>()(
    'DaemonUnavailable',
    {
        message: Schema.String,
    },
) {}

/** True when something is accepting connections on the daemon's socket right now. */
export const isListening = (paths: SedgePaths) =>
    Effect.callback<boolean>((resume) => {
        const socket = createConnection({ path: paths.socket });
        const done = (alive: boolean) => resume(Effect.succeed(alive));
        // A graceful close, so the daemon doesn't log every probe as a reset connection.
        socket.once('connect', () => {
            socket.end();
            done(true);
        });
        socket.once('error', () => {
            socket.destroy();
            done(false);
        });
        return Effect.sync(() => socket.destroy());
    });

// Starting after an update (including the handoff from the old process) can take longer
// than stopping. The TUI waits here off its startup path, just like the start command.
const waitUntil = (paths: SedgePaths, listening: boolean) =>
    Effect.gen(function* () {
        while ((yield* isListening(paths)) !== listening) yield* Effect.sleep('100 millis');
        return true;
    }).pipe(
        Effect.timeoutOrElse({
            duration: listening ? '60 seconds' : '10 seconds',
            orElse: () => Effect.succeed(false),
        }),
    );

const makeClient = RpcClient.make(SedgeRpcs);
export type Client = Effect.Success<typeof makeClient>;

const noResponse = (paths: SedgePaths) =>
    new DaemonUnavailable({ message: `No response yet. Check ${daemonLog(paths)}.` });

// A failed start can release the lock before the first socket probe. Only look for errors
// written by this launch, including when the daemon rotated the log. Never echo log contents.
const launchFailure = async (paths: SedgePaths) => {
    const log = daemonLog(paths);
    const before = await stat(log).catch(() => undefined);
    return async () => {
        if (await Bun.file(paths.lock).exists()) return;
        const now = await stat(log).catch(() => undefined);
        if (!now) return;
        const offset = before?.ino === now.ino ? before.size : 0;
        if (now.size <= offset) return;
        const tail = await Bun.file(log)
            .slice(Math.max(offset, now.size - 16384), now.size)
            .text()
            .catch(() => '');
        const error = /^\[[\d:.]+\] (?:ERROR|FATAL) \(#\d+\): (.*)$/m.exec(tail)?.[1];
        if (!error) return;
        if (error.startsWith('SyntaxError: JSON Parse'))
            return `Invalid JSON. Check ${paths.config} and ${log}.`;
        if (/\bENOSPC\b/.test(error))
            return 'Out of disk space. Free some space and start sedge again.';
        return `The service exited during startup. Check ${log}.`;
    };
};

/** Allow a slow start, but don't make someone wait a minute for an error we already have. */
export const startAndWait = <A, E, R>(paths: SedgePaths, launch: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
        const failure = yield* Effect.promise(() => launchFailure(paths));
        const result = yield* launch;
        const exited = Effect.gen(function* () {
            while (true) {
                yield* Effect.sleep('1 second');
                const message = yield* Effect.promise(failure);
                if (message) return yield* new DaemonUnavailable({ message });
            }
        });
        if (!(yield* Effect.raceFirst(waitUntil(paths, true), exited)))
            return yield* noResponse(paths);
        return result;
    });

// The socket can open before the daemon can answer a request.
const hello = (client: Client, paths: SedgePaths) =>
    client.Hello().pipe(
        Effect.timeoutOrElse({
            duration: '30 seconds',
            orElse: () => Effect.fail(noResponse(paths)),
        }),
    );

export class Daemon extends Context.Service<
    Daemon,
    { readonly client: Client; readonly info: DaemonInfo }
>()('sedge/cli/Daemon') {}

/** The socket lives as long as the caller's scope, not just until the client is built. */
const connect = (paths: SedgePaths) =>
    Effect.gen(function* () {
        const protocol = yield* Layer.build(
            // Give Hello its full deadline before a missed ping can turn a slow start
            // into a generic socket read error. Pings still go out every five seconds.
            RpcClient.layerProtocolSocket({ pingTimeout: '35 seconds' }).pipe(
                Layer.provide(RpcSerialization.layerNdjson),
                Layer.provide(BunSocket.layerNet({ path: paths.socket })),
            ),
        );
        return yield* makeClient.pipe(Effect.provideContext(protocol));
    });

interface Build {
    readonly version: string;
    /** Left out by daemons from before it was told. */
    readonly protocol?: DaemonInfo['protocol'] | undefined;
}

/**
 * What a client does with the daemon that runs: an older one is replaced (the binary was updated
 * underneath it), a newer one is used as it is, or can't be when it speaks another protocol. Never
 * replaced: two sedges on one machine (the terminal's and the app's) would undo each other's updates.
 */
export const daemonFor = (mine: Build, running: Build, dev: boolean) => {
    const same = running.protocol === mine.protocol;
    if (dev) return same ? 'use' : 'replace';
    const age = compareVersions(running.version, mine.version);
    if (age < 0) return 'replace';
    if (same) return 'use';
    return age > 0 ? 'too new' : 'replace';
};

/**
 * The client never runs the agent itself: it finds the daemon, or starts one and waits for its
 * socket. An older daemon is replaced, so the client and daemon always speak the same protocol.
 */
export const DaemonLive = (
    paths: SedgePaths,
    options: {
        readonly autostart: boolean;
        /** `false` only looks: a daemon from another version is left as it is. */
        readonly replace?: boolean;
    } = { autostart: true },
) =>
    Layer.effect(
        Daemon,
        Effect.gen(function* () {
            if (!(yield* isListening(paths))) {
                if (!options.autostart) {
                    return yield* new DaemonUnavailable({ message: 'The daemon is not running.' });
                }
                yield* startAndWait(paths, startDaemon(paths));
            }

            let client = yield* connect(paths);
            let info = yield* hello(client, paths);

            const fit = daemonFor({ version: VERSION, protocol: PROTOCOL }, info, isDevBuild);
            if (options.replace !== false && fit === 'too new') {
                return yield* new DaemonUnavailable({
                    message: `The sedge running in the background is newer (${info.version}) than this one (${VERSION}). Update this one: sedge update`,
                });
            }
            if (options.replace !== false && fit === 'replace') {
                // SEDGE_NO_AUTOSTART: someone else runs the daemon (the desktop app, for its chat), so
                // it restarts itself rather than becoming a child of this process.
                const itself = !!process.env.SEDGE_NO_AUTOSTART;
                yield* startAndWait(
                    paths,
                    Effect.gen(function* () {
                        yield* client.Shutdown({ restart: itself });
                        if (!itself)
                            yield* startDaemon(paths, { SEDGE_REPLACES_PID: String(info.pid) });
                        yield* waitUntil(paths, false);
                    }),
                );
                client = yield* connect(paths);
                info = yield* hello(client, paths);
            }

            return Daemon.of({ client, info });
        }).pipe(
            Effect.catchTag('RpcClientError', (error) =>
                Effect.fail(new DaemonUnavailable({ message: error.message })),
            ),
        ),
    );

export { waitUntil };
