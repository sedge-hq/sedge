import type { Agent } from '@sedge-hq/agent';
import type { AgentRunError } from '@sedge-hq/protocol';
import type { Kv } from '@sedge-hq/db';
import { Effect } from 'effect';

/** A goal a conversation keeps working toward, round after round, until it's met. */
export interface Goal {
    readonly goal: string;
    /** The most rounds it gets; it stops there and says where it stands. */
    readonly rounds: number;
    readonly used: number;
    readonly at: number;
}

export type Verdict = 'met' | 'blocked' | 'continue';

export const DEFAULT_ROUNDS = 10;
export const goalKey = (thread: string) => `goal:${thread}`;

export const readGoal = (kv: Kv['Service'], thread: string) =>
    kv
        .get(goalKey(thread))
        .pipe(Effect.map((saved) => (saved ? (JSON.parse(saved) as Goal) : undefined)));

/**
 * Whether a round's answer reached the goal, by one cheap model call (triage's, with three labels).
 * When the judge can't tell, or fails, the work goes on: the round limit still ends it.
 */
export const judgeGoal = (
    agent: Agent['Service'],
    goal: string,
    answer: string,
    model?: string,
): Effect.Effect<{
    readonly verdict: Verdict;
    readonly reason: string;
    readonly spent?: { tokens: number; cost: number };
}> =>
    agent
        .triage(
            [
                {
                    text: `What the user wants done: keep working until this goal is reached: "${goal}". Label this event "met" when the goal is reached, "blocked" when the work can't go on without the user (a question, a missing permission, a decision only they can make), or "continue" when more work will get there.\n\nThe event: the agent finished a round of work toward the goal, and reported:\n${answer.slice(0, 6000)}`,
                    labels: ['met', 'blocked', 'continue'],
                },
            ],
            model,
        )
        .pipe(
            Effect.map((triage) => {
                const label = triage.labels?.[0];
                const verdict: Verdict =
                    label === 'met' || label === 'blocked' ? label : 'continue';
                return {
                    verdict,
                    reason: triage.reason,
                    ...(triage.spent ? { spent: triage.spent } : {}),
                };
            }),
            Effect.catch((error: AgentRunError) =>
                Effect.succeed({
                    verdict: 'continue' as const,
                    reason: `the judge couldn't decide (${error.message})`,
                }),
            ),
        );
