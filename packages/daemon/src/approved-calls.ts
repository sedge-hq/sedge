import type { RunContext } from '@sedge-hq/agent';
import { Approvals, type InboxItem } from '@sedge-hq/db';
import { Context, Effect, Layer } from 'effect';
import { ApprovalWatch } from './approval-answers';
import { makeSetup, SETUP_TOOLS } from './setup';

/** The inbox event an approval's answer makes: `<request id>:approved` from the source `approval`. */
const approvedId = (item: InboxItem) =>
    item.source === 'approval' ? /^(\w+):approved$/.exec(item.externalId ?? '')?.[1] : undefined;

/**
 * Setup calls the user approved, made by sedge itself: the call was kept when it was held, so the
 * agent isn't asked to send it all again (a whole app's page, say). The thread's own worker makes
 * it just before the agent wakes, so it goes in order with the rest of that conversation, and the
 * agent hears how it went. Other calls (the shell, writing files) are made again by the agent,
 * as before: they run among its own tools.
 */
export class ApprovedCalls extends Context.Service<
    ApprovedCalls,
    {
        /**
         * The event the agent gets for an inbox item: for an approved setup call, made now (or
         * already, when this item is handled again), what came of it; any other item as it is.
         */
        readonly handle: (item: InboxItem) => Effect.Effect<InboxItem>;
    }
>()('sedge/daemon/ApprovedCalls') {
    static readonly layer = Layer.effect(
        ApprovedCalls,
        Effect.gen(function* () {
            const approvals = yield* Approvals;
            const watch = yield* ApprovalWatch;
            const setup = yield* makeSetup;

            /** Makes the call; what it said, or why it wasn't made. */
            const make = (
                current: RunContext,
                toolName: string,
                input: Record<string, unknown>,
                inputHash: string,
            ) =>
                Effect.gen(function* () {
                    // Checked again: things can have changed while the user was deciding.
                    const planned = yield* setup.plan(current, toolName, input);
                    if ('refused' in planned) return `Not done: ${planned.refused}`;
                    const secrets = yield* watch.takeSecrets({ thread: current.thread, inputHash });
                    if (planned.needs?.some((need) => !need.optional && !secrets[need.name]))
                        return 'Not done: the secrets the user typed are gone (sedge restarted since). Ask again by making the same call.';
                    return yield* planned
                        .run(secrets)
                        .pipe(
                            Effect.catch((error) => Effect.succeed(`Not done: ${error.message}`)),
                        );
                });

            const handle = Effect.fn('ApprovedCalls.handle')(function* (item: InboxItem) {
                const id = approvedId(item);
                if (!id) return item;
                const approval = yield* approvals.get(id);
                if (!approval?.input || !SETUP_TOOLS.has(approval.toolName)) return item;
                let result = approval.result;
                if (approval.status === 'approved') {
                    const made = yield* make(
                        {
                            thread: approval.thread,
                            sources: ['approval'],
                            cwd: item.cwd,
                            untrusted: approval.untrusted,
                        },
                        approval.toolName,
                        approval.input,
                        approval.inputHash,
                    );
                    result = (yield* approvals.done(id, made))?.result ?? made;
                }
                // Used, with nothing kept: made before results were kept. The agent decides.
                if (result === null) return item;
                return {
                    ...item,
                    prompt: `The user approved request #${id} (${approval.summary}), and sedge made that ${approval.toolName} call for you. It said: ${result}\nDon't make it again: go on from here, and tell the user how it went if they're waiting.`,
                };
            });

            return ApprovedCalls.of({ handle });
        }),
    );
}
