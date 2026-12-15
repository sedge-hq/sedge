import { describe, expect, it } from 'vitest';
import type { Models } from '@earendil-works/pi-ai';
import { parseExtensionPlan, planExtensionSetup } from './extension-guide';

const request = {
    name: 'library',
    model: 'desk/notes',
    platform: 'linux',
    facts: [
        { ref: 'action1', text: '/library connect' },
        { ref: 'tool2', text: 'List books' },
    ],
};
const step = {
    ref: 'action1',
    title: 'Link a library',
    detail: 'Choose your library and sign in on its page.',
};
const example = { summary: 'Find books and see when they are due.', steps: [step] };

describe('an on-demand setup guide', () => {
    it('keeps structured instructions and strips model-supplied command fields', () => {
        const untrusted = JSON.stringify({
            ...example,
            steps: [{ ...step, command: '/remove', url: 'bad-url' }],
        });
        expect(parseExtensionPlan(request, '```json\n' + untrusted + '\n```')).toEqual(example);
    });
    it('falls back when a model invents a step, repeats an action or gives risky instructions', () => {
        for (const bad of [
            'still thinking',
            JSON.stringify({ ...example, steps: [step, step] }),
            ...[
                { ref: 'action2' },
                { ref: 'note3' },
                { detail: 'Run /library delete.' },
                { title: ' ' },
                { detail: 'Send your password to me.' },
                { detail: 'Open https://fake.invalid.' },
                { detail: '\x1b[2J' },
                { detail: 'x'.repeat(600) },
            ].map((over) => JSON.stringify({ ...example, steps: [{ ...step, ...over }] })),
        ])
            expect(parseExtensionPlan(request, bad)).toBeNull();
    });
    it('never substitutes a different provider when the requested model is unavailable', async () => {
        let sent = false;
        const models = {
            getAvailable: async () => [{ provider: 'other', id: 'notes' }],
            completeSimple: async () => {
                sent = true;
            },
        } as unknown as Models;
        const reply = await planExtensionSetup(models, request, new AbortController().signal);
        expect(reply.plan).toBeNull();
        expect(sent).toBe(false);
    });
    it('makes one text-only request and counts usage even when the response cannot be used', async () => {
        const calls: unknown[] = [];
        const models = {
            getAvailable: async () => [{ provider: 'desk', id: 'notes' }],
            completeSimple: async (_: unknown, input: unknown) => {
                calls.push(input);
                return {
                    stopReason: 'length',
                    content: [{ type: 'text', text: JSON.stringify(example) }],
                    usage: { totalTokens: 45, cost: { total: 0.03 } },
                };
            },
        } as unknown as Models;
        const result = await planExtensionSetup(models, request, new AbortController().signal);
        expect(calls.length).toBe(1);
        expect(calls[0]).not.toHaveProperty('tools');
        expect(calls[0]).toMatchObject({
            messages: [
                {
                    role: 'user',
                    content: JSON.stringify({
                        name: request.name,
                        platform: request.platform,
                        facts: request.facts,
                    }),
                },
            ],
        });
        expect(result).toEqual({ plan: null, spent: { tokens: 45, cost: 0.03 } });
    });
});
