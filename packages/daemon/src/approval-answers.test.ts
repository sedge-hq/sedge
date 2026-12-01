import { Approvals, Inbox, StoresLive } from '@sedge-hq/db';
import { Effect, Layer, ManagedRuntime } from 'effect';
import { describe, expect, it } from 'vitest';
import { answerApproval } from './approval-answers';
import { WorkerWake } from './runtime';

const setup = () => ManagedRuntime.make(Layer.mergeAll(StoresLive(':memory:'), WorkerWake.layer));

describe('answering a held tool call from an app', () => {
    it('lists it, wakes the conversation that asked, and lets that exact call through once', async () => {
        const runtime = setup();
        const result = await runtime.runPromise(
            Effect.gen(function* () {
                const approvals = yield* Approvals;
                const inbox = yield* Inbox;
                const { approval } = yield* approvals.request({
                    thread: 'agent:ci',
                    toolName: 'bash',
                    inputHash: 'h1',
                    summary: 'bash: rm -rf build/',
                    untrusted: true,
                });
                const waiting = yield* approvals.pending;

                const decided = yield* answerApproval(approval.id, true, '/work');
                const again = yield* answerApproval(approval.id, false, '/work');
                const left = yield* approvals.pending;
                const woken = yield* inbox.list({ thread: 'agent:ci', limit: 10 });
                const first = yield* approvals.consume('agent:ci', 'h1');
                const second = yield* approvals.consume('agent:ci', 'h1');
                return { approval, waiting, decided, again, left, woken, first, second };
            }),
        );
        await runtime.dispose();

        expect(result.waiting.map((a) => a.id)).toEqual([result.approval.id]);
        expect(result.decided?.status).toBe('approved');
        // Answered already: a second answer (another app, a channel button) changes nothing.
        expect(result.again).toBeUndefined();
        expect(result.left).toEqual([]);
        expect(result.woken).toHaveLength(1);
        expect(result.woken[0]).toMatchObject({
            source: 'approval',
            thread: 'agent:ci',
            cwd: '/work',
            // A run woken by outside content asked: the one the answer wakes keeps the stricter rules.
            untrusted: true,
        });
        expect(result.woken[0]!.prompt).toContain('approved request');
        expect(result.woken[0]!.prompt).toContain('bash: rm -rf build/');
        expect([result.first, result.second]).toEqual([true, false]);
    });

    it('tells the agent not to make a denied call', async () => {
        const runtime = setup();
        const woken = await runtime.runPromise(
            Effect.gen(function* () {
                const { approval } = yield* (yield* Approvals).request({
                    thread: 'main',
                    toolName: 'send_message',
                    inputHash: 'h2',
                    summary: 'send_message to Ada',
                });
                yield* answerApproval(approval.id, false, '/work');
                return yield* (yield* Inbox).list({ thread: 'main', limit: 10 });
            }),
        );
        await runtime.dispose();
        expect(woken[0]!.prompt).toMatch(/denied request .* Do not make that call/);
    });
});
