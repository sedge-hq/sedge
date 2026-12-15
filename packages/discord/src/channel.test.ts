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
                return Response.json({ id: '497', guild_id: '555', type: 0, name: 'shop' });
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
        for (const channel of [
            'https://discord.com/channels/@me/497',
            'https://discord.com.example.org/channels/555/497',
            'https://discord.com/channels/555/497?token=private',
            'https://discord.gg/test',
        ])
            expect(plugin.check({ channel, token: 'test' })).toContain('server channel');
        await run(
            'https://discord.com/channels/555/497/1000000000000000001',
            () => h.memo.get('last') === first,
        );
        await run('497', () => h.memo.get('last') === '1000000000000000003');
        await run(
            'https://discord.com/channels/334/497',
            () => h.statuses.at(-1)?.includes('in a server') ?? false,
        );
        const before = h.statuses.length;
        await run(
            '111',
            () =>
                h.statuses.length > before && (h.statuses.at(-1)?.includes('in a server') ?? false),
        );
        expect(h.events).toMatchObject([
            { key: '1000000000000000002', details: { channel: '497', text: 'Shop opens at 9' } },
        ]);
        expect(h.messages).toEqual([]);
    } finally {
        void server.stop(true);
    }
});

it('filters on Discord bot mentions and phrases, advancing past non-matches when live updates are unavailable', async () => {
    const row = (id: string, content: string, mention?: string) => ({
        id,
        channel_id: '497',
        content,
        author: { id: 'customer' },
        mentions: mention ? [{ id: mention }] : [],
    });
    const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch(request) {
            const { pathname } = new URL(request.url);
            if (pathname === '/users/@me') return Response.json({ id: '17', bot: true });
            if (pathname === '/channels/497')
                return Response.json({ id: '497', guild_id: 'g', type: 0, name: 'shop' });
            if (pathname === '/gateway/bot') return new Response(null, { status: 403 });
            return Response.json([
                row('2', 'hello', '17'),
                row('3', 'Opening Hours have changed'),
                row('4', '<@17> quoted', '123'),
                row('5', 'pair some-code', '17'),
                row('6', 'hello'),
            ]);
        },
    });
    const plugin = channelSignal(server.url.origin);
    const common = { channel: '497', token: 'test', live: true };
    const run = async (events: string, keywords?: string[]) => {
        const h = testHost();
        h.memo.set('last', '1');
        const watch = plugin.start(
            { ...common, events, ...(keywords ? { keywords } : {}) },
            h.host,
        );
        try {
            await h.until(
                () =>
                    h.memo.get('last') === '6' &&
                    !!h.statuses.at(-1)?.includes('checking every 15 seconds'),
            );
            expect(h.messages).toEqual([]);
            return h.events;
        } finally {
            await watch.stop();
        }
    };
    try {
        const keywords = ['opening hours'];
        expect((await run('Bot mentions')).map((e) => e.key)).toEqual(['2']);
        expect((await run('Keywords', keywords)).map((e) => e.key)).toEqual(['3']);
        expect(await run('Mentions or keywords', keywords)).toMatchObject([
            { key: '2', details: { mentioned: true } },
            { key: '3', details: { mentioned: false, keyword: 'opening hours' } },
        ]);
        expect(plugin.check({ ...common, events: 'Keywords', keywords: [' '] })).toContain(
            'keyword',
        );
    } finally {
        void server.stop(true);
    }
});

it('shares live updates, reads only the chosen channels and catches up from history after a disconnect', async () => {
    const shop = testHost();
    const garden = testHost();
    const calls = new Map<string, number>();
    const latest = new Map<string, string>();
    const intents: number[] = [];
    let push: (channel: string, guild?: string) => void = () => {};
    let ready = () => {};
    let drop = () => {};
    let resumed = 0;
    let sessions = 0;
    const server = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        fetch(req, srv) {
            const url = new URL(req.url);
            if (url.pathname === '/events')
                return srv.upgrade(req) ? undefined : new Response(null, { status: 400 });
            if (req.headers.get('authorization') !== 'Bot test')
                return new Response(null, { status: 401 });
            if (url.pathname === '/gateway/bot')
                return Response.json({ url: 'ws://127.0.0.1:' + srv.port + '/events' });
            if (url.pathname === '/users/@me') return Response.json({ id: 'bot', bot: true });
            const channel = url.pathname.split('/')[2]!;
            if (!url.pathname.endsWith('/messages'))
                return Response.json({ id: channel, type: 0, guild_id: 'g', name: channel });
            calls.set(channel, (calls.get(channel) ?? 0) + 1);
            const id = latest.get(channel) ?? '1';
            return Response.json(
                url.searchParams.get('after') === id
                    ? []
                    : [
                          {
                              id,
                              channel_id: channel,
                              content: 'Post ' + id,
                              author: { id: 'customer' },
                          },
                      ],
            );
        },
        websocket: {
            open(socket) {
                sessions++;
                socket.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 30_000 } }));
            },
            close() {
                sessions--;
            },
            message(socket, data) {
                const { op, d } = JSON.parse(String(data)) as {
                    op: number;
                    d: { intents: number };
                };
                if (op === 1) {
                    socket.send(JSON.stringify({ op: 11 }));
                    return;
                }
                const emit = (t: string, d: unknown) =>
                    socket.send(JSON.stringify({ op: 0, s: 1, t, d }));
                if (op === 2) {
                    intents.push(d.intents);
                    ready = () =>
                        emit('READY', {
                            session_id: 'first',
                            resume_gateway_url: 'ws://127.0.0.1:' + server.port + '/events',
                        });
                }
                if (op === 6) {
                    resumed++;
                    emit('RESUMED', {});
                }
                push = (channel, guild = 'g') => {
                    emit('MESSAGE_CREATE', {
                        channel_id: channel,
                        guild_id: guild,
                        content: 'unrelated text',
                    });
                };
                drop = () => socket.close(4000, 'temporary');
            },
        },
    });
    const plugin = channelSignal(server.url.origin);
    const watch = (channel: string, h: typeof shop) =>
        plugin.start({ channel, token: 'test', live: true }, h.host);
    const a = watch('497', shop);
    const b = watch('812', garden);
    try {
        // READY wakes both watches for a history check. Finish both initial reads
        // first, so "live" means that catch-up is done before we test routing.
        await shop.until(() => intents.length > 0);
        for (const h of [shop, garden])
            await h.until(() => !!h.statuses.at(-1)?.includes('checking every 15 seconds'));
        ready();
        for (const h of [shop, garden])
            await h.until(() => !!h.statuses.at(-1)?.includes('· live'));
        expect(intents).toEqual([512]);
        latest.set('497', '2');
        latest.set('812', '2');
        const before = calls.get('812');
        push('812', '');
        push('911');
        for (let i = 0; i < 20; i++) push('497');
        await shop.until(() => shop.events.length === 1);
        expect(garden.events).toHaveLength(0);
        expect(calls.get('812')).toBe(before);
        expect(calls.has('911')).toBe(false);
        expect(shop.events[0]).toMatchObject({ key: '2', details: { text: 'Post 2' } });
        expect(shop.messages).toEqual([]);
        await a.stop();
        expect(sessions).toBe(1);
        drop();
        await garden.until(() => !!garden.statuses.at(-1)?.includes('checking every 15 seconds'));
        latest.set('812', '3');
        await garden.until(() => resumed === 1 && garden.events.length === 2);
        push('812');
        latest.set('812', '4');
        await garden.until(() => garden.events.length === 3);
        expect(garden.events.map((e) => e.key)).toEqual(['2', '3', '4']);
        expect(sessions).toBe(1);
    } finally {
        await a.stop();
        await b.stop();
        try {
            await garden.until(() => sessions === 0);
        } finally {
            void server.stop(true);
        }
    }
}, 10_000);
