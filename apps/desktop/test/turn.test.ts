import { describe, expect, it } from 'vitest';
import { elapsed, sendMode, turnStatus } from '../src/turn';
import type { Item } from '../src/pi';

const answer = {
    kind: 'assistant',
    id: 'a',
    at: 1,
    text: 'I’ll fix that.',
    thinking: '',
    done: false,
} as const;
const read = {
    kind: 'tool',
    id: 'read',
    at: 2,
    name: 'read',
    args: '{}',
    output: '',
    state: 'running',
} as const;
const question: Item = {
    kind: 'dialog',
    id: 'q',
    at: 3,
    method: 'confirm',
    title: 'OK?',
    options: ['Yes', 'No'],
};

describe('staying with a turn', () => {
    it('shows the current step even after visible text, in the gaps between steps and while retrying', () => {
        expect(turnStatus([answer]).label).toBe('Writing a reply');
        expect(turnStatus([answer], { kind: 'preparing', tool: 'save_app' }).label).toBe(
            'Building the app',
        );
        expect(turnStatus([answer, read]).label).toBe('Reading a file');
        expect(turnStatus([answer, { ...read, state: 'ok' }]).label).toBe('Working');
        expect(turnStatus([answer], { kind: 'retry', attempt: 2, total: 3 }).label).toBe(
            'Retrying · 2 of 3',
        );
        expect(elapsed(1000, 76400)).toBe('1m 15s');
    });
    it('takes people to an unanswered question, even with simultaneous tools', () => {
        expect(turnStatus([question, read]).question).toBe('q');
        expect(turnStatus([{ ...question, answered: 'Yes' }, read]).question).toBeUndefined();
        expect(
            turnStatus([question, { kind: 'user', id: 'n', text: 'new task', at: 4 }]).question,
        ).toBeUndefined();
    });
    it('steers by default, queues with the platform modifier and honours the saved preference', () => {
        expect(sendMode()).toBe('steer');
        expect(sendMode(undefined, true)).toBe('followUp');
        expect(sendMode('queue')).toBe('followUp');
        expect(sendMode('queue', true)).toBe('steer');
    });
});
