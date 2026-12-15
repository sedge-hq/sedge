import { describe, expect, it } from 'vitest';
import { testHost } from '../../kit/test-host';
import zulip from './zulip';
import topic from './zulip-topic';
import matrix from './matrix';
import room from './matrix-room';
import mattermost from './mattermost';
import channel from './mattermost-channel';
import rocket from './rocketchat';
import rocketChannel from './rocketchat-channel';
import { client } from './chat';

describe('Zulip', () => {
    const message = (id: number, from: number, content: string, extra: object = {}) => ({
        id,
        type: 'private',
        sender_id: from,
        display_recipient: [{ id: 1 }, { id: from }],
        content,
        ...extra,
    });
    it('pairs only a DM, resumes in order and accepts a numbered decision once from the same user', async () => {
        const sent: string[] = [];
        const calls: URLSearchParams[] = [];
        let rows = [message(7, 2, 'old')];
        const server = Bun.serve({
            hostname: '127.0.0.1',
            port: 0,
            async fetch(req) {
                const url = new URL(req.url);
                if (req.headers.get('authorization') !== 'Basic ' + btoa('bot@example.org:abc'))
                    return new Response(null, { status: 401 });
                if (url.pathname === '/api/v1/users/me')
                    return Response.json({ is_bot: true, user_id: 1, full_name: 'Clover' });
                if (req.method === 'POST') {
                    const body = new URLSearchParams(await req.text());
                    if (body.get('type') !== 'direct' || body.get('to') !== '[2]')
                        return new Response(null, { status: 400 });
                    sent.push(body.get('content')!);
                    return Response.json({ id: 100 + sent.length });
                }
                const q = url.searchParams;
                calls.push(q);
                const messages =
                    q.get('anchor') === 'newest'
                        ? rows
                        : rows.filter((r) => r.id > Number(q.get('anchor')));
                if (calls.length === 1)
                    rows = [
                        message(8, 3, 'pair join-once', {
                            display_recipient: [{ id: 1 }, { id: 2 }, { id: 3 }],
                        }),
                        message(9, 3, 'hello'),
                        message(10, 2, 'pair join-once'),
                        message(11, 1, 'from the bot'),
                        message(12, 2, 'What changed?'),
                    ];
                return Response.json({ messages, found_newest: true });
            },
        });
        const h = testHost();
        const settings = { server: server.url.origin, bot: 'bot@example.org', key: 'abc' };
        let run = zulip.start(settings, h.host);
        try {
            await h.until(() => h.memo.get('cursor') === '12');
            expect(h.claims).toEqual(['2']);
            expect(h.messages).toMatchObject([{ text: 'What changed?', from: '2' }]);
            expect(calls[1]?.get('apply_markdown')).toBe('false');
            expect(calls[1]?.get('include_anchor')).toBe('false');
            expect(calls[1]?.get('anchor')).toBe('7');
            expect(await run.invite!('another')).toContain('pair another');
            await expect(run.deliver!({ text: 'hello' }, '3')).rejects.toThrow(/Pair/);
            const ids = await run.deliver!({
                text: 'Continue?',
                choices: [
                    { value: 'secret-yes', label: 'Yes' },
                    { value: 'secret-no', label: 'No' },
                ],
            });
            expect(ids).toEqual(['102']);
            expect(sent[1]).not.toContain('secret');
            const reply = /reply ([A-F0-9]{6} 2)/.exec(sent[1]!)![1]!;
            await run.stop();
            rows = [message(13, 3, reply), message(14, 2, reply), message(15, 2, reply)];
            run = zulip.start(settings, h.host);
            await h.until(() => h.memo.get('cursor') === '15');
            expect(h.messages.slice(1)).toEqual([
                { _tag: 'Picked', value: 'secret-no', from: '2', key: '14' },
            ]);
        } finally {
            await run.stop();
            void server.stop(true);
        }
    });
    it('keeps topic messages separate from the user and skips other channels and topics', async () => {
        const server = Bun.serve({
            port: 0,
            fetch(req) {
                const url = new URL(req.url);
                if (url.pathname.endsWith('/users/me'))
                    return Response.json({ user_id: 1, is_bot: true });
                const item = (id: number, group: string, subject: string) =>
                    message(id, 3, 'Project update', {
                        type: 'stream',
                        display_recipient: group,
                        subject,
                    });
                const rows =
                    url.searchParams.get('anchor') === 'newest'
                        ? []
                        : [
                              item(2, 'team', 'launch'),
                              item(3, 'other', 'launch'),
                              item(4, 'team', 'lunch'),
                              message(5, 2, 'pair join-once'),
                          ];
                return Response.json({ messages: rows, found_newest: true });
            },
        });
        const h = testHost();
        const run = topic.start(
            {
                server: server.url.origin,
                bot: 'bot@example.org',
                key: 'test',
                channel: 'team',
                topic: 'launch',
            },
            h.host,
        );
        try {
            await h.until(() => h.memo.get('cursor') === '5');
            expect(h.events.map((e) => e.details)).toMatchObject([
                { id: '2', topic: 'launch', text: 'Project update' },
            ]);
            expect(h.claims).toHaveLength(0);
            expect(h.messages).toHaveLength(0);
        } finally {
            await run.stop();
            void server.stop(true);
        }
    });
});

describe('Matrix', () => {
    const bot = '@bot:example.org',
        user = '@sam:example.org',
        id = '!garden:example.org';
    const e = (event_id: string, sender: string, body: string) => ({
        event_id,
        sender,
        type: 'm.room.message',
        content: { body, msgtype: 'm.text' },
    });
    const setup = (sync?: (params: URLSearchParams) => Response) => {
        const members = [bot, user];
        let encrypted = false;
        const sent: string[] = [];
        const server = Bun.serve({
            port: 0,
            async fetch(req) {
                const url = new URL(req.url);
                if (req.headers.get('authorization') !== 'Bearer sample')
                    return new Response(null, { status: 401 });
                if (url.pathname.endsWith('whoami')) return Response.json({ user_id: bot });
                if (url.pathname.endsWith('/state'))
                    return Response.json([
                        ...members.map((state_key) => ({
                            state_key,
                            type: 'm.room.member',
                            content: { membership: 'join' },
                        })),
                        { type: 'm.room.join_rules', content: { join_rule: 'invite' } },
                        ...(encrypted ? [{ type: 'm.room.encryption' }] : []),
                    ]);
                if (req.method === 'PUT') {
                    sent.push(((await req.json()) as { body: string }).body);
                    return Response.json({ event_id: '$s' + sent.length });
                }
                if (url.pathname.endsWith('/messages')) {
                    return Response.json({
                        chunk: [e('b', user, 'Missed'), e('a', user, 'pair join-once')],
                        end: 'before',
                    });
                }
                if (sync) return sync(url.searchParams);
                const after = url.searchParams.get('since');
                if (!after) return Response.json({ next_batch: 'before' });
                if (after === 'before')
                    return Response.json({
                        next_batch: 'after',
                        rooms: {
                            join: {
                                [id]: {
                                    timeline: {
                                        limited: true,
                                        prev_batch: 'start',
                                        events: [e('c', bot, 'ignore'), e('d', user, 'Hi')],
                                    },
                                },
                            },
                        },
                    });
                return Response.json({ next_batch: 'after' });
            },
        });
        const h = testHost();
        return {
            h,
            server,
            settings: { server: server.url.origin, room: id, token: 'sample' },
            sent,
            add: () => members.push('@outsider:example.org'),
            encrypt: () => {
                encrypted = true;
            },
        };
    };
    it('skips old posts on a new watch but catches up after a restart with a cached initial sync', async () => {
        const starts = new Map<string, string>();
        const messages: ReturnType<typeof e>[] = [];
        const { server, settings, h } = setup((params) => {
            const since = params.get('since');
            const now = String(messages.length);
            if (!since) {
                const key = params.toString();
                if (!starts.has(key)) starts.set(key, now);
                return Response.json({ next_batch: starts.get(key) });
            }
            const timeline = { events: messages.slice(Number(since)) };
            return Response.json({ next_batch: now, rooms: { join: { [id]: { timeline } } } });
        });
        const read = async (host: typeof h) => {
            const run = room.start(settings, host.host);
            try {
                await host.until(() => host.memo.get('cursor') === String(messages.length));
            } finally {
                await run.stop();
            }
        };
        try {
            await read(h);
            messages.push(e('old', user, 'Before adding the room again'));
            const fresh = testHost();
            await read(fresh);
            messages.push(e('new', user, 'While the app was closed'));
            await read(fresh);
            expect(fresh.events.map((post) => post.key)).toEqual(['new']);
        } finally {
            void server.stop(true);
        }
    });
    it('fills a limited timeline, ignores the bot and refuses to send after a third person joins', async () => {
        const { h, settings, server, add, sent } = setup();
        const run = matrix.start(settings, h.host);
        try {
            await h.until(() => h.memo.get('cursor') === 'after');
            expect(h.messages).toMatchObject([{ text: 'Missed' }, { text: 'Hi' }]);
            await run.deliver!({ text: 'Welcome' });
            add();
            await expect(run.deliver!({ text: 'Private' })).rejects.toThrow('invite-only');
            expect(sent).toHaveLength(2);
            expect(sent.at(-1)).toBe('Welcome');
        } finally {
            await run.stop();
            void server.stop(true);
        }
    });
    it('uses a group as data only and never downgrades an encrypted room', async () => {
        const { h, settings, server, add, encrypt } = setup();
        add();
        let run = room.start(settings, h.host);
        try {
            await h.until(() => h.memo.get('cursor') === 'after');
            expect(h.events.map((e) => e.key)).toEqual(['b', 'd']);
            expect(h.claims).toHaveLength(0);
            expect(h.messages).toHaveLength(0);
            await run.stop();
            encrypt();
            run = room.start(settings, h.host);
            await h.until(() => h.statuses.some((s) => s.includes('encrypted')));
            expect(h.events).toHaveLength(2);
        } finally {
            await run.stop();
            void server.stop(true);
        }
    });
});

it('Mattermost keeps a direct chat and a team feed separate and delivers only to the named user', async () => {
    const team = 'a'.repeat(26);
    const posted: unknown[] = [];
    const server = Bun.serve({
        port: 0,
        async fetch(req) {
            const url = new URL(req.url);
            if (url.pathname.endsWith('/users/me'))
                return Response.json({ id: 'bot', username: 'worker', is_bot: true });
            if (url.pathname.endsWith('/username/sam')) return Response.json({ id: 'sam' });
            if (url.pathname.endsWith('/channels/direct'))
                return Response.json({ id: 'dm', type: 'D' });
            if (url.pathname.endsWith('/channels/' + team))
                return Response.json({ id: team, type: 'O' });
            if (req.method === 'POST') {
                posted.push(await req.json());
                return Response.json({ id: 'reply' });
            }
            const channel_id = url.pathname.split('/').at(-2);
            if (url.searchParams.get('per_page') === '1')
                return Response.json({ order: [], posts: {} });
            const item = (id: string, user_id: string, message: string) => ({
                id,
                user_id,
                channel_id,
                message,
                type: '',
                create_at: Number(id),
            });
            return Response.json({
                order: ['4', '3', '2', '1'],
                posts: {
                    1: item('1', 'sam', 'pair join-once'),
                    2: item('2', 'bot', 'bot echo'),
                    3: item('3', 'other', 'unpaired'),
                    4: item('4', 'sam', 'Report'),
                },
            });
        },
    });
    const chat = testHost(),
        feed = testHost(),
        auth = { server: server.url.origin, token: 'demo' };
    const dm = mattermost.start({ ...auth, user: 'sam' }, chat.host);
    const watch = channel.start({ ...auth, channel: team }, feed.host);
    try {
        await chat.until(() => chat.memo.get('cursor') === '4');
        await feed.until(() => feed.memo.get('cursor') === '4');
        expect(chat.messages).toMatchObject([{ from: 'sam', text: 'Report' }]);
        expect(feed.events.map((e) => e.key)).toEqual(['3', '4']);
        expect(feed.messages).toHaveLength(0);
        expect(await dm.deliver!({ text: 'All good' })).toEqual(['reply']);
        expect(posted.at(-1)).toEqual({ channel_id: 'dm', message: 'All good' });
    } finally {
        await dm.stop();
        await watch.stop();
        void server.stop(true);
    }
});

it('keeps bot credentials off plain HTTP servers and rejects secrets embedded in the address', () => {
    for (const server of [
        'http://example.org',
        'https://me:key@example.org',
        'https://example.org/?token=something',
    ]) {
        expect(() =>
            client(server, 'Bearer sample', { signal: new AbortController().signal }),
        ).toThrow('HTTPS');
    }
});

it('checks the server and chat destination before asking for a bot credential', () => {
    const server = 'https://chat.example.org';
    expect(matrix.check({ server, room: 'Garden' })).toContain('room ID');
    expect(room.check({ server, room: '!garden:test' })).toBeUndefined();
    expect(
        topic.check({ server: 'http://chat.example.org', bot: 'bot@example.org', channel: 'news' }),
    ).toContain('HTTPS');
    expect(mattermost.check({ server, user: '@alice' })).toBeUndefined();
    expect(channel.check({ server, channel: 'example' })).toContain('channel ID');
});

it('keeps a Rocket.Chat DM separate from a watch-only channel, catches up in order, and refuses encrypted replies', async () => {
    const sent: unknown[] = [];
    let encrypted = false;
    const reads = new Set<string>();
    const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        async fetch(req) {
            if (
                req.headers.get('x-user-id') !== 'bot' ||
                req.headers.get('x-auth-token') !== 'sample'
            )
                return new Response(null, { status: 401 });
            const url = new URL(req.url);
            if (url.pathname === '/api/v1/me')
                return Response.json({ _id: 'bot', username: 'clover', roles: ['bot'] });
            if (url.pathname === '/api/v1/users.info' && url.searchParams.get('username') === 'sam')
                return Response.json({ user: { _id: 'owner', username: 'sam' } });
            if (
                url.pathname === '/api/v1/channels.info' &&
                url.searchParams.get('roomName') === 'news'
            )
                return Response.json({ channel: { _id: 'channel', t: 'c', name: 'news' } });
            if (
                url.pathname === '/api/v1/dm.create' &&
                ((await req.json()) as { username: string }).username === 'sam'
            )
                return Response.json({ room: { rid: 'dm', t: 'd', usernames: ['sam', 'clover'] } });
            if (url.pathname === '/api/v1/rooms.info' && url.searchParams.get('roomId') === 'dm')
                return Response.json({
                    room: { _id: 'dm', t: 'd', uids: ['bot', 'owner'], usersCount: 2, encrypted },
                });
            if (url.pathname === '/api/v1/chat.sendMessage') {
                sent.push(await req.json());
                return Response.json({ message: { _id: 'response', rid: 'dm' } });
            }
            if (url.pathname !== '/api/v1/rooms.history')
                return new Response(null, { status: 404 });
            const rid = url.searchParams.get('roomId')!;
            const item = (_id: string, msg: string, from = 'owner', time = Number(_id)) => ({
                _id,
                rid,
                msg,
                u: { _id: from },
                ts: new Date(time * 1000).toISOString(),
            });
            const first = !reads.has(rid);
            const older = url.searchParams.get('previous') === '3200';
            reads.add(rid);
            return Response.json({
                messages: first
                    ? [item('1', 'old')]
                    : older
                      ? [
                            item('3', 'pair join-once'),
                            item('2', 'pair join-once', 'stranger'),
                            item('1', 'old'),
                        ]
                      : [
                            item('6', 'Later'),
                            item('5', 'Echo', 'bot'),
                            item('4', 'First'),
                            item('other', 'Unpaired', 'stranger', 3.2),
                        ],
                cursor: { previous: older || first ? null : '3200' },
            });
        },
    });
    const h = testHost(),
        watcher = testHost(),
        auth = { server: server.url.origin, userId: 'bot', token: 'sample' };
    const dm = rocket.start({ ...auth, user: '@sam' }, h.host);
    const feed = rocketChannel.start({ ...auth, channel: '#news' }, watcher.host);
    try {
        await h.until(() => h.messages.length === 2);
        await watcher.until(() => watcher.events.length === 3);
        expect(h.claims).toEqual(['owner']);
        expect(h.messages).toMatchObject([{ text: 'First' }, { text: 'Later' }]);
        expect(watcher.events.map((e) => e.key)).toEqual(['other', '4', '6']);
        expect(watcher.messages).toEqual([]);
        expect(await dm.deliver!({ text: 'Hello' })).toEqual(['response']);
        expect(sent[1]).toEqual({ message: { rid: 'dm', msg: 'Hello' } });
        encrypted = true;
        await expect(dm.deliver!({ text: 'private' })).rejects.toThrow('unencrypted');
        expect(sent).toHaveLength(2);
    } finally {
        await dm.stop();
        await feed.stop();
        await server.stop(true);
    }
});
