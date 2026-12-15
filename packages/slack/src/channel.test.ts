import { expect, it } from 'vitest';
import { testHost } from '../../kit/test-host';
import { channelSignal } from './channel';

const runOnce =
    (h: ReturnType<typeof testHost>, api: string, includeReplies = false) =>
    async () => {
        const count = h.statuses.length;
        const live = channelSignal(api).start(
            { channel: 'C123', botToken: 'sample', includeReplies },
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

it('catches up on changed threads without replaying old replies or reading every thread', async () => {
    const h = testHost();
    const first = { ts: '1.001', text: 'first', latest_reply: '1.002' };
    const second = { ts: '2.001', text: 'second', latest_reply: '2.002' };
    const posts = [second, first];
    const reads: string[][] = [];
    const server = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        fetch(req) {
            const { pathname, searchParams: q } = new URL(req.url);
            if (q.get('channel') !== 'C123' || q.get('limit') !== '15')
                return new Response(null, { status: 400 });
            if (pathname === '/conversations.history')
                return Response.json({
                    ok: true,
                    messages: posts.filter((p) => Number(p.ts) > Number(q.get('oldest'))),
                });
            const id = q.get('ts')!;
            const parent = posts.find((p) => p.ts === id)!;
            reads.push([id, q.get('oldest')!]);
            const reply = { ts: parent.latest_reply, thread_ts: id, user: 'U1', text: 'a reply' };
            return Response.json({
                ok: true,
                messages: [
                    parent,
                    { ...reply, ts: id.slice(0, 1) + '.002', text: 'old' },
                    { ...reply, ts: '3.002', thread_ts: 'other', text: 'unrelated' },
                    { ...reply, ts: '3.003', text: 'pair join-once' },
                    { ...reply, ts: '3.004', bot_id: 'B1' },
                    reply,
                    reply,
                ],
            });
        },
    });
    const check = runOnce(h, server.url.origin, true);
    try {
        await check();
        expect(h.events).toEqual([]);
        expect(reads).toEqual([]);
        // An old parent can get a reply without any new post.
        first.latest_reply = '3.005';
        await check();
        second.latest_reply = '4.002';
        posts.unshift({ ts: '4.001', text: 'new post', latest_reply: '' });
        await check();
        await check();
        expect(reads).toEqual([
            ['1.001', '1.002'],
            ['2.001', '2.002'],
        ]);
        expect(h.events).toMatchObject([
            { key: '3.005', details: { thread: first.ts, channel: 'C123', text: 'a reply' } },
            { key: '4.001', details: { text: 'new post' } },
            { key: '4.002', details: { thread: second.ts, channel: 'C123', text: 'a reply' } },
        ]);
        expect(h.claims).toEqual([]);
        expect(h.messages).toEqual([]);
    } finally {
        await server.stop(true);
    }
});

it('keeps a bounded window and follows replies to a new post even when both arrived offline', async () => {
    const h = testHost();
    const posts = Array.from({ length: 15 }, (_, i) => ({
        ts: String(15 - i),
        text: 'initial',
        latest_reply: '',
    }));
    const server = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        fetch(req) {
            const { pathname, searchParams: q } = new URL(req.url);
            if (pathname === '/conversations.history')
                return Response.json({ ok: true, messages: posts.slice(0, 15), has_more: true });
            if (q.get('ts') !== '16' || q.get('oldest') !== '16')
                return new Response(null, { status: 400 });
            return Response.json({
                ok: true,
                messages: [{ ts: '17', thread_ts: '16', text: 'new reply' }],
            });
        },
    });
    const check = runOnce(h, server.url.origin, true);
    try {
        await check();
        posts.unshift({ ts: '16', text: 'new post', latest_reply: '17' });
        await check();
        // Removing that post brings an older one into view. Its history stays quiet.
        posts.shift();
        posts.at(-1)!.latest_reply = '18';
        await check();
        expect(h.events).toMatchObject([
            { key: '16', details: { text: 'new post' } },
            { key: '17', details: { text: 'new reply', thread: '16' } },
        ]);
    } finally {
        await server.stop(true);
    }
});

it('delivers new channel posts even if an updated thread disappears during catch-up', async () => {
    const h = testHost();
    const parent = { ts: '1.001', text: 'first', latest_reply: '1.002' };
    const posts = [parent];
    const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch(req) {
            if (new URL(req.url).pathname === '/conversations.history')
                return Response.json({ ok: true, messages: posts });
            return Response.json({ ok: false, error: 'thread_not_found' });
        },
    });
    try {
        const check = runOnce(h, server.url.origin, true);
        await check();
        parent.latest_reply = '1.003';
        posts.unshift({ ts: '2.001', text: 'still here', latest_reply: '' });
        await check();
        posts.pop();
        await check();
        expect(h.events).toMatchObject([{ key: '2.001', details: { text: 'still here' } }]);
    } finally {
        await server.stop(true);
    }
});

it('learns existing Slack history, then hands over only new posts, oldest first, including after a restart', async () => {
    const h = testHost();
    const rows: { ts: string; text: string; bot_id?: string; latest_reply?: string }[] = [
        { ts: '1.001', text: 'yesterday' },
    ];
    const server = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        fetch(req) {
            const url = new URL(req.url);
            if (
                url.pathname !== '/conversations.history' ||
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
    const check = runOnce(h, server.url.origin);
    try {
        await check();
        expect(h.events).toEqual([]);
        rows.unshift(
            { ts: '3.002', text: 'evening', latest_reply: '4.000' },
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
