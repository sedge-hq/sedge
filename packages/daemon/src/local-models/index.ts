import { type LocalModel, type SedgePaths } from '@sedge-hq/core';
import { Context, Effect, Layer, Schema } from 'effect';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Hit, CataloguePage } from './catalogue';
import { type Download, type LocalModelsStore, makeLocalModels } from './store';

export class LocalModelError extends Schema.TaggedError<LocalModelError>()('LocalModelError', {
    message: Schema.String,
}) {}

/** Models that run on this computer: what there is, what there could be, and getting them. */
export class LocalModelStore extends Context.Service<
    LocalModelStore,
    {
        readonly status: Effect.Effect<
            {
                readonly machine: {
                    readonly name: string;
                    readonly memory: number;
                    readonly fast: number;
                    readonly graphics: boolean;
                    readonly mlx?: boolean;
                };
                readonly free: number;
                readonly extra: number;
                readonly models: ReadonlyArray<LocalModel>;
                readonly downloads: ReadonlyArray<Download>;
            },
            LocalModelError
        >;
        readonly browse: (
            query: string,
            format: 'gguf' | 'mlx',
            cursor?: string,
        ) => Effect.Effect<CataloguePage, LocalModelError>;
        readonly search: (query: string) => Effect.Effect<ReadonlyArray<Hit>, LocalModelError>;
        readonly download: (repo: string, quant: string) => Effect.Effect<string, LocalModelError>;
        readonly resume: (id: string) => Effect.Effect<void, LocalModelError>;
        readonly pause: (id: string) => Effect.Effect<void, LocalModelError>;
        readonly remove: (id: string) => Effect.Effect<void, LocalModelError>;
    }
>()('sedge/LocalModelStore') {
    static readonly layer = (paths: SedgePaths) =>
        Layer.effect(
            LocalModelStore,
            Effect.gen(function* () {
                const context = yield* Effect.context<never>();
                const log = Effect.runForkWith(context);
                const store = yield* Effect.acquireRelease(
                    Effect.promise(async () => {
                        await mkdir(paths.logs, { recursive: true });
                        return makeLocalModels({
                            home: paths.home,
                            log: join(paths.logs, 'models.log'),
                            report: (message) => void log(Effect.logWarning(message)),
                        });
                    }),
                    (made) => Effect.promise(() => made.close()),
                );
                const ask = <A>(run: (from: LocalModelsStore) => Promise<A>) =>
                    Effect.tryPromise({
                        try: () => run(store),
                        catch: (error) =>
                            new LocalModelError({
                                message: error instanceof Error ? error.message : String(error),
                            }),
                    });
                // Nothing else waits for it: a model server takes a moment to start.
                yield* ask((from) => from.start()).pipe(
                    Effect.catch((error) =>
                        Effect.logWarning(`Models on this computer: ${error.message}`),
                    ),
                    Effect.forkScoped,
                );
                return LocalModelStore.of({
                    status: ask((from) => from.status()),
                    browse: (query, format, cursor) =>
                        ask((from) => from.browse(query, format, cursor)),
                    search: (query) => ask((from) => from.search(query)),
                    download: (repo, quant) => ask((from) => from.download(repo, quant)),
                    resume: (id) => ask((from) => from.resume(id)),
                    pause: (id) => ask((from) => from.pause(id)),
                    remove: (id) => ask((from) => from.remove(id)),
                });
            }),
        );
}
