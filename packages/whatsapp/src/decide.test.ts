import { describe, expect, it } from 'vitest';
import { decide, type Incoming, type Rules, watchOf } from './decide';

const ME = '447700900001@s.whatsapp.net';
const ME_LID = '99887766@lid';
const rules = (over: Partial<Rules> = {}): Rules => ({
    self: [ME, ME_LID],
    allow: new Set(['447700900123']),
    paired: new Set(),
    everyone: false,
    watch: watchOf([]),
    ...over,
});
const message = (over: Partial<Incoming>): Incoming => ({
    chat: '447700900555@s.whatsapp.net',
    fromMe: false,
    bySedge: false,
    ...over,
});

describe('who a WhatsApp message is from', () => {
    it('is you when you write in Message yourself, under either of your addresses', () => {
        expect(decide(rules(), message({ chat: ME, fromMe: true }))).toEqual({ kind: 'user' });
        expect(decide(rules(), message({ chat: ME_LID, fromMe: true }))).toEqual({ kind: 'user' });
        expect(
            decide(rules(), message({ chat: '447700900001:12@s.whatsapp.net', fromMe: true })),
        ).toEqual({ kind: 'user' });
    });

    it("never reads sedge's own messages or what you write to other people", () => {
        expect(decide(rules(), message({ chat: ME, fromMe: true, bySedge: true }))).toEqual({
            kind: 'ignore',
        });
        expect(
            decide(rules(), message({ chat: '447700900123@s.whatsapp.net', fromMe: true })),
        ).toEqual({ kind: 'ignore' });
    });

    it('lets in the numbers you allow, trusted, also when WhatsApp hides the number behind a lid', () => {
        expect(decide(rules(), message({ chat: '447700900123@s.whatsapp.net' }))).toEqual({
            kind: 'contact',
            trusted: true,
        });
        expect(
            decide(rules(), message({ chat: '1234@lid', chatAlt: '447700900123@s.whatsapp.net' })),
        ).toEqual({ kind: 'contact', trusted: true });
    });

    it('lets in someone paired through an invite', () => {
        const chat = '5555@lid';
        expect(decide(rules({ paired: new Set([chat]) }), message({ chat }))).toEqual({
            kind: 'contact',
            trusted: true,
        });
    });

    it('ignores everyone else, unless the channel is open to everyone, and then untrusted', () => {
        expect(decide(rules(), message({}))).toEqual({ kind: 'ignore' });
        expect(decide(rules({ everyone: true }), message({}))).toEqual({
            kind: 'contact',
            trusted: false,
        });
    });

    it('watches the numbers and groups you name without letting them talk to sedge', () => {
        const watch = watchOf(['+44 7700 900555', 'Family']);
        expect(decide(rules({ watch }), message({}))).toEqual({ kind: 'watch' });
        expect(
            decide(rules({ watch }), message({ chat: '1203@g.us', sender: 'x' }), 'family'),
        ).toEqual({ kind: 'watch' });
        expect(decide(rules({ watch }), message({ chat: '1204@g.us' }), 'Work')).toEqual({
            kind: 'ignore',
        });
        // A group is never a conversation with sedge, even open to everyone.
        expect(decide(rules({ everyone: true }), message({ chat: '1204@g.us' }), 'Work')).toEqual({
            kind: 'ignore',
        });
        expect(decide(rules({ watch: watchOf(['*']) }), message({ chat: '1@g.us' }))).toEqual({
            kind: 'watch',
        });
    });

    it('keeps an allowed contact a conversation even when every chat is watched', () => {
        expect(
            decide(
                rules({ watch: watchOf(['*']) }),
                message({ chat: '447700900123@s.whatsapp.net' }),
            ),
        ).toEqual({ kind: 'contact', trusted: true });
    });
});
