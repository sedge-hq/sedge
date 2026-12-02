import { Outbox, type OutboxMessage } from '@sedge-hq/db';
import { Effect, Layer, Metric, Queue } from 'effect';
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

        const deliver = (message: OutboxMessage) =>
            connections.send(message.thread, {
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
            });

        /**
         * A message to the user is a notice once, at its first attempt: delivered, or not (it's
         * retried, but the user hears now that it hasn't reached them). Approval requests have
         * notices of their own, and so do messages marked `quiet`.
         */
        const announce = (message: OutboxMessage, delivered: boolean) => {
            if (message.attempts > 0 || message.kind !== 'message' || message.extra?.quiet)
                return Effect.void;
            const agent = agentOf(message.thread);
            return notices
                .emit({
                    kind: 'message',
                    agent,
                    thread: message.thread,
                    title: `${delivered ? 'Message' : 'Undelivered message'} from ${who(agent)}`,
                    body: shorten(message.text) || `${message.extra?.files?.length ?? 0} file(s)`,
                    text: message.text,
                    delivered,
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
