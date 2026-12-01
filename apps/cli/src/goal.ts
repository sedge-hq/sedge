import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Effect } from 'effect';
import type { Daemon } from './client';

type WithDaemon = <A, E>(use: (daemon: Daemon['Service']) => Effect.Effect<A, E>) => Promise<A>;

const ROUNDS = 10;

/** `/goal 20 make the tests pass` → 20 rounds; otherwise the default. */
export const parseGoal = (args: string) => {
    const match = /^\s*(\d{1,2})\s+(.+)$/s.exec(args);
    return match
        ? { rounds: Math.max(1, Number(match[1])), goal: match[2]!.trim() }
        : { rounds: ROUNDS, goal: args.trim() };
};

/** The text of the last thing the assistant said, and whether it was cut short. */
const lastAnswer = (messages: ReadonlyArray<unknown>) => {
    for (let i = messages.length - 1; i >= 0; i--) {
        const message = messages[i] as {
            role?: string;
            stopReason?: string;
            content?: string | ReadonlyArray<{ type?: string; text?: string }>;
        };
        if (message.role !== 'assistant') continue;
        const text =
            typeof message.content === 'string'
                ? message.content
                : (message.content ?? [])
                      .filter((part) => part.type === 'text')
                      .map((part) => part.text ?? '')
                      .join('\n');
        return {
            text,
            stopped: message.stopReason === 'aborted' || message.stopReason === 'error',
        };
    }
    return { text: '', stopped: false };
};

/**
 * `/goal` in the TUI: the agent keeps going, turn after turn, until a cheap model (the daemon's
 * triage judge) says the goal is met or can't go on without you, or the rounds run out. Esc, or
 * `/goal stop`, ends it.
 */
export const registerGoal = (pi: ExtensionAPI, withDaemon: WithDaemon) => {
    let current: { goal: string; rounds: number; used: number } | undefined;

    pi.registerCommand('goal', {
        description: `Keep working until a goal is met: /goal [rounds] <what done looks like> (default ${ROUNDS} rounds); /goal stop`,
        handler: async (args, ctx) => {
            const trimmed = args.trim();
            if (trimmed === '' || trimmed === 'stop') {
                if (current) ctx.ui.notify(`Goal stopped after ${current.used} rounds.`, 'info');
                else ctx.ui.notify('No goal. /goal <what done looks like> sets one.', 'info');
                current = undefined;
                return;
            }
            current = { ...parseGoal(trimmed), used: 0 };
            ctx.ui.notify(`Goal set, up to ${current.rounds} rounds: ${current.goal}`, 'info');
            pi.sendUserMessage(
                `Work toward this goal until it's done: ${current.goal}\n\nAfter each of your turns, a judge reads your answer and you're asked to continue until it's met (or you're stuck on something only I can decide: then say so plainly).`,
            );
        },
    });

    pi.on('agent_end', async (event, ctx) => {
        const goal = current;
        if (!goal) return;
        const { text, stopped } = lastAnswer(event.messages);
        if (stopped) {
            current = undefined;
            ctx.ui.notify('Goal stopped: the turn was interrupted.', 'info');
            return;
        }
        goal.used += 1;
        const judged = await withDaemon(({ client }) =>
            client.JudgeGoal({ goal: goal.goal, answer: text }).pipe(Effect.result),
        );
        if (current !== goal) return;
        const verdict =
            judged._tag === 'Success'
                ? judged.success
                : { verdict: 'continue' as const, reason: "the judge couldn't be reached" };
        if (verdict.verdict !== 'continue') {
            current = undefined;
            ctx.ui.notify(
                `Goal ${verdict.verdict === 'met' ? 'met' : 'blocked'} after ${goal.used} round${goal.used === 1 ? '' : 's'}: ${verdict.reason}`,
                'info',
            );
            return;
        }
        if (goal.used >= goal.rounds) {
            current = undefined;
            ctx.ui.notify(`Goal not met after ${goal.rounds} rounds; stopping.`, 'warning');
            pi.sendUserMessage(
                `That was the last round for the goal (${goal.goal}). Stop, and tell me where it stands and what's left.`,
                { deliverAs: 'followUp' },
            );
            return;
        }
        ctx.ui.notify(`Goal: round ${goal.used + 1} of ${goal.rounds} (${verdict.reason})`, 'info');
        pi.sendUserMessage(
            `Keep going toward the goal: ${goal.goal}\n\n(The judge: ${verdict.reason})`,
            {
                deliverAs: 'followUp',
            },
        );
    });
};
