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

it('accepts a copied channel link, follows one thread across restarts and ignores private or unrelated messages', async () => {
    const h = testHost();
    const thread = '1746538383.000004';
    const first = '1746538384.100020';
    const second = '1746538384.100022';
    const link = 'https://test.slack.com/archives/C123/p1746538383000004';
    const root = { ts: thread, text: 'parent', latest_reply: first };
    const seen: string[] = [];
    const server = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        fetch(req) {
            const u = new URL(req.url);
            const q = u.searchParams;
            if (
                q.get('channel') !== 'C123' ||
                req.headers.get('authorization') !== 'Bearer test' ||
                q.has('cid') ||
                q.has('thread_ts')
            )
                return new Response(null, { status: 403 });
            if (u.pathname === '/conversations.history') {
                seen.push('channel');
                return Response.json({
                    ok: true,
                    messages: [{ ts: '1746538390.000100', text: 'old' }],
                });
            }
            if (
                u.pathname !== '/conversations.replies' ||
                q.get('ts') !== thread ||
                q.get('limit') !== '15'
            )
                return new Response(null, { status: 400 });
            const last = q.get('oldest');
            seen.push(last ?? 'thread');
            if (!last)
                return Response.json({
                    ok: true,
                    messages: [root],
                    has_more: true,
                    response_metadata: { next_cursor: 'not necessary' },
                });
            return Response.json({
                ok: true,
                messages: [
                    root,
                    { ts: first, thread_ts: thread, text: 'old reply' },
                    { ts: '1746538384.100021', thread_ts: thread, text: 'pair join-once' },
                    { ts: second, thread_ts: thread, text: 'one reply', user: 'U1' },
                    { ts: '1746538384.100023', thread_ts: thread, text: 'bot', bot_id: 'B1' },
                    { ts: '1746538384.100024', thread_ts: '1746538383.000007', text: 'unrelated' },
                    { ts: '1746538384.100025', text: 'other post' },
                ],
            });
        },
    });
    const watch = channelSignal(server.url.origin);
    const check = async (channel: string) => {
        const before = h.statuses.length;
        const live = watch.start({ channel, botToken: 'test' }, h.host);
        try {
            await h.until(
                () => h.statuses.length > before && !!h.statuses.at(-1)?.startsWith('Watching'),
            );
        } finally {
            await live.stop();
        }
    };
    try {
        for (const channel of [
            'https://test.slack.com/archives/D123/p1746538383000004',
            'https://test.slack.com.example.org/archives/C123',
            link + '?cid=C12',
            link + '?thread_ts=invalid',
            link + '?token=example',
            'https://example.org/archives/C123/p1746538383000004',
        ])
            expect(watch.check({ channel, botToken: 'test' })).toContain('Slack channel');
        await check('https://app.slack.com/client/T112/C123');
        await check(link);
        expect(h.events).toEqual([]);
        // A copied link to a reply carries its parent in thread_ts.
        await check(
            'https://test.slack.com/archives/C123/p1746538384100020?thread_ts=' +
                thread +
                '&cid=C123',
        );
        await check(link);
        expect(seen).toEqual(['channel', 'thread', first, '1746538384.100023']);
        expect(h.events).toMatchObject([
            { key: second, details: { thread, channel: 'C123', text: 'one reply', sender: 'U1' } },
        ]);
        expect(h.claims).toEqual([]);
        expect(h.messages).toEqual([]);
    } finally {
        void server.stop(true);
    }
});
