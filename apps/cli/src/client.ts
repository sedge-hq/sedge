import { BunSocket } from '@effect/platform-bun';
import { compareVersions, isDevBuild, type SedgePaths, VERSION } from '@sedge-hq/core';
import { startDaemon } from '@sedge-hq/daemon';
import { type DaemonInfo, PROTOCOL, SedgeRpcs } from '@sedge-hq/protocol';
import { Context, Effect, Layer, Schema } from 'effect';
import { RpcClient, RpcSerialization } from 'effect/rpc';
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

const waitUntil = (paths: SedgePaths, listening: boolean) =>
    Effect.gen(function* () {
        for (let i = 0; i < 100; i++) {
            if ((yield* isListening(paths)) === listening) return true;
            yield* Effect.sleep('100 millis');
        }
        return false;
    });

const makeClient = RpcClient.make(SedgeRpcs);
export type Client = Effect.Success<typeof makeClient>;

export class Daemon extends Context.Service<
    Daemon,
    { readonly client: Client; readonly info: DaemonInfo }
>()('sedge/cli/Daemon') {}

/** The socket lives as long as the caller's scope, not just until the client is built. */
const connect = (paths: SedgePaths) =>
    Effect.gen(function* () {
        const protocol = yield* Layer.build(
            RpcClient.layerProtocolSocket().pipe(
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
                yield* startDaemon(paths);
                if (!(yield* waitUntil(paths, true))) {
                    return yield* new DaemonUnavailable({
                        message: `The daemon did not start; see ${paths.logs}/daemon.log`,
                    });
                }
            }

            let client = yield* connect(paths);
            let info = yield* client.Hello();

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
                yield* client.Shutdown({ restart: itself });
                if (!itself) yield* startDaemon(paths, { SEDGE_REPLACES_PID: String(info.pid) });
                yield* waitUntil(paths, false);
                if (!(yield* waitUntil(paths, true))) {
                    return yield* new DaemonUnavailable({ message: 'The daemon did not restart.' });
                }
                client = yield* connect(paths);
                info = yield* client.Hello();
            }

            return Daemon.of({ client, info });
        }).pipe(
            Effect.catchTag('RpcClientError', (error) =>
                Effect.fail(new DaemonUnavailable({ message: error.message })),
            ),
        ),
    );

export { waitUntil };
