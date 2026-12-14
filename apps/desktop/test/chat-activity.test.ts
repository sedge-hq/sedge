import { describe, expect, it } from 'vitest';
import { activityLabel, chatRows } from '../src/chat-activity';
import type { Item } from '../src/pi';

const call = (name: string, id: string, state: 'running' | 'ok' | 'error' = 'ok') =>
    ({
        kind: 'tool',
        id,
        name,
        state,
        args: '{"path":"/private/notes.md"}',
        output: 'private contents',
        at: 1,
    }) as const;
const turn = { kind: 'assistant', id: 'a', text: '', thinking: '', done: true, at: 2 } as const;

describe('activity in a chat', () => {
    it('summarizes successive steps without exposing file paths and keeps the full records for expansion', () => {
        const first = call('read', '1');
        const second = call('manual', '2');
        const third = call('manual', '3');
        const fourth = call('apps', '4');
        const rows = chatRows([first, turn, second, third, fourth]);
        expect(rows).toEqual([
            { kind: 'activity', id: 'activity:1', calls: [first, second, third, fourth] },
        ]);
        expect(activityLabel([first, second, third, fourth])).toBe(
            'Read a file · Checked 2 references · 1 more step',
        );
        expect(activityLabel([first, call('read', '2', 'running')])).toBe(
            'Reading a file · 2 steps',
        );
    });
    it('counts tools from arbitrary extensions without interpreting their names as object keys', () => {
        expect(activityLabel([call('constructor', '1'), call('__proto__', '2')])).toBe('2 steps');
        expect(activityLabel([call('toString', '3', 'running')])).toBe('Working');
    });
    it('leaves errors, approvals, user commands, answers and saved work visible in order', () => {
        const question: Item = {
            kind: 'dialog',
            id: 'q',
            method: 'confirm',
            title: 'Run?',
            options: ['Yes', 'No'],
            at: 3,
        };
        const app = {
            ...call('save_app', 'saved'),
            args: '{"name":"garden"}',
            output: 'Saved garden.',
        };
        const items = [
            call('bash', '1'),
            question,
            call('bash', '2', 'error'),
            call('!', '3'),
            app,
            { ...turn, text: 'Done' },
            call('manual', '4'),
        ];
        expect(chatRows(items).map((i) => i.id)).toEqual([
            'activity:1',
            'q',
            '2',
            '3',
            'saved',
            'a',
            'activity:4',
        ]);
    });
});
