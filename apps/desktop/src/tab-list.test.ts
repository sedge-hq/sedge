import { describe, expect, it, test } from 'vitest';
import * as list from './tab-list';
import {
    beside,
    insert,
    type Open,
    restore,
    sidebarOrder,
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

test('a reload keeps one copy of each open chat and focuses an app opened before restore', () => {
    const saved = open('a', chat('a'), { id: 'b', page: 'app:inbox' });
    const current = open('c', chat('a'), { id: 'c', page: 'app:inbox' }, { id: 'd', page: 'apps' });
    const restored = list.mergeStartupTabs(saved, current);
    expect([ids(restored.tabs), restored.active]).toEqual(['abd', 'b']);
    expect(list.mergeStartupTabs(restored, restored)).toEqual(restored);
});

test('a new tab opens beside the one you are in', () => {
    const after = insert(open('a', chat('a'), chat('b')), chat('n'));
    expect([ids(after.tabs), after.active]).toEqual(['anb', 'n']);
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

test('the keyboard goes through tabs as the sidebar lists them: Pinned, then Open', () => {
    const tabs = [chat('a'), chat('b'), chat('c'), chat('d')];
    const order = sidebarOrder(tabs, (t) => t.id === 'c' || t.id === 'd');
    expect(ids(order)).toBe('cdab');
    expect(beside({ tabs: order, active: 'd' }, 1)).toBe('a');
    expect(ids(sidebarOrder(tabs, () => false))).toBe('abcd');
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

describe('keeping the active tab visible', () => {
    it('keeps separate agent threads across relaunch and reuses the pre-upgrade main tab', () => {
        const tabs = [
            { id: 'legacy', page: 'conversations' },
            { id: 'research', page: 'conversations', thread: 'agent:research' },
            { id: 'signal', page: 'conversations', thread: 'agent:research#news' },
            { id: 'again', page: 'conversations', thread: 'main' },
            { id: 'duplicate', page: 'conversations', thread: 'agent:research' },
        ];
        const kept = restore(toKeep({ tabs, active: 'signal' }), ['conversations'], () => false);
        expect(kept).toEqual({ tabs: tabs.slice(0, 3), active: 'signal' });
        expect(list.samePage(tabs[0]!, 'conversations', 'main')).toBe(true);
        expect(list.samePage(tabs[1]!, 'conversations', 'agent:research#news')).toBe(false);
    });
    it('moves the visible range with the selection without leaving a gap at either edge', () => {
        const all = ['a', 'b', 'c', 'd', 'e'].map((id) => chat(id));
        expect(ids(list.visibleTabs(all, 'a', 3))).toBe('abc');
        expect(ids(list.visibleTabs(all, 'c', 3))).toBe('bcd');
        expect(ids(list.visibleTabs(all, 'e', 3))).toBe('cde');
        expect(ids(list.visibleTabs(all, 'd', 0))).toBe('d');
    });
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
