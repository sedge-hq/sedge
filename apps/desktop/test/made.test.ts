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

    it('is also an app or dashboard saved from inside a script (codemode), by what it said', () => {
        expect(
            madeBy(
                call(
                    'codemode',
                    { code: '…' },
                    "Script completed\nOutput:\nSaved spend. It's under Apps in the desktop app.",
                ),
            ),
        ).toEqual({ kind: 'app', name: 'spend' });
        expect(
            madeBy(call('codemode', { code: '…' }, 'Output:\nSaved the dashboard home.')),
        ).toEqual({
            kind: 'dashboard',
            name: 'home',
        });
        expect(
            madeBy(
                call(
                    'codemode',
                    { code: '…' },
                    "Not saved, and the user wasn't asked: it doesn't build.",
                ),
            ),
        ).toBeNull();
        expect(
            madeBy(call('codemode', { code: '…' }, "Saved spend. It's under Apps", 'error')),
        ).toBeNull();
    });
});
