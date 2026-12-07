import { describe, expect, it } from 'vitest';
import { askPlace, placeKey, withoutContext } from '../src/ask-places';

describe('an Ask sedge chat opened from history', () => {
    it('goes back to the app, dashboard or workflow it was asked beside', () => {
        const app = askPlace(
            '[Context: the app "To do" (todo) is open in its own tab, 4 records. Its entry: {}.]\n\nAdd a due date',
        );
        expect(app).toEqual({ kind: 'app', name: 'todo' });
        expect(placeKey(app!)).toBe('app:todo');
        const board = askPlace(
            '[Context: the dashboard "Ops" (ops) is open. Its tiles: [].]\n\nAdd CI',
        );
        expect(placeKey(board!)).toBe('dashboard:ops');
        expect(
            askPlace('[On the Workflows screen, "triage" is open. Its graph now:\n{}]\n\nWhy?'),
        ).toEqual({
            kind: 'workflows',
            name: 'triage',
        });
        expect(
            askPlace('[On the Workflows screen, no workflow open. save_workflow makes one.]\n\nhi'),
        ).toEqual({ kind: 'workflows', name: null });
    });

    it('is an ordinary chat when it was asked anywhere else', () => {
        expect(askPlace('Build me a DJ console app')).toBeNull();
        expect(askPlace('[note] see the context of the app')).toBeNull();
        expect(askPlace(null)).toBeNull();
    });

    it('is titled by what was asked, not by the context', () => {
        expect(
            withoutContext(
                '[Context: the app "To do" (todo) is open. Its entry: {"a":[1]}.]\n\nAdd a due date',
            ),
        ).toBe('Add a due date');
    });
});
