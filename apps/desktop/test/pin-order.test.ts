import { describe, expect, it } from 'vitest';
import { pinnedFirst, togglePin } from '../src/pin-order';

describe('pinned projects, apps and dashboards in the sidebar', () => {
    it('come first, in the order you pinned them, with the rest in their own order after', () => {
        const apps = ['board', 'chess', 'maths', 'synth', 'tips'];
        expect(pinnedFirst(apps, (a) => a, ['tips', 'chess'])).toEqual([
            'tips',
            'chess',
            'board',
            'maths',
            'synth',
        ]);
        // A pin whose app is gone is skipped, and nothing pinned leaves the order alone.
        expect(pinnedFirst(apps, (a) => a, ['gone', 'maths'])[0]).toBe('maths');
        expect(pinnedFirst(apps, (a) => a, [])).toEqual(apps);
    });

    it('pin at the end of the pins once, and unpin', () => {
        expect(togglePin(['a', 'b'], 'a', true)).toEqual(['b', 'a']);
        expect(togglePin(['a', 'b'], 'c', true)).toEqual(['a', 'b', 'c']);
        expect(togglePin(['a', 'b'], 'a', false)).toEqual(['b']);
    });
});
