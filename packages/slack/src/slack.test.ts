import type { ServerWebSocket } from 'bun';
import { expect, it } from 'vitest';
import slack from './slack';

const until = async (check: () => boolean, ms = 3000) => {
    for (let waited = 0; !check(); waited += 10) {
        if (waited > ms) throw new Error('timed out');
        await Bun.sleep(10);
    }
};

it('pairs through a code, takes DMs and picks, and replies with buttons, over Socket Mode', async () => {
    const posted: Array<Record<string, unknown>> = [];
    const acks: Array<string> = [];
    let socket: ServerWebSocket<unknown> | undefined;
    const server = Bun.serve({
        port: 0,
        fetch: async (request, srv) => {
            const path = new URL(request.url).pathname;
            if (path === '/ws')
                return srv.upgrade(request) ? undefined : new Response('no', { status: 400 });
            const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
            const ok = (more: Record<string, unknown> = {}) => Response.json({ ok: true, ...more });
            if (path.endsWith('/auth.test'))
                return ok({ user_id: 'UBOT', team_id: 'T1', bot_id: 'B1', team: 'Acme' });
            if (path.endsWith('/bots.info')) return ok({ bot: { app_id: 'A1' } });
            if (path.endsWith('/apps.connections.open'))
                return ok({ url: `ws://localhost:${srv.port}/ws` });
            if (path.endsWith('/chat.postMessage')) {
                posted.push(body);
                return ok({ ts: '1.1' });
            }
            return ok();
        },
        websocket: {
            open: (ws) => {
                socket = ws;
                ws.send(JSON.stringify({ type: 'hello' }));
            },
            message: (_ws, data) =>
                void acks.push((JSON.parse(String(data)) as { envelope_id: string }).envelope_id),
        },
    });
    const dm = (id: string, user: string, text: string, thread?: string) =>
        socket!.send(
            JSON.stringify({
                envelope_id: id,
                type: 'events_api',
                payload: {
                    event: {
                        type: 'message',
                        channel_type: 'im',
                        channel: 'D1',
                        user,
                        text,
                        ts: id,
                        ...(thread ? { thread_ts: thread } : {}),
                    },
                },
            }),
        );

    const received: Array<unknown> = [];
    const running = slack.start(
        { appToken: 'xapp', botToken: 'xoxb', api: `${server.url.origin}/api` },
        {
            status: () => {},
            memoGet: async () => undefined,
            memoSet: async () => {},
            happened: async () => {},
            received: async (event) => void received.push(event),
            claim: async (code) => code === 'right-code',
        },
    );
    expect(await running.invite!('right-code')).toBe(
        'In Slack, send the sedge bot this message: pair right-code (open its DM: https://slack.com/app_redirect?app=A1&team=T1)',
    );
    await until(() => socket !== undefined);

    // Strangers, and wrong codes, get nothing.
    dm('e1', 'U2', 'hello?');
    dm('e2', 'U2', 'pair wrong-code');
    dm('e3', 'U1', 'pair right-code');
    await until(() => posted.length === 1);
    expect(posted[0]).toMatchObject({
        channel: 'D1',
        text: "Paired. I'm sedge; write to me here any time.",
    });

    dm('e4', 'U1', 'what is **on** today?');
    await until(() => received.length === 1);
    expect(received[0]).toEqual({
        _tag: 'Message',
        from: 'D1',
        text: 'what is **on** today?',
        key: 'e4',
    });

    const sent = await running.deliver!({
        text: 'May I **merge** it?',
        choices: [{ label: 'Yes', value: 'yes' }],
    });
    // A reply in that message's thread says it's the one they answer.
    expect(sent).toEqual(['D1:1.1']);
    dm('r1', 'U1', 'which one?', '1.1');
    await until(() => received.length === 2);
    expect(received.pop()).toMatchObject({
        text: 'which one?',
        repliedTo: { id: 'D1:1.1' },
    });
    expect(posted[1]).toMatchObject({
        channel: 'D1',
        text: 'May I *merge* it?',
        blocks: [
            { type: 'section', text: { type: 'mrkdwn', text: 'May I *merge* it?' } },
            {
                type: 'actions',
                elements: [
                    { type: 'button', text: { type: 'plain_text', text: 'Yes' }, value: 'yes' },
                ],
            },
        ],
    });

    socket!.send(
        JSON.stringify({
            envelope_id: 'e5',
            type: 'interactive',
            payload: {
                type: 'block_actions',
                user: { id: 'U1' },
                channel: { id: 'D1' },
                actions: [{ value: 'yes', text: { text: 'Yes' } }],
                message: { ts: '1.1', text: 'May I merge it?' },
            },
        }),
    );
    await until(() => received.length === 2);
    expect(received[1]).toEqual({ _tag: 'Picked', from: 'D1', value: 'yes', key: '1.1:yes' });
    await until(() => acks.length === 6);
    expect(acks).toEqual(['e1', 'e2', 'e3', 'e4', 'r1', 'e5']);

    await running.stop();
    void server.stop(true);
});

it('with an account, talks as you in your DM with yourself, and ignores your other DMs and its own echoes', async () => {
    const posted: Array<{ auth: string | null; body: Record<string, unknown> }> = [];
    const acks: Array<string> = [];
    const opened: Array<string | null> = [];
    let socket: ServerWebSocket<unknown> | undefined;
    const server = Bun.serve({
        port: 0,
        fetch: async (request, srv) => {
            const path = new URL(request.url).pathname;
            if (path === '/ws')
                return srv.upgrade(request) ? undefined : new Response('no', { status: 400 });
            const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
            const auth = request.headers.get('authorization');
            const ok = (more: Record<string, unknown> = {}) => Response.json({ ok: true, ...more });
            if (path.endsWith('/apps.connections.open')) {
                opened.push(auth);
                return ok({ url: `ws://localhost:${srv.port}/ws` });
            }
            if (auth !== 'Bearer xoxp-you')
                return Response.json({ ok: false, error: 'invalid_auth' });
            // A user token: no bot.
            if (path.endsWith('/auth.test'))
                return ok({ user_id: 'UME', user: 'ann', team_id: 'T1', team: 'Acme' });
            if (path.endsWith('/chat.postMessage')) {
                posted.push({ auth, body });
                return ok({ ts: `p${posted.length}` });
            }
            return ok();
        },
        websocket: {
            open: (ws) => {
                socket = ws;
                ws.send(JSON.stringify({ type: 'hello' }));
            },
            message: (_ws, data) =>
                void acks.push((JSON.parse(String(data)) as { envelope_id: string }).envelope_id),
        },
    });
    const dm = (id: string, channel: string, user: string, text: string, ts = id) =>
        socket!.send(
            JSON.stringify({
                envelope_id: id,
                type: 'events_api',
                payload: {
                    event: { type: 'message', channel_type: 'im', channel, user, text, ts },
                },
            }),
        );
    const received: Array<unknown> = [];
    const running = slack.start(
        {
            appToken: 'xapp',
            account: { account: 'me', provider: 'slack', address: 'ann (Acme)' },
            api: `${server.url.origin}/api`,
        },
        {
            status: () => {},
            memoGet: async () => undefined,
            memoSet: async () => {},
            happened: async () => {},
            received: async (event) => void received.push(event),
            claim: async (code) => code === 'right-code',
            accessToken: async () => 'xoxp-you',
        },
    );
    expect(await running.invite!('right-code')).toMatch(
        /your DM with yourself .* pair right-code\. sedge reads and answers there as you\./,
    );
    await until(() => socket !== undefined);
    // Socket Mode still runs on the app-level token.
    expect(opened).toEqual(['Bearer xapp']);

    // Someone else, writing to you with the code, pairs nothing: only you can.
    dm('e1', 'DANN', 'U2', 'pair right-code');
    dm('e2', 'DSELF', 'UME', 'pair right-code');
    await until(() => posted.length === 1);
    expect(posted[0]).toMatchObject({ auth: 'Bearer xoxp-you', body: { channel: 'DSELF' } });
    // Slack sends sedge's own post back, as yours: not a message for it.
    dm('e3', 'DSELF', 'UME', String(posted[0]!.body.text), 'p1');
    // What you write to a colleague is not for sedge either.
    dm('e4', 'DANN', 'UME', 'see you at 5');
    dm('e5', 'DSELF', 'UME', 'what is on today?');
    await until(() => received.length === 1);
    expect(received[0]).toEqual({
        _tag: 'Message',
        from: 'DSELF',
        text: 'what is on today?',
        key: 'e5',
    });

    await running.deliver!({ text: 'Two meetings.' });
    expect(posted[1]?.body).toMatchObject({ channel: 'DSELF', text: 'Two meetings.' });
    dm('e6', 'DSELF', 'UME', 'Two meetings.', 'p2');
    await until(() => acks.length === 6);
    await Bun.sleep(30);
    expect(received).toHaveLength(1);

    await running.stop();
    void server.stop(true);
});

it("posts in a channel when the agent acts, with the bot token, and passes on Slack's refusal", async () => {
    const posted: Array<{ auth: string | null; body: Record<string, unknown> }> = [];
    const server = Bun.serve({
        port: 0,
        fetch: async (request) => {
            const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
            if (new URL(request.url).pathname.endsWith('/chat.postMessage')) {
                if (body.channel === '#secret')
                    return Response.json({ ok: false, error: 'not_in_channel' });
                posted.push({ auth: request.headers.get('authorization'), body });
            }
            return Response.json({ ok: true, user_id: 'U', team_id: 'T', bot_id: 'B' });
        },
    });
    const running = slack.start(
        { appToken: 'xapp', botToken: 'xoxb-1', api: `${server.url.origin}/api` },
        {
            status: () => {},
            memoGet: async () => undefined,
            memoSet: async () => {},
            happened: async () => {},
            received: async () => {},
            claim: async () => false,
        },
    );
    expect(await running.act!('post', { channel: '#deploys', text: 'Deployed **v2**.' })).toBe(
        'Posted in #deploys.',
    );
    expect(posted[0]?.auth).toBe('Bearer xoxb-1');
    expect(posted[0]?.body.channel).toBe('#deploys');
    await expect(running.act!('post', { channel: '#secret', text: 'hi' })).rejects.toThrow(
        /not_in_channel/,
    );
    await running.stop();
    await server.stop(true);
});

it('saves files a paired user shares in the DM, fetched with the bot token', async () => {
    const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
    const posted: Array<Record<string, unknown>> = [];
    let socket: ServerWebSocket<unknown> | undefined;
    const server = Bun.serve({
        port: 0,
        fetch: async (request, srv) => {
            const path = new URL(request.url).pathname;
            if (path === '/ws')
                return srv.upgrade(request) ? undefined : new Response('no', { status: 400 });
            if (path === '/files/receipt.pdf')
                return request.headers.get('authorization') === 'Bearer xoxb'
                    ? new Response(PDF, { headers: { 'content-type': 'application/pdf' } })
                    : new Response('<html>login</html>', {
                          headers: { 'content-type': 'text/html' },
                      });
            if (path === '/files/private.png')
                return new Response('<html>login</html>', {
                    headers: { 'content-type': 'text/html' },
                });
            const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
            const ok = (more: Record<string, unknown> = {}) => Response.json({ ok: true, ...more });
            if (path.endsWith('/auth.test'))
                return ok({ user_id: 'UBOT', team_id: 'T1', bot_id: 'B1', team: 'Acme' });
            if (path.endsWith('/apps.connections.open'))
                return ok({ url: `ws://localhost:${srv.port}/ws` });
            if (path.endsWith('/chat.postMessage')) posted.push(body);
            return ok();
        },
        websocket: {
            open: (ws) => {
                socket = ws;
                ws.send(JSON.stringify({ type: 'hello' }));
            },
            message: () => {},
        },
    });
    const received: Array<unknown> = [];
    const saved = new Map<string, Uint8Array>();
    const running = slack.start(
        { appToken: 'xapp', botToken: 'xoxb', api: `${server.url.origin}/api` },
        {
            status: () => {},
            memoGet: async (key) => (key === 'paired' ? '["U1"]' : undefined),
            memoSet: async () => {},
            happened: async () => {},
            received: async (event) => void received.push(event),
            claim: async () => false,
            save: async (name, data) => {
                saved.set(name, data);
                return `/saved/${name}`;
            },
        },
    );
    await until(() => socket !== undefined);
    socket!.send(
        JSON.stringify({
            envelope_id: 'f1',
            type: 'events_api',
            payload: {
                event: {
                    type: 'message',
                    subtype: 'file_share',
                    channel_type: 'im',
                    channel: 'D1',
                    user: 'U1',
                    text: 'file this one',
                    ts: 'f1',
                    files: [
                        {
                            name: 'receipt.pdf',
                            mimetype: 'application/pdf',
                            url_private_download: `${server.url.origin}/files/receipt.pdf`,
                        },
                        {
                            name: 'private.png',
                            mimetype: 'image/png',
                            url_private_download: `${server.url.origin}/files/private.png`,
                        },
                    ],
                },
            },
        }),
    );
    await until(() => received.length === 1);
    await running.stop();
    await server.stop(true);
    expect(received[0]).toEqual({
        _tag: 'Message',
        from: 'D1',
        text: 'file this one',
        key: 'f1',
        files: [{ path: '/saved/receipt.pdf', name: 'receipt.pdf', type: 'application/pdf' }],
    });
    expect(saved.get('receipt.pdf')).toEqual(PDF);
    // The one it couldn't fetch is named, with why.
    expect(posted[0]?.text).toBe(
        "I couldn't get private.png (the app needs the files:read scope).",
    );
});
