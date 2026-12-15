import { expect, it } from 'vitest';
import { testHost } from '../../kit/test-host';
import { channelSignal } from './channel';

it('treats server messages as events, ignores DMs and bots and resumes by exact snowflake ID', async () => {
    const h = testHost();
    const first = '1000000000000000001';
    const row = (id: string, channel = '497', bot = false) => ({
        id,
        channel_id: channel,
        content: 'Shop opens at 9',
        author: { id: 'customer', bot },
    });
    const server = Bun.serve({
        port: 0,
        fetch(req) {
            const u = new URL(req.url);
            if (req.headers.get('authorization') !== 'Bot test')
                return new Response(null, { status: 401 });
            if (u.pathname === '/users/@me') return Response.json({ id: 'bot', bot: true });
            if (u.pathname === '/channels/497')
                return Response.json({ id: '497', guild_id: 'g', type: 0, name: 'shop' });
            if (u.pathname === '/channels/111') return Response.json({ id: '111', type: 1 });
            const after = u.searchParams.get('after');
            return Response.json(
                !after
                    ? [row(first)]
                    : after === first
                      ? [
                            row('1000000000000000003', '497', true),
                            row('1000000000000000002'),
                            row('1000000000000000004', 'dm'),
                            row(first),
                        ]
                      : [],
            );
        },
    });
    const plugin = channelSignal(server.url.origin);
    const run = async (channel: string, check: () => boolean) => {
        const live = plugin.start({ channel, token: 'test' }, h.host);
        try {
            await h.until(check);
        } finally {
            await live.stop();
        }
    };
    try {
        await run('497', () => h.memo.get('last') === first);
        await run('497', () => h.memo.get('last') === '1000000000000000003');
        await run('111', () => h.statuses.at(-1)?.includes('in a server') ?? false);
        expect(h.events).toMatchObject([
            { key: '1000000000000000002', details: { channel: '497', text: 'Shop opens at 9' } },
        ]);
        expect(h.messages).toEqual([]);
    } finally {
        void server.stop(true);
    }
});
