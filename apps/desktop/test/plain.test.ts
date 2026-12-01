import { describe, expect, it } from 'vitest';
import { middle, plainLine } from '../src/plain';

describe('one-line previews', () => {
    it('shows a reply without its Markdown', () => {
        // Overview › Latest showed "**60% topsoil, 30% compost…" as typed.
        expect(
            plainLine(
                'For raised beds, settle on roughly **60% topsoil, 30% compost and 10% grit**:\n\n- Topsoil gives structure.\n- Compost feeds the bed.',
            ),
        ).toBe(
            'For raised beds, settle on roughly 60% topsoil, 30% compost and 10% grit: Topsoil gives structure. Compost feeds the bed.',
        );
    });

    it('keeps the words of headings, code, links and lists', () => {
        expect(plainLine('## Garden 0.9\n\n1. Run `bun test` and see [the log](./x.md)')).toBe(
            'Garden 0.9 Run bun test and see the log',
        );
    });

    it('leaves plain text and snake_case alone', () => {
        expect(plainLine('watering_schedule is 2 * 3 = 6')).toBe('watering_schedule is 2 * 3 = 6');
    });
});

describe('long paths', () => {
    it('are shortened in the middle, keeping both ends', () => {
        expect(middle('~/.sedge/workspace', 40)).toBe('~/.sedge/workspace');
        const short = middle('/Users/ada/projects/garden/notes/2026/harvest', 24);
        expect(short.length).toBe(24);
        expect(short.startsWith('/Users/ada/')).toBe(true);
        expect(short.endsWith('harvest')).toBe(true);
        expect(short).toContain('…');
    });
});
