import { expect, it } from 'vitest';
import { testHost } from '../../kit/test-host';
import telegram from './telegram';
import posts, { telegramGroup } from './posts';

it('accepts public post links and group IDs, never an invitation link or private numeric ID', () => {
    expect(telegramGroup('https://t.me/updates/123')).toBe('@updates');
    expect(telegramGroup('-1001234')).toBe(-1001234);
    expect(() => telegramGroup('12345')).toThrow();
    expect(() => telegramGroup('https://t.me/+private')).toThrow();
    expect(() => telegramGroup('https://t.me/joinchat/invite')).toThrow();
});

it('shares one long poll for private messages and multiple group alerts, waits for delivery and leaves the private chat working', async () => {
    const now = Math.floor(Date.now() / 1000);
    const news = { id: -100, type: 'channel' };
    const group = { id: -200, type: 'supergroup' };
    const dm = { id: 42, type: 'private' };
    const row = (
        id: number,
        chat: typeof dm,
        text: string,
        more: object = {},
        kind = 'message',
    ) => ({
        update_id: id,
        [kind]: { chat, from: { id: 42 }, message_id: id, date: now, text, ...more },
    });
    const batch: object[] = [
        row(1, dm, '/start join-once'),
        row(2, dm, 'private message'),
        row(3, group, '/start ignored'),
        row(4, group, 'hello group'),
        row(5, news, 'Old news', { date: now - 600 }, 'channel_post'),
        row(6, news, 'New jobs', {}, 'channel_post'),
        row(7, group, 'Lunch at 12', { message_thread_id: 45 }),
        row(8, group, 'Lunch at 1', { edit_date: now, message_thread_id: 45 }, 'edited_message'),
        row(9, { id: -300, type: 'group' }, 'Lunch in another room'),
        row(10, news, 'Old news revised', { edit_date: now }, 'edited_channel_post'),
        {
            update_id: 11,
            callback_query: {
                id: 'choice',
                from: { id: 42 },
                data: 'outside',
                message: { chat: group, message_id: 9 },
            },
        },
    ];
    let block: () => void = () => {};
    const pause = new Promise<void>((resolve) => {
        block = resolve;
    });
    const offsets: number[] = [];
    const types: string[][] = [];
    const sent: unknown[] = [];
    const server = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        async fetch(req) {
            const name = new URL(req.url).pathname.split('/').at(-1);
            const data = (await req.json()) as {
                chat_id: string;
                offset?: number;
                allowed_updates: string[];
            };
            const ok = (result: unknown) => Response.json({ ok: true, result });
            if (name === 'getMe') return ok({ id: 1, username: 'test_bot' });
            if (name === 'getChat') {
                // The private chat can finish signing in well before the room lookup.
                // Its first poll must not acknowledge the group's pending messages.
                await Bun.sleep(420);
                if (data.chat_id === '@wrongroom') return ok(dm);
                return ok(data.chat_id === '@updates' ? news : group);
            }
            if (name === 'getChatMember') return ok({ status: 'member' });
            if (name === 'sendMessage') {
                sent.push(data);
                return ok({ message_id: 47 });
            }
            if (name === 'getUpdates') {
                offsets.push(data.offset ?? 0);
                types.push(data.allowed_updates);
                const available = batch.splice(0);
                if (!available.length) await Bun.sleep(50);
                return ok(available);
            }
            return new Response(null, { status: 400 });
        },
    });
    const chat = testHost(),
        a = testHost(),
        b = testHost();
    // Both watches started five minutes ago, before this batch arrived while offline.
    // The earlier "Old news" predates the first subscription.
    a.memo.set('subscription', JSON.stringify({ id: news.id, since: now - 300 }));
    b.memo.set('subscription', JSON.stringify({ id: group.id, since: now - 300 }));
    const account = { api: server.url.origin, token: 'synthetic' };
    const privateChat = telegram.start(account, chat.host);
    const wrong = testHost();
    const invalid = posts.start({ ...account, group: '@wrongroom' }, wrong.host);
    const first = posts.start({ ...account, group: 'https://t.me/updates/22' }, a.host);
    const second = posts.start(
        { ...account, group: '-200', contains: 'lunch', edits: true },
        {
            ...b.host,
            happened: async (e) => {
                b.events.push(e);
                await pause;
            },
        },
    );
    try {
        await b.until(() => b.events.length > 0);
        expect(offsets).toEqual([0]);
        await wrong.until(() => wrong.statuses.some((s) => s.includes('Private chats')));
        expect(wrong.events).toHaveLength(0);
        expect(types[0]).toContain('channel_post');
        block();
        await b.until(() => offsets.includes(12));
        expect(chat.claims).toEqual(['42']);
        expect(chat.messages).toMatchObject([{ text: 'private message' }]);
        expect(sent).toHaveLength(1);
        expect(a.events).toMatchObject([
            { key: '6', details: { event: 'posted', text: 'New jobs' } },
        ]);
        expect(b.events).toMatchObject([
            { key: '7', details: { event: 'posted', text: 'Lunch at 12', topic: '45' } },
            { key: '8', details: { event: 'edited', text: 'Lunch at 1' } },
        ]);
        expect([...a.claims, ...b.claims, ...a.messages, ...b.messages, ...chat.events]).toEqual(
            [],
        );
        await first.stop();
        await second.stop();
        await chat.until(() => !types.at(-1)!.includes('channel_post'));
        batch.push(row(12, dm, 'still here'));
        await chat.until(() => chat.messages.length === 2);
        expect(chat.messages.at(-1)).toMatchObject({ text: 'still here' });
    } finally {
        block();
        await invalid.stop();
        await privateChat.stop();
        await first.stop();
        await second.stop();
        await server.stop(true);
    }
});
