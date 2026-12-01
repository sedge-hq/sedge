import { Approvals, Inbox } from '@sedge-hq/db';
import { Effect } from 'effect';
import { WorkerWake } from './runtime';

/**
 * Answers a pending approval and wakes the conversation that asked, the same way whether the
 * answer came from a channel's buttons or an app: approved, the agent makes exactly that call
 * again (and it goes through once); denied, it finds another way. Undefined when the request
 * was already answered or doesn't exist. Answering doesn't clean what the asking run read: the run
 * it wakes keeps the stricter rules when that one had them.
 */
export const answerApproval = Effect.fn('answerApproval')(function* (
    id: string,
    approved: boolean,
    workspace: string,
) {
    const decided = yield* (yield* Approvals).decide(id, approved);
    if (!decided) return undefined;
    const created = yield* (yield* Inbox).enqueue({
        source: 'approval',
        externalId: `${decided.id}:${decided.status}`,
        thread: decided.thread,
        cwd: workspace,
        prompt: approved
            ? `The user approved request #${decided.id} (${decided.summary}). Make exactly that call again now.`
            : `The user denied request #${decided.id} (${decided.summary}). Do not make that call; find another way or tell them what you need.`,
        untrusted: decided.untrusted,
    });
    if (created) yield* (yield* WorkerWake).wake;
    return decided;
});
