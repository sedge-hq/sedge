import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { Context, Effect, Layer } from 'effect';
import { Database } from './database';
import { appRecords, type AppRecordRow } from './schema';

/** At most this many records per app: an app is a working surface, not a database. */
export const RECORDS_PER_APP = 5_000;

/** The records of apps and widgets (see the schema). */
export class AppRecords extends Context.Service<
    AppRecords,
    {
        /** An app's records, oldest first. */
        readonly list: (app: string) => Effect.Effect<ReadonlyArray<AppRecordRow>>;
        readonly get: (app: string, id: string) => Effect.Effect<AppRecordRow | undefined>;
        readonly some: (
            app: string,
            ids: ReadonlyArray<string>,
        ) => Effect.Effect<ReadonlyArray<AppRecordRow>>;
        /**
         * Adds a record, or replaces the data of the one with `id`; `merge` keeps the fields it
         * doesn't set. Refused past `RECORDS_PER_APP`.
         */
        readonly put: (
            app: string,
            record: {
                readonly id?: string | undefined;
                readonly data: Readonly<Record<string, unknown>>;
            },
            merge?: boolean,
        ) => Effect.Effect<AppRecordRow, Error>;
        readonly remove: (app: string, id: string) => Effect.Effect<boolean>;
        readonly removeAll: (app: string) => Effect.Effect<void>;
        /** How many records each app has. */
        readonly counts: Effect.Effect<Readonly<Record<string, number>>>;
    }
>()('sedge/db/AppRecords') {
    static readonly layer = Layer.effect(
        AppRecords,
        Effect.gen(function* () {
            const db = yield* Database;
            const get = (app: string, id: string) =>
                db
                    .select()
                    .from(appRecords)
                    .where(and(eq(appRecords.app, app), eq(appRecords.id, id)))
                    .pipe(
                        Effect.map((rows) => rows[0]),
                        Effect.orDie,
                    );
            const list = (app: string) =>
                db
                    .select()
                    .from(appRecords)
                    .where(eq(appRecords.app, app))
                    .orderBy(asc(appRecords.createdAt))
                    .pipe(Effect.orDie);
            return AppRecords.of({
                list,
                get,
                some: (app, ids) =>
                    ids.length === 0
                        ? Effect.succeed([])
                        : db
                              .select()
                              .from(appRecords)
                              .where(and(eq(appRecords.app, app), inArray(appRecords.id, [...ids])))
                              .pipe(Effect.orDie),
                put: (app, record, merge = false) =>
                    Effect.gen(function* () {
                        const now = Date.now();
                        const existing = record.id ? yield* get(app, record.id) : undefined;
                        if (existing) {
                            const data = merge ? { ...existing.data, ...record.data } : record.data;
                            yield* db
                                .update(appRecords)
                                .set({ data, updatedAt: now })
                                .where(and(eq(appRecords.app, app), eq(appRecords.id, existing.id)))
                                .pipe(Effect.orDie);
                            return { ...existing, data, updatedAt: now };
                        }
                        const count = (yield* list(app)).length;
                        if (count >= RECORDS_PER_APP)
                            return yield* Effect.fail(
                                new Error(
                                    `${app} has ${RECORDS_PER_APP} records, the most an app keeps.`,
                                ),
                            );
                        const row: AppRecordRow = {
                            id: record.id ?? randomUUID(),
                            app,
                            data: record.data,
                            createdAt: now,
                            updatedAt: now,
                        };
                        // An error, not a defect: whoever writes it (the outbox) fails only this one.
                        yield* db
                            .insert(appRecords)
                            .values(row)
                            .pipe(
                                Effect.mapError(
                                    (e) =>
                                        new Error(`${app} couldn't keep that record: ${String(e)}`),
                                ),
                            );
                        return row;
                    }),
                remove: (app, id) =>
                    db
                        .delete(appRecords)
                        .where(and(eq(appRecords.app, app), eq(appRecords.id, id)))
                        .returning({ id: appRecords.id })
                        .pipe(
                            Effect.map((rows) => rows.length > 0),
                            Effect.orDie,
                        ),
                removeAll: (app) =>
                    db
                        .delete(appRecords)
                        .where(eq(appRecords.app, app))
                        .pipe(Effect.asVoid, Effect.orDie),
                counts: db
                    .select({ app: appRecords.app })
                    .from(appRecords)
                    .pipe(
                        Effect.map((rows) => {
                            const counts: Record<string, number> = {};
                            for (const { app } of rows) counts[app] = (counts[app] ?? 0) + 1;
                            return counts;
                        }),
                        Effect.orDie,
                    ),
            });
        }),
    );
}
