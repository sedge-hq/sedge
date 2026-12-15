import { expect, it } from 'vitest';
import { testHost } from '../../kit/test-host';
import { channelSignal } from './channel';

it('learns existing Slack history, then hands over only new posts, oldest first, including after a restart', async () => {
    const h = testHost();
    const rows: { ts: string; text: string; bot_id?: string }[] = [
        { ts: '1.001', text: 'yesterday' },
    ];
    const server = Bun.serve({
        port: 0,
        fetch(req) {
            const url = new URL(req.url);
            if (
                url.searchParams.get('channel') !== 'C123' ||
                req.headers.get('authorization') !== 'Bearer sample'
            )
                return new Response(null, { status: 403 });
            const last = url.searchParams.get('oldest') ?? 0;
            return Response.json({
                ok: true,
                messages: rows.filter((m) => Number(m.ts) > Number(last)),
            });
        },
    });
    const check = async () => {
        const count = h.statuses.length;
        const live = channelSignal(server.url.origin).start(
            { channel: 'C123', botToken: 'sample' },
            h.host,
        );
        try {
            await h.until(
                () => h.statuses.length > count && !!h.statuses.at(-1)?.startsWith('Watching'),
            );
        } finally {
            await live.stop();
        }
    };
    try {
        await check();
        expect(h.events).toEqual([]);
        rows.unshift(
            { ts: '3.002', text: 'evening' },
            { ts: '3.001', text: 'bot', bot_id: 'b' },
            { ts: '3.000', text: 'pair join-once' },
            { ts: '2.500', text: 'morning' },
        );
        await check();
        await check();
        expect(h.events.map((e) => e.details)).toMatchObject([
            { text: 'morning' },
            { text: 'evening' },
        ]);
        expect(h.messages).toHaveLength(0);
        expect(h.claims).toHaveLength(0);
    } finally {
        void server.stop(true);
    }
});
