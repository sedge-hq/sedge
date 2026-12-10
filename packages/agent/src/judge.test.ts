import type { Models } from '@earendil-works/pi-ai';
import { describe, expect, it } from 'vitest';
import { judgeCall } from './judge';
import { brief } from './triage';

const call = { tool: 'bash', call: 'bash: rm -rf build', task: 'clean the build', cwd: '/w' };
const chat = { provider: 'p', id: 'small' } as never;
const decision = { provider: 'opencode', id: 'jev-1.14', type: 'classifier' } as never;

/** A model that answers `text`, or a decision model that answers `answer`; and what it was sent. */
const models = (reply: { text?: string; answer?: unknown; fails?: boolean }) => {
    const sent: Array<unknown> = [];
    const fake = {
        completeSimple: async (_model: unknown, context: unknown) => {
            sent.push(context);
            if (reply.fails) throw new Error('rate limited');
            return {
                content: [{ type: 'text', text: reply.text ?? '' }],
                usage: { totalTokens: 9 },
            };
        },
        classify: async (_model: unknown, context: unknown) => {
            sent.push(context);
            return {
                answers: { verdict: reply.answer },
                stopReason: 'stop',
                usage: { totalTokens: 3 },
            };
        },
    };
    return { models: fake as unknown as Models, sent };
};

describe('the judge', () => {
    it("takes a chat model's word, and sends it the task and the call as data", async () => {
        const allow = models({ text: 'ALLOW: it only removes build output' });
        expect(await judgeCall(allow.models, chat, call)).toMatchObject({
            verdict: 'allow',
            reason: 'it only removes build output',
            model: 'p/small',
        });
        expect(JSON.stringify(allow.sent)).toContain('clean the build');
        expect(JSON.stringify(allow.sent)).toContain('rm -rf build');
        expect(
            (await judgeCall(models({ text: 'deny: deletes too much' }).models, chat, call))
                .verdict,
        ).toBe('deny');
    });

    it('asks you when it says nothing clear, or fails', async () => {
        expect(
            (await judgeCall(models({ text: 'Sure, go ahead!' }).models, chat, call)).verdict,
        ).toBe('ask');
        const failed = await judgeCall(models({ fails: true }).models, chat, call);
        expect(failed).toMatchObject({
            verdict: 'ask',
            reason: expect.stringContaining('rate limited'),
        });
    });

    it("takes a decision model's pick only when it's sure", async () => {
        const sure = models({
            answer: { type: 'choice', choice: 'allow', confidence: 0.93, probabilities: {} },
        });
        expect(await judgeCall(sure.models, decision, call)).toMatchObject({
            verdict: 'allow',
            model: 'opencode/jev-1.14',
        });
        // It was asked to pick one of the three.
        expect(JSON.stringify(sure.sent)).toContain('"criteria":{"allow"');
        const unsure = models({
            answer: { type: 'choice', choice: 'allow', confidence: 0.55, probabilities: {} },
        });
        expect((await judgeCall(unsure.models, decision, call)).verdict).toBe('ask');
        const odd = models({
            answer: { type: 'choice', choice: 'maybe', confidence: 0.99, probabilities: {} },
        });
        expect((await judgeCall(odd.models, decision, call)).verdict).toBe('ask');
    });
});

describe('short answers from a cheap model', () => {
    const model = (fields: Record<string, unknown>) => fields as never;

    it('leave a model that thinks room to, so its answer isn’t cut off before it starts', () => {
        // Thinking counts toward the limit even when its text isn't returned.
        expect(brief(model({ reasoning: false }), 120)).toEqual({ maxTokens: 120 });
        const thinking = brief(model({ reasoning: true, thinkingLevelMap: {} }), 120);
        expect(thinking.maxTokens).toBeGreaterThan(2000);
        expect(thinking).not.toHaveProperty('reasoning');
    });

    it('ask one that always thinks for as little as it does', () => {
        // Left alone, such a model would think at length before a one-line verdict.
        expect(
            brief(model({ reasoning: true, thinkingLevelMap: { off: null } }), 120),
        ).toMatchObject({ reasoning: 'minimal' });
    });
});
