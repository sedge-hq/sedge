import { describe, expect, it } from 'vitest';
import { madeBy } from '../src/made';

const call = (name: string, args: unknown, output: string, state = 'ok') => ({
    name,
    args: JSON.stringify(args),
    output,
    state,
});

describe('what a chat made, for its card and the panel beside it', () => {
    it('is the app, dashboard or workflow a save put there', () => {
        expect(
            madeBy(call('save_app', { name: 'chess', html: '…' }, "Saved chess. It's under Apps…")),
        ).toEqual({ kind: 'app', name: 'chess' });
        expect(
            madeBy(call('save_dashboard', { name: 'home' }, 'Saved the dashboard home.')),
        ).toEqual({ kind: 'dashboard', name: 'home' });
        expect(madeBy(call('save_workflow', { name: 'triage' }, 'Saved.\n…'))).toEqual({
            kind: 'workflow',
            name: 'triage',
        });
    });

    it("is nothing when it wasn't saved: declined, refused, failed, still running, or another tool", () => {
        expect(madeBy(call('save_app', { name: 'chess' }, 'The user declined.'))).toBeNull();
        expect(
            madeBy(call('save_app', { name: 'chess' }, "Not saved, and the user wasn't asked: …")),
        ).toBeNull();
        expect(madeBy(call('save_app', { name: 'chess' }, 'Saved chess.', 'error'))).toBeNull();
        expect(madeBy(call('save_app', { name: 'chess' }, '', 'running'))).toBeNull();
        expect(madeBy(call('read', { path: 'x' }, 'Saved notes'))).toBeNull();
        expect(madeBy({ name: 'save_app', args: '{', output: 'Saved', state: 'ok' })).toBeNull();
    });
});
