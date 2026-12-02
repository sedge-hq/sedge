import type { Host } from '@sedge-hq/kit/effect';
import { describe, expect, it } from 'vitest';
import telegram from './telegram';

describe('the telegram kind, as sedge sees it', () => {
    it('lists its settings, marking secrets so they are asked for in a hidden field', () => {
        expect(telegram.fields).toEqual([
            expect.objectContaining({ name: 'token', secret: true, optional: false }),
            expect.objectContaining({ name: 'api', secret: false, optional: true }),
        ]);
    });

    it('accepts settings with the secret left out, and rejects settings of the wrong type', () => {
        expect(telegram.check({})).toBeUndefined();
        expect(telegram.check({ api: 42 })).toBeTypeOf('string');
    });
});

describe('files from the user', () => {
    it('saves photos and voice notes a paired user sends, and hands them over with the caption', async () => {
        const PHOTO = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
        const VOICE = new Uint8Array([0x4f, 0x67, 0x67, 0x53]);
        const said: Array<string> = [];
        let served = false;
        const server = Bun.serve({
            port: 0,
            fetch: async (request) => {
                const path = new URL(request.url).pathname;
                if (path === '/file/botT/photos/big.jpg') return new Response(PHOTO);
                if (path === '/file/botT/voice/v.oga') return new Response(VOICE);
                const method = path.split('/').pop();
                const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
                const ok = (result: unknown) => Response.json({ ok: true, result });
                if (method === 'getMe') return ok({ id: 1, username: 'sedge_bot' });
                if (method === 'getFile')
                    return ok({
                        file_path: body.file_id === 'big' ? 'photos/big.jpg' : 'voice/v.oga',
                    });
                if (method === 'sendMessage') {
                    said.push(String(body.text));
                    return ok({});
                }
                if (method === 'getUpdates') {
                    if (served) {
                        await Bun.sleep(200);
                        return ok([]);
                    }
                    served = true;
                    const from = { id: 42 };
                    const chat = { id: 42, type: 'private' };
                    return ok([
                        {
                            update_id: 7,
                            message: {
                                message_id: 1,
                                from,
                                chat,
                                caption: 'what is this receipt for?',
                                photo: [
                                    { file_id: 'small', file_size: 10 },
                                    { file_id: 'big', file_size: 6 },
                                ],
                            },
                        },
                        {
                            update_id: 8,
                            message: {
                                message_id: 2,
                                from,
                                chat,
                                voice: { file_id: 'v', mime_type: 'audio/ogg', duration: 3 },
                            },
                        },
                        {
                            update_id: 9,
                            message: { message_id: 3, from, chat, sticker: { file_id: 's' } },
                        },
                    ]);
                }
                return ok({});
            },
        });
        const saved = new Map<string, Uint8Array>();
        const received: Array<unknown> = [];
        const host: Host = {
            status: () => {},
            memoGet: async (key) => (key === 'paired' ? '[42]' : undefined),
            memoSet: async () => {},
            happened: async () => {},
            received: async (event) => void received.push(event),
            claim: async () => false,
            save: async (name, data) => {
                saved.set(`/saved/${name}`, data);
                return `/saved/${name}`;
            },
        };
        const running = telegram.start({ token: 'T', api: server.url.origin }, host);
        for (let waited = 0; received.length < 2 || said.length < 1; waited += 10) {
            if (waited > 3000) throw new Error('timed out');
            await Bun.sleep(10);
        }
        await running.stop();
        await server.stop(true);
        expect(received).toEqual([
            {
                _tag: 'Message',
                from: '42',
                text: 'what is this receipt for?',
                key: '7',
                files: [{ path: '/saved/photo-1.jpg', name: 'photo-1.jpg', type: 'image/jpeg' }],
            },
            {
                _tag: 'Message',
                from: '42',
                text: '',
                key: '8',
                files: [{ path: '/saved/voice-2.ogg', name: 'voice-2.ogg', type: 'audio/ogg' }],
            },
        ]);
        // The largest size of the photo, as sent.
        expect(saved.get('/saved/photo-1.jpg')).toEqual(PHOTO);
        expect(saved.get('/saved/voice-2.ogg')).toEqual(VOICE);
        expect(said).toEqual([
            'I can read text, photos, files and voice notes; not this kind of message yet.',
        ]);
    });
});

describe('replies', () => {
    it('say which message they answer, by the id sedge got when it sent it', async () => {
        let next = 500;
        let updates: Array<unknown> = [];
        const server = Bun.serve({
            port: 0,
            fetch: async (request) => {
                const method = new URL(request.url).pathname.split('/').pop();
                const ok = (result: unknown) => Response.json({ ok: true, result });
                if (method === 'getMe') return ok({ id: 1, username: 'sedge_bot' });
                if (method === 'sendMessage') return ok({ message_id: next++ });
                if (method === 'getUpdates') {
                    const now = updates;
                    updates = [];
                    if (now.length === 0) await Bun.sleep(50);
                    return ok(now);
                }
                return ok({});
            },
        });
        const received: Array<{ text: string; repliedTo?: unknown }> = [];
        const running = telegram.start(
            { token: 'T', api: server.url.origin },
            {
                status: () => {},
                memoGet: async (key) => (key === 'paired' ? '[42]' : undefined),
                memoSet: async () => {},
                happened: async () => {},
                received: async (event) => void received.push(event as never),
                claim: async () => false,
            },
        );
        // Too long for one message: a reply to either part finds it.
        const ids = await running.deliver!({ text: `${'a'.repeat(3400)}\n${'b'.repeat(3400)}` });
        const chat = { id: 42, type: 'private' };
        const user = { id: 42 };
        const bot = { id: 1, username: 'sedge_bot' };
        const say = (id: number, text: string, more: object) => ({
            update_id: id,
            message: { message_id: id, from: user, chat, text, ...more },
        });
        updates = [
            say(10, 'what was this about?', {
                reply_to_message: { message_id: 501, from: bot, chat, text: 'bbb' },
                quote: { text: 'b', position: 0, is_manual: true },
            }),
            say(11, 'and this?', {
                reply_to_message: {
                    message_id: 9,
                    from: user,
                    chat,
                    photo: [{ file_id: 'p' }],
                },
            }),
            say(12, 'thanks', {}),
        ];
        for (let waited = 0; received.length < 3; waited += 10) {
            if (waited > 3000) throw new Error('timed out');
            await Bun.sleep(10);
        }
        await running.stop();
        await server.stop(true);
        expect(ids).toEqual(['42:500', '42:501']);
        expect(received.map((m) => m.repliedTo)).toEqual([
            { id: '42:501', text: 'bbb', selected: 'b' },
            { id: '42:9', text: '(photo-9.jpg)', fromUser: true },
            undefined,
        ]);
    });
});
