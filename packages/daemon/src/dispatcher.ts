import { appOf } from '@sedge-hq/core';
import { AppRecords, Outbox, type OutboxMessage } from '@sedge-hq/db';
import { AppChanges } from './app-changes';
import { WorkflowWake } from './workflows';
import { Effect, Layer, Metric, Option, Queue } from 'effect';
import { metrics } from './telemetry';
import { DispatcherWake } from './host';
import { Connections } from './connections';
import { supervise } from './supervise';
import { Notices, shorten, who } from './notices';
import { agentOf } from './threads';

const MAX_ATTEMPTS = 6;
/** Keeps a pace chat services accept (Telegram allows about one message a second per chat). */
const PACE = '1100 millis';

/**
 * Delivers the outbox. Only the dispatcher talks to the user: the agent writes rows, this decides
 * when they go out, sends each through the source that reaches that conversation, retries what
 * fails (5 s, 10 s, 20 s …), and gives up after six attempts. Approval requests carry
 * approve/deny choices, which come back from the channel as picks.
 */
export const DispatcherLive = Layer.effect(
    DispatcherWake,
    Effect.gen(function* () {
        const outbox = yield* Outbox;
        const connections = yield* Connections;
        const notices = yield* Notices;
        const wakeups = yield* Queue.sliding<void>(1);

        const records = yield* AppRecords;
        const appChanges = yield* Effect.serviceOption(AppChanges);
        const workflowWake = yield* Effect.serviceOption(WorkflowWake);

        /** Into an app: the record it carries, or its text as one. */
        const intoApp = (app: string, message: OutboxMessage) =>
            Effect.gen(function* () {
                const record = message.extra?.record;
                const before = record?.id ? yield* records.get(app, record.id) : undefined;
                const row = yield* records.put(
                    app,
                    record
                        ? { id: record.id, data: record.data }
                        : { data: { type: 'message', text: message.text, at: message.createdAt } },
                    record?.merge ?? true,
                );
                if (Option.isSome(appChanges)) {
                    yield* appChanges.value.changed(app);
                    // Its change event, like one made on the page (a card moved to Doing from
                    // Telegram starts what a drag would).
                    yield* appChanges.value.written({
                        app,
                        row,
                        before: before?.data,
                        by: record?.by ?? { kind: 'sedge' },
                    });
                }
                if (Option.isSome(workflowWake)) yield* workflowWake.value.wake;
                return [`app:${app}\n${row.id}`];
            });

        const deliver = (message: OutboxMessage) => {
            const app = appOf(message.thread);
            if (app !== undefined) return intoApp(app, message);
            // The outbox row itself is the durable local copy. Never send it to a channel
            // paired after the event, including when the dispatcher resumes after a restart.
            if (message.extra?.alert?.local) return Effect.succeed([]);
            return connections.send(
                message.thread,
                {
                    text: message.text,
                    ...(message.extra?.files ? { files: message.extra.files } : {}),
                    ...(message.kind === 'approval' && message.approvalId
                        ? {
                              choices: [
                                  { label: '✅ Approve', value: `approve:${message.approvalId}` },
                                  { label: '❌ Deny', value: `deny:${message.approvalId}` },
                              ],
                          }
                        : message.extra?.choices
                          ? { choices: message.extra.choices }
                          : {}),
                },
                message.extra?.channel,
            );
        };

        /**
         * A message to the user is a notice once, at its first attempt: delivered, or not (it's
         * retried, but the user hears now that it hasn't reached them). Approval requests have
         * notices of their own, and so do messages marked `quiet`.
         */
        const announce = (message: OutboxMessage, delivered: boolean) => {
            // What goes into an app shows there; it isn't a message to you.
            if (
                message.attempts > 0 ||
                message.kind !== 'message' ||
                message.extra?.quiet ||
                appOf(message.thread) !== undefined
            )
                return Effect.void;
            const agent = agentOf(message.thread);
            const alert = message.extra?.alert;
            return notices
                .emit({
                    kind: 'message',
                    agent,
                    thread: message.thread,
                    title: alert?.local
                        ? `Alert from ${alert.source}`
                        : `${delivered ? 'Message' : 'Undelivered message'} from ${who(agent)}`,
                    body: shorten(message.text) || `${message.extra?.files?.length ?? 0} file(s)`,
                    text: message.text,
                    ...(alert ? { itemId: 'alert:' + message.id } : {}),
                    // Omit delivery for local notices. They should pop up, without a failure marker.
                    ...(alert?.local ? {} : { delivered }),
                })
                .pipe(Effect.asVoid);
        };

        const drain = Effect.gen(function* () {
            for (const message of yield* outbox.due(Date.now(), 20)) {
                yield* deliver(message).pipe(
                    Effect.matchEffect({
                        // A thread nothing reaches (a terminal task) has nowhere to deliver; the
                        // TUI shows its result itself.
                        onSuccess: (sentAs) =>
                            outbox
                                .markSent(message.id, sentAs)
                                .pipe(
                                    Effect.andThen(Metric.update(metrics.deliveries, 'sent')),
                                    Effect.andThen(announce(message, true)),
                                ),
                        onFailure: (error) => {
                            const retryAt =
                                message.attempts + 1 >= MAX_ATTEMPTS
                                    ? undefined
                                    : Date.now() + 5_000 * 2 ** message.attempts;
                            return outbox
                                .markFailed(message, error.message, retryAt)
                                .pipe(
                                    Effect.andThen(
                                        Metric.update(
                                            metrics.deliveries,
                                            retryAt ? 'retrying' : 'failed',
                                        ),
                                    ),
                                )
                                .pipe(
                                    Effect.andThen(
                                        Effect.logWarning(
                                            `Outbox ${message.id} failed (${error.message}); ${retryAt ? 'retrying' : 'giving up'}`,
                                        ),
                                    ),
                                    Effect.andThen(announce(message, false)),
                                );
                        },
                    }),
                );
                yield* Effect.sleep(PACE);
            }
            yield* Queue.take(wakeups).pipe(Effect.timeoutOption('3 seconds'));
        });

        yield* Effect.forkScoped(supervise('Outbox dispatcher', drain));
        return DispatcherWake.of(Queue.offer(wakeups, undefined).pipe(Effect.asVoid));
    }),
);
