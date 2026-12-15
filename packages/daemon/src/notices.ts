import type { NotificationSettings, SedgeConfig } from '@sedge-hq/core';
import { Notice, type NoticeSurface } from '@sedge-hq/protocol';
import { Context, Effect, Layer, PubSub, Ref, Semaphore, Stream } from 'effect';
import { randomUUID } from 'node:crypto';
import { LiveConfig } from './live-config';
import { SystemNotifier } from './system-notify';
import { agentOf, MAIN, threadOf } from './threads';

/** A notice as its source tells it; the daemon adds the id, the time and who shows it. */
export type NewNotice = Omit<Notice, 'id' | 'createdAt' | 'alert' | 'popup'>;

/** How many notices are kept for streams that open later, and for how long by default. */
const KEPT = 100;
const REPLAY = 10 * 60_000;
/** The same problem (by its key) is told at most once in this long. */
export const PROBLEM_QUIET = 60 * 60_000;
/** Failed status lines in a row before a connection counts as failing. */
export const FAILING_AFTER = 3;

/**
 * The settings for a notice from `thread`: the global `notifications`, with its agent's own
 * (`agents.<name>.notifications`) over them key by key, and kind by kind. A subagent's, a signal's
 * own conversation's, are its agent's.
 */
export const settingsFor = (
    config: SedgeConfig,
    thread: string,
): NotificationSettings | undefined => {
    const global = config.notifications;
    const own = config.agents?.[agentOf(thread)]?.notifications;
    if (!own) return global;
    const kinds = global?.kinds || own.kinds ? { ...global?.kinds, ...own.kinds } : undefined;
    return { ...global, ...own, ...(kinds ? { kinds } : {}) };
};

/**
 * Whether the settings make a notice worth a notification: notifications and its kind are on, and
 * a message wasn't delivered to a channel already (the phone has it).
 */
export const alerts = (
    settings: NotificationSettings | undefined,
    notice: Pick<Notice, 'kind' | 'delivered'>,
) =>
    settings?.enabled !== false &&
    settings?.kinds?.[notice.kind] !== false &&
    !(notice.kind === 'message' && notice.delivered === true);

/**
 * Who pops it up: the daemon (`system`) with `auto` while no desktop app is listening, or always
 * with `always`; the desktop app (`app`) while it is; or nobody.
 */
export const popupFor = (
    settings: NotificationSettings | undefined,
    alert: boolean,
    desktop: boolean,
    available: boolean,
): Notice['popup'] => {
    if (!alert) return 'none';
    const system = settings?.system ?? 'auto';
    if (system === 'always' && available) return 'system';
    if (desktop) return 'app';
    return system !== 'never' && available ? 'system' : 'none';
};

const firstLines = (text: string, lines = 2) =>
    text
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, lines)
        .join('\n');

/** A notice's body: the first line or two, at most `max` characters. */
export const shorten = (text: string, max = 240) => {
    const short = firstLines(text);
    return short.length > max ? `${short.slice(0, max - 1)}…` : short;
};

/**
 * A notification's id: what it's about, so a newer one takes its place. The desktop app's are named
 * the same (apps/desktop/src/notices.ts): it opens what a pressed one is about by its name.
 */
export const popupId = (notice: Pick<Notice, 'kind' | 'thread' | 'approvalId' | 'itemId'>) =>
    `${notice.kind}:${notice.approvalId ?? notice.itemId ?? notice.thread}`;

/** Who an agent is, in a title. */
export const who = (agent: string) => (agent === MAIN ? 'sedge' : agent);

/**
 * What the user hears about. Sources tell it what happened (a message, a held tool call, finished
 * work, a goal, a problem); it stamps each, keeps the last ones for streams that open later, sends
 * it to every open `WatchNotices` stream, and shows an OS notification when the settings call for
 * one and no desktop app is listening to show it instead.
 */
export class Notices extends Context.Service<
    Notices,
    {
        readonly emit: (notice: NewNotice) => Effect.Effect<Notice>;
        /** A problem, unless the same one (`key`) was told in the last hour. */
        readonly problem: (
            key: string,
            notice: Omit<NewNotice, 'kind'>,
        ) => Effect.Effect<Notice | undefined>;
        /**
         * A connection's new status line: one that ended or couldn't start is a problem at once,
         * one that keeps failing after a few failures in a row.
         */
        readonly connectionStatus: (
            name: string,
            agent: string,
            status: string,
        ) => Effect.Effect<void>;
        /** The kept notices after `since` (default: the last 10 minutes), then each new one. */
        readonly watch: (surface: NoticeSurface, since?: number) => Stream.Stream<Notice>;
        /** How many streams are open, by surface. */
        readonly listening: Effect.Effect<Readonly<Record<NoticeSurface, number>>>;
    }
>()('sedge/daemon/Notices') {
    static readonly layer = Layer.effect(
        Notices,
        Effect.gen(function* () {
            const live = yield* LiveConfig;
            const notifier = yield* SystemNotifier;
            const hub = yield* PubSub.unbounded<Notice>();
            const open = yield* Ref.make<Record<NoticeSurface, number>>({
                tui: 0,
                desktop: 0,
                other: 0,
            });
            const lock = yield* Semaphore.make(1);
            const kept: Array<Notice> = [];
            let last = 0;
            const told = new Map<string, number>();
            const failures = new Map<string, number>();

            const emit = Effect.fn('Notices.emit')(function* (fields: NewNotice) {
                const settings = settingsFor(yield* live.current, fields.thread);
                const alert = alerts(settings, fields);
                const desktop = (yield* Ref.get(open)).desktop > 0;
                const popup = popupFor(settings, alert, desktop, notifier.available);
                // Stamped, kept and sent in one step, so streams see them in `createdAt` order.
                const notice = yield* lock.withPermits(1)(
                    Effect.gen(function* () {
                        last = Math.max(Date.now(), last + 1);
                        const notice = new Notice({
                            ...fields,
                            id: randomUUID(),
                            createdAt: last,
                            alert,
                            popup,
                        });
                        kept.push(notice);
                        if (kept.length > KEPT) kept.splice(0, kept.length - KEPT);
                        yield* PubSub.publish(hub, notice);
                        return notice;
                    }),
                );
                if (popup === 'system')
                    yield* notifier.show({
                        id: popupId(notice),
                        title: notice.title,
                        body: notice.body,
                    });
                return notice;
            });

            const problem = (key: string, notice: Omit<NewNotice, 'kind'>) =>
                Effect.gen(function* () {
                    const now = Date.now();
                    const before = told.get(key);
                    if (before !== undefined && now - before < PROBLEM_QUIET) return undefined;
                    told.set(key, now);
                    return yield* emit({ ...notice, kind: 'problem' });
                });

            const connectionStatus = (name: string, agent: string, status: string) =>
                Effect.gen(function* () {
                    const about = { agent, thread: threadOf(agent), connection: name };
                    // A planned stop is already visible as Off in Connectors. Alerting on it
                    // makes a successful one-time watch look like a second, failed event.
                    if (status === 'ended: once' || status.startsWith('ended: until ')) {
                        failures.delete(name);
                        return;
                    }
                    if (status.startsWith('ended: ')) {
                        failures.delete(name);
                        yield* problem(`connection:${name}:ended`, {
                            ...about,
                            title: `${name} ended`,
                            body: shorten(status.slice('ended: '.length)),
                        });
                    } else if (status.startsWith('could not start: ')) {
                        failures.delete(name);
                        yield* problem(`connection:${name}:start`, {
                            ...about,
                            title: `${name} couldn't start`,
                            body: shorten(status.slice('could not start: '.length)),
                        });
                    } else if (/^failed\b/.test(status)) {
                        const count = (failures.get(name) ?? 0) + 1;
                        failures.set(name, count);
                        if (count === FAILING_AFTER)
                            yield* problem(`connection:${name}:failing`, {
                                ...about,
                                title: `${name} keeps failing`,
                                body: shorten(status),
                            });
                    } else {
                        failures.delete(name);
                    }
                });

            const watch = (surface: NoticeSurface, since?: number) =>
                Stream.unwrap(
                    Effect.gen(function* () {
                        // Subscribed before the kept ones are read, so none falls in between.
                        const subscription = yield* PubSub.subscribe(hub);
                        yield* Effect.acquireRelease(
                            Ref.update(open, (count) => ({
                                ...count,
                                [surface]: count[surface] + 1,
                            })),
                            () =>
                                Ref.update(open, (count) => ({
                                    ...count,
                                    [surface]: count[surface] - 1,
                                })),
                        );
                        const from = since ?? Date.now() - REPLAY;
                        const replay = kept.filter((notice) => notice.createdAt > from);
                        const seen = replay.at(-1)?.createdAt ?? from;
                        return Stream.concat(
                            Stream.fromIterable(replay),
                            Stream.fromSubscription(subscription).pipe(
                                Stream.filter((notice) => notice.createdAt > seen),
                            ),
                        );
                    }),
                );

            return Notices.of({
                emit,
                problem,
                connectionStatus,
                watch,
                listening: Ref.get(open),
            });
        }),
    );
}
