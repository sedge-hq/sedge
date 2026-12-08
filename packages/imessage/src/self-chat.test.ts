import { describe, expect, it } from 'vitest';
import { fingerprint, SelfChat } from './self-chat';

const ME = '+447700900001';

describe('your chat with yourself', () => {
    it('reads each message of yours once, whichever copies of it Messages keeps', () => {
        const chat = new SelfChat();
        expect(chat.see(ME, 'hi', true)).toBe('new');
        expect(chat.see(ME, 'hi', false)).toBe('echo');
        // The same words again are a new message, and so is a copy arriving first.
        expect(chat.see(ME, 'hi', false)).toBe('new');
        expect(chat.see(ME, 'hi', true)).toBe('echo');
        expect(chat.see(ME, 'hi', true)).toBe('new');
        expect(chat.see(ME, 'hi', true)).toBe('new');
    });

    it("takes sedge's sends for sedge's in both copies, and yours after for yours", () => {
        const chat = new SelfChat();
        chat.sending(ME, 'Done.');
        expect(chat.see(ME, 'Done.', true)).toBe('sedge');
        expect(chat.see(ME, 'Done.', false)).toBe('sedge');
        expect(chat.see(ME, 'Done.', true)).toBe('new');
    });

    it('still knows what sedge sent after a restart', () => {
        const before = new SelfChat();
        before.sending(ME, 'Done.');
        const after = new SelfChat(before.toJSON());
        expect(after.see(ME, 'Done.', true)).toBe('sedge');
    });

    it('forgets after a while, so old words of sedge can be yours', () => {
        let now = 0;
        const chat = new SelfChat(undefined, () => now);
        chat.sending(ME, 'ok');
        now = 11 * 60_000;
        expect(chat.see(ME, 'ok', true)).toBe('new');
        now += 3 * 60_000;
        expect(chat.see(ME, 'ok', false)).toBe('new');
    });

    it('tells messages apart by their words and their files', () => {
        expect(fingerprint(' hi ￼', ['b.jpg', 'a.pdf'])).toBe('hi\na.pdf\nb.jpg');
        expect(fingerprint('', ['photo.jpg'])).not.toBe(fingerprint('photo.jpg'));
    });
});
