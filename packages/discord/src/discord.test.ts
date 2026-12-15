import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Host } from '@sedge-hq/kit/effect';
import type { ServerWebSocket } from 'bun';
import { afterEach, describe, expect, it } from 'vitest';
import discord from './discord';

const until = async (check: () => boolean, ms = 5000) => {
    for (let waited = 0; !check(); waited += 10) {
        if (waited > ms) throw new Error('timed out');
        await Bun.sleep(10);
    }
};

interface Posted {
    readonly channel: string;
    readonly body: Record<string, unknown>;
    readonly file?: { readonly name: string; readonly bytes: Uint8Array };
}

/** A Discord of our own: the REST API under /api/v10, the Gateway at /gateway, a CDN at /cdn. */
const fakeDiscord = (options: { heartbeat?: number; ack?: boolean; close?: number } = {}) => {
    const posted: Array<Posted> = [];
    const answered: Array<{ id: string; body: Record<string, unknown> }> = [];
    const typing: Array<string> = [];
    const sent: Array<{ op: number; d: Record<string, unknown> | null }> = [];
    const connected: Array<string> = [];
    let socket: ServerWebSocket<unknown> | undefined;
    let seq = 0;
    let rateLimited = 0;
    const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch: async (request, srv) => {
            const url = new URL(request.url);
            const path = url.pathname;
            if (path === '/gateway' || path === '/resume') {
                connected.push(`${path}${url.search}`);
                return srv.upgrade(request) ? undefined : new Response('no', { status: 400 });
            }
            if (path === '/cdn/receipt.pdf') return new Response(new Uint8Array([0x25, 0x50]));
            if (path === '/cdn/gone.png') return new Response('gone', { status: 404 });
            if (request.headers.get('authorization') !== 'Bot T')
                return Response.json({ message: '401: Unauthorized', code: 0 }, { status: 401 });
            const api = path.replace(/^\/api\/v10/, '');
            if (api === '/users/@me')
                return Response.json({ id: 'B1', username: 'sedge_bot', bot: true });
            if (api === '/gateway/bot')
                return Response.json({ url: `ws://${srv.url.host}/gateway` });
            if (api === '/users/@me/channels') return Response.json({ id: 'D9', type: 1 });
            const channel = /^\/channels\/([\w-]+)\/(messages|typing)$/.exec(api);
            if (channel?.[2] === 'typing') {
                typing.push(channel[1]!);
                return new Response(null, { status: 204 });
            }
            if (channel?.[2] === 'messages') {
                // The first message after the test asks for it is refused once: wait, and retry.
                if (rateLimited === 1) {
                    rateLimited = 2;
                    return Response.json(
                        {
                            message: 'You are being rate limited.',
                            retry_after: 0.05,
                            global: false,
                        },
                        { status: 429 },
                    );
                }
                if (request.headers.get('content-type')?.startsWith('multipart/form-data')) {
                    const form = await request.formData();
                    const file = form.get('files[0]') as File;
                    posted.push({
                        channel: channel[1]!,
                        body: JSON.parse(form.get('payload_json') as string) as Record<
                            string,
                            unknown
                        >,
                        file: { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) },
                    });
                } else {
                    posted.push({
                        channel: channel[1]!,
                        body: (await request.json()) as Record<string, unknown>,
                    });
                }
                return Response.json({ id: `m${posted.length}`, channel_id: channel[1] });
            }
            const interaction = /^\/interactions\/(\w+)\/(\w+)\/callback$/.exec(api);
            if (interaction) {
                answered.push({
                    id: interaction[1]!,
                    body: (await request.json()) as Record<string, unknown>,
                });
                return new Response(null, { status: 204 });
            }
            return Response.json({ message: 'Unknown', code: 0 }, { status: 404 });
        },
        websocket: {
            open: (ws) => {
                socket = ws;
                ws.send(
                    JSON.stringify({
                        op: 10,
                        d: { heartbeat_interval: options.heartbeat ?? 45_000 },
                    }),
                );
            },
            message: (ws, data) => {
                const payload = JSON.parse(String(data)) as {
                    op: number;
                    d: Record<string, unknown> | null;
                };
                sent.push(payload);
                if (payload.op === 1 && options.ack !== false) ws.send(JSON.stringify({ op: 11 }));
                if (payload.op === 2) {
                    if (options.close) return ws.close(options.close, 'refused');
                    ws.send(
                        JSON.stringify({
                            op: 0,
                            t: 'READY',
                            s: ++seq,
                            d: {
                                session_id: 'S1',
                                resume_gateway_url: `ws://${server.url.host}/resume`,
                                user: { id: 'B1', username: 'sedge_bot', bot: true },
                            },
                        }),
                    );
                }
                if (payload.op === 6) ws.send(JSON.stringify({ op: 0, t: 'RESUMED', s: ++seq }));
            },
        },
    });
    const dispatch = (t: string, d: Record<string, unknown>) =>
        socket!.send(JSON.stringify({ op: 0, t, s: ++seq, d }));
    const dm = (id: string, author: string, content: string, more: Record<string, unknown> = {}) =>
        dispatch('MESSAGE_CREATE', {
            id,
            channel_id: `D-${author}`,
            author: { id: author, username: author },
            content,
            attachments: [],
            type: 0,
            ...more,
        });
    return {
        server,
        api: `${server.url.origin}/api/v10`,
        posted,
        answered,
        typing,
        sent,
        connected,
        socket: () => socket,
        dispatch,
        dm,
        rateLimitNext: () => {
            rateLimited = 1;
        },
        rateLimited: () => rateLimited === 2,
        seq: () => seq,
    };
};

const hostFor = (memo = new Map<string, string>()) => {
    const received: Array<Record<string, unknown>> = [];
    const statuses: Array<string> = [];
    const saved = new Map<string, Uint8Array>();
    const host: Host = {
        status: (line) => void statuses.push(line),
        memoGet: async (key) => memo.get(key),
        memoSet: async (key, value) => void memo.set(key, value),
        happened: async () => {},
        received: async (event) => void received.push(event as unknown as Record<string, unknown>),
        claim: async (code) => code === 'right-code',
        save: async (name, data) => {
            saved.set(name, data);
            return `/saved/${name}`;
        },
    };
    return { host, received, statuses, saved, memo };
};

const stops: Array<() => Promise<void>> = [];
afterEach(async () => {
    for (const stop of stops.splice(0)) await stop();
});

const start = (fake: ReturnType<typeof fakeDiscord>, memo?: Map<string, string>) => {
    const h = hostFor(memo);
    const running = discord.start({ token: 'T', api: fake.api }, h.host);
    stops.push(async () => {
        await running.stop();
        await fake.server.stop(true);
    });
    return { running, ...h };
};

describe('the discord kind, as sedge sees it', () => {
    it('lists its settings, marking the token secret so it is asked for in a hidden field', () => {
        expect(discord.fields).toEqual([
            expect.objectContaining({ name: 'token', secret: true, optional: false }),
            expect.objectContaining({ name: 'api', secret: false, optional: true }),
        ]);
        expect(discord.check({ api: 42 })).toBeTypeOf('string');
    });
});

describe('pairing and messages', () => {
    it('pairs only with the right code, answers no one else, and hands over paired DMs', async () => {
        const fake = fakeDiscord();
        const { running, received, memo } = start(fake);
        expect(await running.invite!('right-code')).toBe(
            'In Discord, send the bot @sedge_bot this message: pair right-code (open its DM: https://discord.com/users/B1)',
        );
        await until(() => fake.sent.some((p) => p.op === 2));
        // It identifies for DMs, with the token.
        expect(fake.sent.find((p) => p.op === 2)?.d).toMatchObject({ token: 'T', intents: 4096 });
        expect(fake.connected[0]).toBe('/gateway?v=10&encoding=json');

        // Strangers, and wrong codes, get nothing.
        fake.dm('1', 'U2', 'hello?');
        fake.dm('2', 'U2', 'pair wrong-code');
        fake.dm('3', 'U1', 'pair right-code');
        await until(() => fake.posted.length === 1);
        expect(fake.posted[0]).toMatchObject({
            channel: 'D-U1',
            body: { content: "Paired. I'm sedge; write to me here any time." },
        });
        expect(JSON.parse(memo.get('paired')!)).toEqual(['U1']);

        // In a server, even the paired user's message isn't for sedge; nor is a bot's.
        fake.dm('4', 'U1', 'in a server', { guild_id: 'G1', channel_id: 'C1' });
        fake.dm('5', 'U3', 'a bot', { author: { id: 'U3', bot: true } });
        fake.dm('6', 'U2', 'still me, unpaired');
        fake.dm('7', 'U1', 'what is **on** today?');
        await until(() => received.length === 1);
        await Bun.sleep(50);
        expect(received).toEqual([
            { _tag: 'Message', from: 'D-U1', text: 'what is **on** today?', key: '7' },
        ]);
        expect(fake.posted).toHaveLength(1);

        await running.working!('D-U1');
        expect(fake.typing).toEqual(['D-U1']);
    });

    it('refuses to deliver before anyone paired', async () => {
        const fake = fakeDiscord();
        const { running } = start(fake);
        await expect(running.deliver!({ text: 'hi' })).rejects.toThrow(/not paired yet/);
    });

    it('saves files a paired user sends, says which it could not get, and maps replies', async () => {
        const fake = fakeDiscord();
        const { running, received, saved } = start(
            fake,
            new Map([
                ['paired', '["U1"]'],
                ['home', 'D-U1'],
            ]),
        );
        await until(() => fake.sent.some((p) => p.op === 2));
        const ids = await running.deliver!({ text: 'Two meetings today.' });
        expect(ids).toEqual(['D-U1:m1']);
        fake.dm('10', 'U1', 'file this', {
            attachments: [
                {
                    id: 'a1',
                    filename: 'receipt.pdf',
                    content_type: 'application/pdf',
                    url: `${fake.server.url.origin}/cdn/receipt.pdf`,
                },
                { id: 'a2', filename: 'gone.png', url: `${fake.server.url.origin}/cdn/gone.png` },
            ],
            message_reference: { message_id: 'm1', channel_id: 'D-U1' },
            referenced_message: {
                id: 'm1',
                channel_id: 'D-U1',
                author: { id: 'B1', bot: true },
                content: 'Two meetings today.',
            },
        });
        await until(() => received.length === 1);
        expect(received[0]).toEqual({
            _tag: 'Message',
            from: 'D-U1',
            text: 'file this',
            key: '10',
            files: [{ path: '/saved/receipt.pdf', name: 'receipt.pdf', type: 'application/pdf' }],
            repliedTo: { id: 'D-U1:m1', text: 'Two meetings today.' },
        });
        expect(saved.get('receipt.pdf')).toEqual(new Uint8Array([0x25, 0x50]));
        expect(fake.posted[1]?.body.content).toBe("I couldn't get gone.png (download: HTTP 404).");
    });
});

describe('replies', () => {
    it('splits long replies, puts the buttons on the last part, and sends files as attachments', async () => {
        const dir = await mkdtemp(join(tmpdir(), 'sedge-discord-'));
        await writeFile(join(dir, 'report.txt'), 'all good');
        const fake = fakeDiscord();
        const { running } = start(
            fake,
            new Map([
                ['paired', '["U1"]'],
                ['home', 'D-U1'],
            ]),
        );
        const text = Array.from({ length: 120 }, (_, i) => `line ${i} ${'x'.repeat(30)}`).join(
            '\n',
        );
        const ids = await running.deliver!({
            text,
            choices: [
                { label: 'Approve', value: 'approve:42' },
                { label: 'Deny', value: 'deny:42' },
            ],
            files: [{ path: join(dir, 'report.txt'), caption: 'The report' }],
        });
        await rm(dir, { recursive: true });
        const parts = fake.posted.slice(0, -1);
        expect(parts.length).toBeGreaterThan(1);
        expect(parts.every((p) => String(p.body.content).length <= 2000)).toBe(true);
        expect(parts.map((p) => p.body.content).join('\n')).toBe(text);
        expect(parts.slice(0, -1).every((p) => p.body.components === undefined)).toBe(true);
        expect(parts.at(-1)?.body.components).toEqual([
            {
                type: 1,
                components: [
                    { type: 2, style: 2, label: 'Approve', custom_id: 'approve:42' },
                    { type: 2, style: 2, label: 'Deny', custom_id: 'deny:42' },
                ],
            },
        ]);
        // Nobody gets pinged by what sedge writes.
        expect(parts[0]?.body.allowed_mentions).toEqual({ parse: [] });
        expect(fake.posted.at(-1)).toMatchObject({
            channel: 'D-U1',
            body: { content: 'The report', attachments: [{ id: 0, filename: 'report.txt' }] },
            file: { name: 'report.txt', bytes: new TextEncoder().encode('all good') },
        });
        expect(ids).toEqual(fake.posted.map((_, i) => `D-U1:m${i + 1}`));
    });

    it('turns button clicks into picks, answering them, and ignores clicks from anyone else', async () => {
        const fake = fakeDiscord();
        const { running, received } = start(
            fake,
            new Map([
                ['paired', '["U1"]'],
                ['home', 'D-U1'],
            ]),
        );
        await until(() => fake.sent.some((p) => p.op === 2));
        const long = `run:${'x'.repeat(150)}`;
        await running.deliver!({
            text: 'May I merge it?',
            choices: [
                { label: 'Yes', value: 'yes' },
                { label: 'Run it', value: long },
            ],
        });
        const buttons = (
            fake.posted[0]!.body.components as Array<{
                components: Array<{ custom_id: string; label: string }>;
            }>
        )[0]!.components;
        // A value too long for Discord goes by a short id, and comes back whole.
        expect(buttons[1]!.custom_id.length).toBeLessThanOrEqual(100);
        const click = (id: string, user: string, customId: string) =>
            fake.dispatch('INTERACTION_CREATE', {
                id,
                token: `tok${id}`,
                type: 3,
                channel_id: 'D-U1',
                user: { id: user },
                data: { custom_id: customId, component_type: 2 },
                message: {
                    id: 'm1',
                    content: 'May I merge it?',
                    components: [{ type: 1, components: buttons.map((b) => ({ type: 2, ...b })) }],
                },
            });
        click('i1', 'U2', 'yes');
        click('i2', 'U1', 'yes');
        click('i3', 'U1', buttons[1]!.custom_id);
        await until(() => received.length === 2);
        expect(received).toEqual([
            { _tag: 'Picked', from: 'D-U1', value: 'yes', key: 'm1:yes' },
            { _tag: 'Picked', from: 'D-U1', value: long, key: `m1:${long}` },
        ]);
        // The click is answered: the buttons go and the pick shows. The stranger's isn't.
        expect(fake.answered.map((a) => a.id)).toEqual(['i2', 'i3']);
        expect(fake.answered[0]?.body).toEqual({
            type: 7,
            data: { content: 'May I merge it?\n\n✓ Yes', components: [] },
        });
    });

    it('waits and tries again when Discord says it is rate limited', async () => {
        const fake = fakeDiscord();
        const { running } = start(
            fake,
            new Map([
                ['paired', '["U1"]'],
                ['home', 'D-U1'],
            ]),
        );
        fake.rateLimitNext();
        expect(await running.deliver!({ text: 'hello' })).toEqual(['D-U1:m1']);
        expect(fake.rateLimited()).toBe(true);
        expect(fake.posted).toHaveLength(1);
    });

    it('opens the DM again when where the user wrote from was lost', async () => {
        const fake = fakeDiscord();
        const { running } = start(fake, new Map([['paired', '["U1"]']]));
        expect(await running.deliver!({ text: 'hello' })).toEqual(['D9:m1']);
    });
});

describe('the gateway', () => {
    it('resumes after the connection drops, and messages keep coming', async () => {
        const fake = fakeDiscord();
        const { running, received } = start(fake, new Map([['paired', '["U1"]']]));
        await until(() => fake.sent.some((p) => p.op === 2));
        await until(() => fake.seq() === 1);
        fake.dm('1', 'U1', 'before');
        await until(() => received.length === 1);
        fake.socket()!.close(4000, 'going away');
        await until(() => fake.sent.some((p) => p.op === 6));
        expect(fake.connected.at(-1)).toBe('/resume?v=10&encoding=json');
        // It resumes the session where it left off, so nothing in between is lost.
        expect(fake.sent.find((p) => p.op === 6)?.d).toEqual({
            token: 'T',
            session_id: 'S1',
            seq: 2,
        });
        fake.dm('2', 'U1', 'after');
        await until(() => received.length === 2);
        expect(received.map((r) => r.text)).toEqual(['before', 'after']);
        // Discord asking it to reconnect works the same way.
        fake.socket()!.send(JSON.stringify({ op: 7, d: null }));
        await until(() => fake.sent.filter((p) => p.op === 6).length === 2);
        fake.dm('3', 'U1', 'again');
        await until(() => received.length === 3);
        await running.stop();
    });

    it('reconnects when heartbeats go unanswered', async () => {
        const fake = fakeDiscord({ heartbeat: 40, ack: false });
        start(fake);
        await until(() => fake.sent.some((p) => p.op === 6));
        expect(fake.sent.filter((p) => p.op === 1).length).toBeGreaterThan(0);
    });

    it('reports a refused token to the host after one Gateway connection', async () => {
        const fake = fakeDiscord({ close: 4004 });
        const { statuses } = start(fake);
        // A REST retry before the Gateway opens is unrelated to its close code.
        await until(() => statuses.some((s) => s.includes('(4004)')));
        expect(statuses).toContainEqual(
            expect.stringMatching(/^failed.*Discord refused the bot token \(4004\)/),
        );
        expect(fake.connected).toHaveLength(1);
    });
});
