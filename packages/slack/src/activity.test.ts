import type { ServerWebSocket } from 'bun';
import { expect, it } from 'vitest';
import { testHost } from '../../kit/test-host';
import { activity, activitySignal } from './activity';
import chat, { type Envelope } from './slack';

it('keeps edits, membership, pin changes and replies in their requested Slack channel', () => {
    const parse = (event: NonNullable<Envelope['payload']>['event']) =>
        activity(
            { type: 'events_api', payload: { event_id: 'stable', event } },
            { channel: 'C123' },
        );
    expect(parse({ type: 'member_left_channel', channel: 'C123', user: 'U2' })?.details).toEqual({
        event: 'member_left_channel',
        channel: 'C123',
        user: 'U2',
    });
    expect(
        parse({ type: 'pin_removed', channel_id: 'C123', item: { message: { ts: '1' } } })?.details,
    ).toEqual({ event: 'pin_removed', channel: 'C123', ts: '1' });
    const revision = parse({
        type: 'message',
        channel: 'C123',
        subtype: 'message_changed',
        message: { ts: '1', text: 'private', edited: { user: 'U2' } },
    });
    expect(revision?.details).toEqual({ event: 'edited', channel: 'C123', user: 'U2', ts: '1' });
    expect(JSON.stringify(revision)).not.toContain('private');
    expect(
        parse({ type: 'message', channel: 'C123', text: 'hi', ts: '2', thread_ts: '1' }),
    ).toMatchObject({ key: 'stable', details: { event: 'reply', thread: '1' } });
    expect(parse({ type: 'message', channel: 'C123', text: 'pair 123' })).toBeUndefined();
    expect(parse({ type: 'message', channel: 'C123', text: 'hi', bot_id: 'b' })).toBeUndefined();
    expect(
        parse({ type: 'message', channel: 'C123', text: 'secret', channel_type: 'im' }),
    ).toBeUndefined();
    expect(parse({ type: 'message', channel: 'C987', text: 'different' })).toBeUndefined();
});

it('watches app mentions only in the selected Slack channel and keeps pairing details private', () => {
    const mention = {
        type: 'app_mention',
        channel: 'C123',
        user: 'U2',
        ts: '9.5',
        thread_ts: '9.2',
        text: '<@BOT> What changed?',
    };
    const filter = { channel: 'C123', events: 'App mentions' } as const;
    const parse = (event: NonNullable<Envelope['payload']>['event']) =>
        activity({ type: 'events_api', payload: { event_id: 'e1', event } }, filter);
    expect(parse(mention)?.details).toEqual({
        event: 'app_mention',
        channel: 'C123',
        user: 'U2',
        ts: '9.5',
        thread: '9.2',
        text: mention.text,
    });
    expect(parse({ ...mention, type: 'message' })).toBeUndefined();
    expect(parse({ ...mention, channel: 'C456' })).toBeUndefined();
    expect(parse({ ...mention, channel_type: 'im' })).toBeUndefined();
    expect(parse({ ...mention, bot_id: 'B1' })).toBeUndefined();
    expect(parse({ ...mention, text: '<@BOT> pair invite' })).toBeUndefined();
    expect(parse({ ...mention, text: 'pair invite <@BOT>' })).toBeUndefined();
});

it('uses one Slack socket, acknowledges once and keeps paired DMs separate from watched activity', async () => {
    let opened = 0;
    const acks: string[] = [];
    let socket: ServerWebSocket<unknown> | undefined;
    const server = Bun.serve({
        port: 0,
        fetch(req, srv) {
            const path = new URL(req.url).pathname;
            if (path === '/events')
                return srv.upgrade(req) ? undefined : new Response(null, { status: 400 });
            if (path.endsWith('/apps.connections.open'))
                return Response.json({ ok: true, url: 'ws://127.0.0.1:' + srv.port + '/events' });
            return Response.json({ ok: true, user_id: 'bot', team_id: 'team' });
        },
        websocket: {
            open(ws) {
                socket = ws;
                opened++;
                ws.send(JSON.stringify({ type: 'hello' }));
            },
            message(_ws, raw) {
                acks.push(JSON.parse(String(raw)).envelope_id);
            },
        },
    });
    const dm = testHost(),
        watcher = testHost();
    const api = server.url.origin + '/api';
    const appToken = 'test-shared-app';
    const running = chat.start({ appToken, botToken: 'sample', api }, dm.host);
    const send = (id: string, event: Record<string, unknown>) =>
        socket!.send(
            JSON.stringify({
                envelope_id: id,
                type: 'events_api',
                payload: { event_id: 'event-' + id, event },
            }),
        );
    try {
        await dm.until(() => !!socket);
        expect(
            activitySignal(api).check({
                appToken,
                channel: 'https://example.slack.com/archives/C1/p1722874567123456',
            }),
        ).toContain('one thread');
        const live = activitySignal(api).start(
            { appToken, channel: 'https://example.slack.com/archives/C1', events: 'Reactions' },
            watcher.host,
        );
        try {
            await watcher.until(() => watcher.statuses.some((s) => s.includes('Watching Slack')));
            send('a', {
                type: 'message',
                user: 'U1',
                channel: 'D1',
                channel_type: 'im',
                text: 'pair join-once',
                ts: '3',
            });
            await dm.until(() => dm.claims.length === 1 && dm.memo.has('paired'));
            send('b', {
                type: 'message',
                user: 'U1',
                channel: 'D1',
                channel_type: 'im',
                text: 'for me',
                ts: '4',
            });
            send('c', {
                type: 'reaction_added',
                user: 'U2',
                item: { channel: 'C2', ts: '5' },
                reaction: 'eyes',
            });
            send('d', {
                type: 'reaction_added',
                user: 'U2',
                item: { channel: 'C1', ts: '6' },
                reaction: 'eyes',
            });
            send('e', { type: 'message', user: 'U2', channel: 'C1', text: 'a regular post' });
            await watcher.until(
                () => watcher.events.length > 0 && dm.messages.length > 0 && acks.length === 5,
            );
            expect(acks).toEqual(['a', 'b', 'c', 'd', 'e']);
            expect(opened).toBe(1);
            expect(watcher.events).toEqual([
                expect.objectContaining({
                    key: 'event-d',
                    details: {
                        event: 'reaction_added',
                        channel: 'C1',
                        ts: '6',
                        user: 'U2',
                        reaction: 'eyes',
                    },
                }),
            ]);
            expect(dm.messages).toEqual([expect.objectContaining({ text: 'for me' })]);
            // Slack may deliver the same post through two subscriptions in either order.
            const all = testHost(),
                mentions = testHost();
            const both = activitySignal(api).start({ appToken, channel: 'C1' }, all.host);
            const only = activitySignal(api).start(
                { appToken, channel: 'C1', events: 'App mentions' },
                mentions.host,
            );
            try {
                await all.until(() => all.statuses.some((s) => s.includes('Watching Slack')));
                await mentions.until(() =>
                    mentions.statuses.some((s) => s.includes('Watching Slack')),
                );
                const post = { channel: 'C1', user: 'U2', text: '<@BOT> Is it ready?', ts: '7.1' };
                send('m1', { ...post, type: 'message' });
                send('m2', { ...post, type: 'app_mention' });
                send('m3', { ...post, type: 'app_mention', ts: '7.2' });
                send('m4', { ...post, type: 'message', ts: '7.2' });
                send('m5', { ...post, type: 'message', ts: '7.3', text: 'Another update' });
                await all.until(
                    () =>
                        all.events.length >= 3 &&
                        mentions.events.length >= 2 &&
                        acks.includes('m5'),
                );
                const message = (ts: string) =>
                    expect.objectContaining({ details: expect.objectContaining({ ts }) });
                expect(all.events).toEqual(['7.1', '7.2', '7.3'].map(message));
                expect(mentions.events).toEqual(['7.1', '7.2'].map(message));
                expect(dm.messages).toHaveLength(1);
                expect(watcher.events).toHaveLength(1);
            } finally {
                await both.stop();
                await only.stop();
            }
        } finally {
            await live.stop();
        }
        send('f', {
            type: 'message',
            user: 'U1',
            channel: 'D1',
            channel_type: 'im',
            text: 'still here',
            ts: '7',
        });
        await dm.until(() => dm.messages.length === 2);
        expect(opened).toBe(1);
    } finally {
        await running.stop();
        void server.stop(true);
    }
});

it('tracks the chosen channel through renames and accepts only the configured slash command there', () => {
    const channel = 'C12';
    const rename: Envelope = {
        type: 'events_api',
        payload: { event: { type: 'channel_rename', channel: { id: channel, name: 'releases' } } },
    };
    expect(activity(rename, { channel })).toMatchObject({
        details: { event: 'channel_rename', channel },
    });
    expect(activity(rename, { channel: 'C34' })).toBeUndefined();
    const payload = {
        command: '/triage',
        user_id: 'U12',
        channel_id: channel,
        text: 'printer offline',
        response_url: 'must not be copied',
        trigger_id: 'private',
    };
    const slash = { type: 'slash_commands', envelope_id: 'one', payload };
    expect(activity(slash, { channel })).toBeUndefined();
    expect(activity(slash, { channel, command: '/other' })).toBeUndefined();
    expect(activity(slash, { channel: 'C23', command: '/triage' })).toBeUndefined();
    const result = activity(slash, { channel, command: '/triage' });
    expect(result?.details).toEqual({
        event: 'command',
        channel,
        user: 'U12',
        command: '/triage',
        text: 'printer offline',
    });
    expect(JSON.stringify(result)).not.toMatch(/must not|private/);
});
