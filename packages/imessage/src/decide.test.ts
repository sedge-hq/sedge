import { describe, expect, it } from 'vitest';
import { decide, handleOf, type Incoming, type Rules, watchOf } from './decide';

const ME = '+447700900001';
const ME_EMAIL = 'me@icloud.com';
const rules = (over: Partial<Rules> = {}): Rules => ({
    self: [ME, ME_EMAIL],
    allow: new Set([handleOf('+44 7700 900123'), handleOf('Sam@Example.com')]),
    paired: new Set(),
    everyone: false,
    watch: watchOf([]),
    ...over,
});
const message = (over: Partial<Incoming>): Incoming => ({
    chat: '+447700900555',
    group: false,
    fromMe: false,
    bySedge: false,
    ...over,
});

describe('who an iMessage is from', () => {
    it('is you in your chat with yourself, at either handle, in either copy', () => {
        expect(decide(rules(), message({ chat: ME, fromMe: true }))).toEqual({ kind: 'user' });
        expect(decide(rules(), message({ chat: ME, fromMe: false }))).toEqual({ kind: 'user' });
        expect(decide(rules(), message({ chat: 'ME@iCloud.com', fromMe: true }))).toEqual({
            kind: 'user',
        });
    });

    it("never reads sedge's own messages or what you write to other people", () => {
        expect(decide(rules(), message({ chat: ME, fromMe: true, bySedge: true }))).toEqual({
            kind: 'ignore',
        });
        expect(decide(rules(), message({ chat: '+447700900123', fromMe: true }))).toEqual({
            kind: 'ignore',
        });
    });

    it('lets in the numbers and addresses you allow, trusted, however they were written', () => {
        expect(decide(rules(), message({ chat: '+447700900123' }))).toEqual({
            kind: 'contact',
            trusted: true,
        });
        expect(decide(rules(), message({ chat: 'sam@example.com' }))).toEqual({
            kind: 'contact',
            trusted: true,
        });
    });

    it('lets in someone paired through an invite', () => {
        expect(
            decide(rules({ paired: new Set(['+15550100']) }), message({ chat: '+15550100' })),
        ).toEqual({ kind: 'contact', trusted: true });
    });

    it('ignores everyone else, unless the channel is open to everyone, and then untrusted', () => {
        expect(decide(rules(), message({}))).toEqual({ kind: 'ignore' });
        expect(decide(rules({ everyone: true }), message({}))).toEqual({
            kind: 'contact',
            trusted: false,
        });
    });

    it('watches the handles and groups you name without letting them talk to sedge', () => {
        const watch = watchOf(['+44 7700 900555', 'Family', 'boss@work.com']);
        expect(decide(rules({ watch }), message({}))).toEqual({ kind: 'watch' });
        expect(decide(rules({ watch }), message({ chat: 'Boss@Work.com' }))).toEqual({
            kind: 'watch',
        });
        expect(
            decide(
                rules({ watch }),
                message({ chat: 'chat123', group: true, groupName: ' family ' }),
            ),
        ).toEqual({ kind: 'watch' });
        expect(
            decide(rules({ watch }), message({ chat: 'chat124', group: true, groupName: 'Work' })),
        ).toEqual({ kind: 'ignore' });
        // A group is never a conversation with sedge, even open to everyone or with you in it.
        expect(
            decide(rules({ everyone: true }), message({ chat: 'chat124', group: true })),
        ).toEqual({ kind: 'ignore' });
        expect(
            decide(rules({ watch: watchOf(['*']) }), message({ chat: 'chat1', group: true })),
        ).toEqual({ kind: 'watch' });
    });

    it('keeps an allowed contact a conversation even when every chat is watched', () => {
        expect(
            decide(rules({ watch: watchOf(['*']) }), message({ chat: '+447700900123' })),
        ).toEqual({ kind: 'contact', trusted: true });
    });
});
