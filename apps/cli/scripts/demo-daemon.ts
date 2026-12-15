/**
 * A daemon client for scripts that stage a demo (apps/desktop/scripts/screenshots.ts): connect,
 * prompt, read the held calls and stop, against the sedge home given.
 */
import { sedgePaths } from '@sedge-hq/core';
import { Effect, Stream } from 'effect';
import { Daemon, DaemonLive } from '../src/client';

export function demoDaemon(home: string) {
    const paths = sedgePaths(home);
    const run = <A, E>(use: (d: Daemon['Service']) => Effect.Effect<A, E>) =>
        Effect.runPromise(
            Effect.gen(function* () {
                return yield* use(yield* Daemon);
            }).pipe(Effect.provide(DaemonLive(paths, { autostart: false }))),
        );
    return {
        socket: paths.socket,
        connect: (request: Record<string, unknown>) =>
            run(({ client }) =>
                client.Connect({ secrets: {}, instruction: null, ...request } as never),
            ),
        emit: (name: string, text: string) => run(({ client }) => client.Emit({ name, text })),
        disconnect: (name: string) => run(({ client }) => client.Disconnect({ name })),
        /** Hands `text` to sedge (or `agent`) and waits for the run, a minute at most. */
        prompt: (text: string, cwd: string, agent?: string) =>
            run(({ client }) =>
                client
                    .Prompt({ text, cwd, ...(agent ? { agent } : {}) })
                    .pipe(Stream.runDrain, Effect.timeout('60 seconds'), Effect.ignore),
            ),
        readPage: (app: string) =>
            run(({ client }) =>
                client
                    .AskPage({ app, op: 'snapshot', input: {} })
                    .pipe(Effect.timeout('3 seconds')),
            ),
        checkPage: (app: string) =>
            run(({ client }) =>
                client.AskPage({ app, op: 'check', input: {} }).pipe(Effect.timeout('3 seconds')),
            ),
        approvals: () => run(({ client }) => client.Approvals()),
        setValue: (name: string, value: unknown) =>
            run(({ client }) => client.SetNamedValue({ name, value })),
        saveApp: (name: string, entry: unknown, html: string) =>
            run(({ client }) => client.SaveApp({ name, entry, html })),
        saveDashboard: (name: string, dashboard: unknown) =>
            run(({ client }) => client.SaveDashboard({ name, dashboard })),
        writeApp: (app: string, data: Record<string, unknown>) =>
            run(({ client }) => client.WriteApp({ app, data })),
        saveWorkflow: (name: string, workflow: unknown) =>
            run(({ client }) => client.SaveWorkflow({ name, workflow })),
        runWorkflow: (name: string, text: string) =>
            run(({ client }) => client.RunWorkflow({ name, text })),
        stop: () => run(({ client }) => client.Shutdown({ restart: false })),
    };
}
