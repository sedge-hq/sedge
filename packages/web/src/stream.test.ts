import type { Happening } from '@sedge-hq/kit';
import { describe, expect, it } from 'vitest';
import stream, { sseReader } from './stream';

const fakeHost = () => {
    const memo = new Map<string, string>();
    const happened: Array<Happening> = [];
    return {
        happened,
        memo,
        host: {
            status: () => {},
            memoGet: async (key: string) => memo.get(key),
            memoSet: async (key: string, value: string) => void memo.set(key, value),
            happened: async (h: Happening) => void happened.push(h),
            received: async () => {},
            claim: async () => false,
        },
    };
};
const until = async (check: () => boolean) => {
    for (let i = 0; i < 500 && !check(); i++) await Bun.sleep(10);
};

describe('server-sent events', () => {
    it('reads events split anywhere, with names, ids and comments', () => {
        const reader = sseReader();
        const text =
            ': hello\r\nevent: alert\r\nid: 7\r\ndata: {"a":\r\ndata: 1}\r\n\r\ndata: plain\n\nretry: 50\n';
        const out = Array.from({ length: text.length }, (_, i) =>
            reader.push(text.charAt(i)),
        ).flat();
        expect(out).toEqual([{ data: '{"a":\n1}', event: 'alert', id: '7' }, { data: 'plain' }]);
        expect(reader.state).toEqual({ retry: 50, lastId: '7' });
    });
});

describe('stream', () => {
    it('reports each event, skips keepalives, and picks up where it left off after the server drops it', async () => {
        const asked: Array<string | null> = [];
        const auth: Array<string | null> = [];
        let connections = 0;
        const server = Bun.serve({
            port: 0,
            fetch: (request) => {
                asked.push(request.headers.get('last-event-id'));
                auth.push(request.headers.get('authorization'));
                const first = connections++ === 0;
                const body = first
                    ? 'retry: 20\n\nevent: open\ndata: {"event":"open"}\n\nid: 1\ndata: {"title":"Backup","message":"failed on nas","priority":5}\n\n'
                    : 'id: 2\ndata: disk at 91%\n\n';
                return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
            },
        });
        const { host, happened, memo } = fakeHost();
        const running = stream.start({ url: server.url.href, token: 't0k' }, host);
        await until(() => happened.length >= 2);
        await running.stop();
        void server.stop(true);
        expect(asked.slice(0, 2)).toEqual([null, '1']);
        expect(auth[0]).toBe('Bearer t0k');
        expect(happened.slice(0, 2)).toEqual([
            {
                text: `${server.url.host}: Backup: failed on nas`,
                details: {
                    url: server.url.href,
                    id: '1',
                    data: { title: 'Backup', message: 'failed on nas', priority: 5 },
                },
                key: 'id:1',
            },
            {
                text: `${server.url.host}: disk at 91%`,
                details: { url: server.url.href, id: '2', data: 'disk at 91%' },
                key: 'id:2',
            },
        ]);
        // A restart resumes after the last event too.
        expect(memo.get('lastEventId')).toBe('2');
    });

    it('does not skip later events in a chunk when the stream stops during delivery', async () => {
        const { host, happened, memo } = fakeHost();
        const server = Bun.serve({
            port: 0,
            fetch: () =>
                new Response('id: 11\ndata: apple\n\nid: 12\ndata: pear\n\n', {
                    headers: { 'content-type': 'text/event-stream' },
                }),
        });
        const pending = Promise.withResolvers<void>();
        const running = stream.start(
            { url: server.url.href },
            {
                ...host,
                happened: async (h) => {
                    await host.happened(h);
                    if (h.key === 'id:12') await pending.promise;
                },
            },
        );
        try {
            await until(() => happened.length === 2);
            expect(happened.map((h) => h.key)).toEqual(['id:11', 'id:12']);
            expect(memo.get('lastEventId')).toBe('11');
        } finally {
            pending.resolve();
            await running.stop();
            void server.stop(true);
        }
    });

    it('announces a sustained outage once, then a recovery without leaking the stream address', async () => {
        const { host, happened } = fakeHost();
        let step = 0;
        const streamReply = (data: string) =>
            new Response(data, { headers: { 'content-type': 'text/event-stream' } });
        const server = Bun.serve({
            port: 0,
            fetch: () => {
                step++;
                if (step === 1) return streamReply('retry: 100\n\nevent: ping\ndata: start\n\n');
                if (step < 6) return new Response('offline', { status: 503 });
                return streamReply('event: ping\ndata: healthy\n\n');
            },
        });
        const running = stream.start(
            { url: server.url.href + 'news?token={token}', token: 'hidden', outages: true },
            host,
        );
        try {
            await until(() => happened.length >= 2);
            expect(happened.map((h) => h.details)).toEqual([
                { event: 'down', host: server.url.host, failures: 3 },
                { event: 'up', host: server.url.host },
            ]);
            expect(JSON.stringify(happened)).not.toContain('token');
            expect(step).toBeGreaterThanOrEqual(6);
        } finally {
            await running.stop();
            void server.stop(true);
        }
    });

    it('sends the token and the hello messages on a WebSocket, and reports what comes back', async () => {
        const got: Array<string> = [];
        let auth: string | null = null;
        const server = Bun.serve({
            port: 0,
            fetch: (request, srv) => {
                auth = request.headers.get('x-ha-token');
                return srv.upgrade(request) ? undefined : new Response('no', { status: 400 });
            },
            websocket: {
                open: (ws) => void ws.send('{"type":"auth_required"}'),
                message: (ws, message) => {
                    got.push(String(message));
                    if (got.length === 2) {
                        ws.send('{"type":"auth_ok"}');
                        ws.send(
                            '{"id":1,"type":"event","event":{"event_type":"state_changed","data":{"entity_id":"binary_sensor.door","new_state":{"state":"on"}}}}',
                        );
                    }
                },
            },
        });
        const { host, happened } = fakeHost();
        const running = stream.start(
            {
                url: `ws://127.0.0.1:${server.port}/api/websocket`,
                headers: ['X-HA-Token: {token}'],
                token: 'secret',
                send: [
                    '{"type":"auth","access_token":"{token}"}',
                    '{"id":1,"type":"subscribe_events"}',
                ],
            },
            host,
        );
        await until(() => happened.length > 0);
        await running.stop();
        void server.stop(true);
        expect(auth).toBe('secret');
        expect(got).toEqual([
            '{"type":"auth","access_token":"secret"}',
            '{"id":1,"type":"subscribe_events"}',
        ]);
        expect(happened).toHaveLength(1);
        expect(happened[0]?.details).toMatchObject({
            data: { type: 'event', event: { data: { new_state: { state: 'on' } } } },
        });
    });
});
