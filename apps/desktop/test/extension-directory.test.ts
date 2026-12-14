import { describe, expect, it } from 'vitest';
import { combineExtensions, visibleExtensions } from '../src/extension-directory';

describe('browsing more chat extensions', () => {
    const now = Date.parse('2026-12-15T12:00:00Z');
    const first = {
        name: 'notes',
        weekly: 112,
        description: 'Take notes',
        version: '1',
        publisher: 'Jay',
    };
    const second = { ...first, name: 'files', weekly: 5010, date: '2026-09-15' };
    const next = { ...first, weekly: 1300, version: '2', date: '2026-12-02' };
    const items = combineExtensions([first, second], [next, { ...first, name: 'editor' }]);
    const installed = (name: string) => name === 'files';
    it('merges repeated packages without losing the item you already had in view', () => {
        expect(items.map((item) => item.name)).toEqual(['notes', 'files', 'editor']);
        expect(items[0]?.version).toEqual('2');
        expect(visibleExtensions(items, 'Most downloaded', '1k+ per week', installed, now)).toEqual(
            [second, next],
        );
        expect(visibleExtensions(items, 'Suggested', 'Last 30 days', installed, now)).toEqual([
            next,
        ]);
        expect(
            visibleExtensions(items, 'Name A–Z', 'Not installed', installed, now).map(
                (item) => item.name,
            ),
        ).toEqual(['editor', 'notes']);
        expect(items[0]?.name).toEqual('notes');
    });
    it('keeps an explicit package address accessible even when its download count is unknown', () => {
        const exact = { ...first, name: 'npm:demo' };
        expect(visibleExtensions([exact], 'Suggested', '1k+ per week', installed, now)).toEqual([
            exact,
        ]);
    });
});
