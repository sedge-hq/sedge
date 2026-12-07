import { describe, expect, it, test } from 'vitest';
import * as list from './tab-list';
import {
    beside,
    insert,
    move,
    type Open,
    pin,
    restore,
    type Tab,
    toKeep,
    without,
} from './tab-list';

const chat = (id: string, more: Partial<Tab> = {}): Tab => ({
    id,
    file: `/s/${id}.jsonl`,
    ...more,
});
const open = (active: string, ...tabs: Tab[]): Open => ({ tabs, active });
const ids = (tabs: Tab[]) => tabs.map((t) => t.id).join('');

test('a new tab opens beside the one you are in, but never among the pinned ones', () => {
    const after = insert(open('a', chat('a'), chat('b')), chat('n'));
    expect([ids(after.tabs), after.active]).toEqual(['anb', 'n']);
    const pinned = open('a', chat('a', { pinned: true }), chat('b', { pinned: true }), chat('c'));
    expect(ids(insert(pinned, chat('n')).tabs)).toBe('abnc');
    expect(ids(insert({ tabs: [], active: null }, chat('n')).tabs)).toBe('n');
});

test('closing the tab in front shows the next one, else the one before', () => {
    const three = open('b', chat('a'), chat('b'), chat('c'));
    expect(without(three, ['b']).active).toBe('c');
    expect(without({ ...three, active: 'c' }, ['c']).active).toBe('b');
    expect(without(three, ['b', 'c']).active).toBe('a');
    expect(without(three, ['a']).active).toBe('b');
    expect(without(open('a', chat('a')), ['a'])).toEqual({ tabs: [], active: null });
});

test('pinned tabs stay together in front', () => {
    const tabs = [chat('a'), chat('b'), chat('c')];
    const pinned = pin(tabs, 'c', true);
    expect(ids(pinned)).toBe('cab');
    expect(ids(move(pinned, 'b', 0))).toBe('cba');
    expect(ids(move(pinned, 'c', 2))).toBe('cab');
    expect(ids(pin(pinned, 'c', false))).toBe('cab');
    expect(ids(move(tabs, 'a', 2))).toBe('bca');
});

test('going along the tabs goes around the ends', () => {
    const three = open('c', chat('a'), chat('b'), chat('c'));
    expect(beside(three, 1)).toBe('a');
    expect(beside({ ...three, active: 'a' }, -1)).toBe('c');
});

test('an empty chat is not kept, and what is gone does not come back', () => {
    const kept = toKeep(open('n', chat('a'), { id: 'p', page: 'models' }, { id: 'n', file: null }));
    expect([ids(kept.tabs), kept.active]).toEqual(['ap', null]);
    const back = restore(
        {
            tabs: [
                chat('a'),
                chat('gone'),
                { id: 'p', page: 'models' },
                { id: 'q', page: 'models' },
                { id: 'r', page: 'no-such-page' },
            ],
            active: 'gone',
        },
        ['models'],
        (file) => !file.includes('gone'),
    );
    expect([ids(back.tabs), back.active]).toEqual(['ap', 'p']);
    expect(restore(undefined, [], () => true)).toEqual({ tabs: [], active: null });
    expect(restore({ tabs: 'nonsense' }, [], () => true)).toEqual({ tabs: [], active: null });
});

describe('closing the tab in front', () => {
    it('goes back to the tab you were on before it, not the one beside it', () => {
        const open = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
        // On a, then c, then b: closing b goes back to c.
        expect(list.previousTab(['b', 'c', 'a'], ['b'], open)).toBe('c');
        // One you were on that's gone already is skipped.
        expect(list.previousTab(['b', 'x', 'a'], ['b'], open)).toBe('a');
        expect(list.previousTab(['b'], ['b'], open)).toBeUndefined();
    });
});
