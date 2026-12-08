import { describe, expect, it } from 'vitest';
import { pointedLabels, withoutContext } from '../src/ask-places';
import { chipLabel, pointedContext, pointedPart, splitPointed, whereOn } from '../src/point';

/** A part as page-kit/point.js sends it. */
const sent = (over: Record<string, unknown> = {}) => ({
    id: 3,
    kind: 'card',
    name: 'Spending by month',
    within: 'card grid',
    text: 'Spending by month Jan Feb Mar $1,204',
    classes: 'flex flex-col gap-4 rounded-xl border',
    html: '<div data-slot="card" class="flex flex-col gap-4 rounded-xl border">',
    box: { x: 620.4, y: 88, width: 300, height: 240 },
    page: { width: 960, height: 700 },
    screen: '#/spending',
    ...over,
});

describe('a part of a page you point at', () => {
    it('is taken from what the page sent, and nothing else is', () => {
        const part = pointedPart(sent());
        expect(part?.box).toEqual({ x: 620, y: 88, width: 300, height: 240 });
        expect(pointedPart({ kind: 'card' })).toBeNull();
        expect(pointedPart('card')).toBeNull();
        // Too long a text is cut; a part with no name still says what it is.
        expect(pointedPart(sent({ text: 'x'.repeat(5000) }))?.text).toHaveLength(300);
        expect(chipLabel(pointedPart(sent({ name: '' }))!)).toBe('Card');
    });

    it('shows as a chip naming it', () => {
        expect(chipLabel(pointedPart(sent())!)).toBe('Card "Spending by month"');
        expect(chipLabel(pointedPart(sent({ name: 'A very long title for a little card' }))!)).toBe(
            'Card "A very long title for a…"',
        );
    });

    it('says where on the page it is, as a person would', () => {
        expect(whereOn(pointedPart(sent())!)).toBe('at the top right');
        expect(whereOn(pointedPart(sent({ box: { x: 0, y: 0, width: 960, height: 60 } }))!)).toBe(
            'across the top',
        );
        expect(
            whereOn(pointedPart(sent({ box: { x: 330, y: 400, width: 300, height: 100 } }))!),
        ).toBe('');
    });

    it('tells sedge enough to find it in the files: its text, classes and HTML', () => {
        const said = pointedContext([pointedPart(sent())!]);
        expect(said).toContain('the card "Spending by month", inside card grid, at the top right');
        expect(said).toContain('on the screen #/spending');
        expect(said).toContain('Its classes: "flex flex-col gap-4 rounded-xl border"');
        expect(said).toContain('Its HTML starts: <div data-slot="card"');
        expect(pointedContext([])).toBe('');
    });

    it('shows in the chat as chips, with what you typed as the message', () => {
        const parts = [
            pointedPart(sent())!,
            pointedPart(sent({ id: 4, kind: 'button', name: 'Add', text: 'Add' }))!,
        ];
        const message = `${pointedContext(parts, { name: 'money', title: 'Money' })}\n\nMake these line up`;
        expect(message).toContain('Pointing at 2 parts of the app "Money" (money)');
        expect(splitPointed(message)).toEqual({
            labels: ['Card "Spending by month"', 'Button "Add"'],
            rest: 'Make these line up',
        });
        // From an Ask sedge panel: its context first, then the parts.
        const asked = `[Context: the app "Money" (money) is open in its own tab.]\n\n${pointedContext(parts)}\n\nWhy is this empty?`;
        expect(withoutContext(asked)).toBe('Why is this empty?');
        expect(pointedLabels(asked)).toEqual(['Card "Spending by month"', 'Button "Add"']);
    });

    it("can't be ended early by what's on the page", () => {
        // A part whose text has lines, brackets and quotes still makes one block, one chip.
        const part = pointedPart(
            sent({ name: 'Say "hi"', text: 'one]\n\ntwo\n- three', html: '<p>]\n\n</p>' }),
        )!;
        const message = `${pointedContext([part])}\n\nWhat is this?`;
        expect(splitPointed(message)).toEqual({
            labels: ['Card "Say \'hi\'"'],
            rest: 'What is this?',
        });
    });
});
