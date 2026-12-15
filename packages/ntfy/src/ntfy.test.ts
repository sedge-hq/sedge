import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Host } from '@sedge-hq/kit/effect';
import { afterEach, describe, expect, it } from 'vitest';
import { splitText } from './api';
import ntfy, { TITLE, weakTopic } from './ntfy';

const TOPIC = 'sedge-k3j9x2mq7wd4hz8f';

const until = async (check: () => boolean, ms = 5000) => {
    for (let waited = 0; !check(); waited += 10) {
        if (waited > ms) throw new Error('timed out');
        await Bun.sleep(10);
    }
};

interface Stored {
    readonly id: string;
    readonly time: number;
    readonly event: 'message';
    readonly topic: string;
    readonly message: string;
    readonly title?: string;
    readonly tags?: ReadonlyArray<string>;
    readonly priority?: number;
    readonly markdown?: boolean;
    readonly actions?: ReadonlyArray<{
        action: string;
        label: string;
        url: string;
        method: string;
        headers: Record<string, string>;
        body: string;
    }>;
    readonly attachment?: { name: string; url: string; type?: string };
}

/**
 * A stand-in for an ntfy server: it keeps what's published, streams it as JSON lines to whoever
 * subscribes (including other messages in the cursor’s second), takes files, and refuses requests without the token.
 */
const fakeNtfy = (options: { token?: string; attachments?: boolean; time?: number } = {}) => {
    const messages: Array<Stored> = [];
    const streams = new Set<{ topic: string; push: (line: string) => void; end: () => void }>();
    const files = new Map<string, { data: Uint8Array; type: string }>();
    const subscribed: Array<string> = [];
    let next = 0;
    const encoder = new TextEncoder();

    const add = (message: Omit<Stored, 'id' | 'time' | 'event'>) => {
        const stored = {
            id: `m${String(++next).padStart(4, '0')}`,
            time: options.time ?? Math.floor(Date.now() / 1000),
            event: 'message' as const,
            ...message,
        };
        messages.push(stored);
        for (const stream of streams)
            if (stream.topic === stored.topic) stream.push(JSON.stringify(stored));
        return stored;
    };

    const server = Bun.serve({
        port: 0,
        idleTimeout: 0,
        fetch: async (request) => {
            const url = new URL(request.url);
            const parts = url.pathname.split('/').filter(Boolean);
            if (parts[0] === 'file') {
                const file = files.get(parts[1]!);
                return file
                    ? new Response(file.data, { headers: { 'content-type': file.type } })
                    : new Response('gone', { status: 404 });
            }
            if (options.token && request.headers.get('authorization') !== `Bearer ${options.token}`)
                return Response.json(
                    { code: 40301, http: 403, error: 'forbidden' },
                    { status: 403 },
                );
            if (request.method === 'GET' && parts[1] === 'json') {
                const topic = parts[0]!;
                const since = url.searchParams.get('since');
                const here = messages.filter((m) => m.topic === topic);
                const at = since ? here.findIndex((m) => m.id === since) : -1;
                const replay = !since
                    ? []
                    : /^\d+$/.test(since)
                      ? here.filter((m) => m.time >= Number(since))
                      : at >= 0
                        ? here.filter((m, i) => i > at || (i < at && m.time >= here[at]!.time))
                        : here;
                if (url.searchParams.has('poll'))
                    return new Response(replay.map((m) => JSON.stringify(m) + '\n').join(''));
                subscribed.push(url.search);
                let entry: { topic: string; push: (line: string) => void; end: () => void };
                return new Response(
                    new ReadableStream({
                        start: (controller) => {
                            const push = (line: string) =>
                                controller.enqueue(encoder.encode(`${line}\n`));
                            push(JSON.stringify({ id: 'open', event: 'open', topic }));
                            for (const m of replay) push(JSON.stringify(m));
                            entry = {
                                topic,
                                push,
                                end: () => {
                                    streams.delete(entry);
                                    controller.close();
                                },
                            };
                            streams.add(entry);
                        },
                        cancel: () => void streams.delete(entry),
                    }),
                    { headers: { 'content-type': 'application/x-ndjson' } },
                );
            }
            if (request.method === 'POST' && url.pathname === '/') {
                const body = (await request.json()) as Omit<Stored, 'id' | 'time' | 'event'>;
                return Response.json(add(body));
            }
            if (request.method === 'PUT' && parts.length === 1) {
                if (!options.attachments)
                    return Response.json(
                        {
                            code: 40014,
                            http: 400,
                            error: 'invalid request: attachments not allowed',
                        },
                        { status: 400 },
                    );
                const name = url.searchParams.get('filename') ?? 'file';
                const key = `f${files.size + 1}`;
                const type = request.headers.get('content-type') ?? 'application/octet-stream';
                files.set(key, { data: new Uint8Array(await request.arrayBuffer()), type });
                const title = url.searchParams.get('title');
                return Response.json(
                    add({
                        topic: parts[0]!,
                        message: url.searchParams.get('message') ?? `You received a file: ${name}`,
                        ...(title ? { title } : {}),
                        attachment: { name, url: `${url.origin}/file/${key}`, type },
                    }),
                );
            }
            return new Response('not found', { status: 404 });
        },
    });

    const headers: Record<string, string> = options.token
        ? { authorization: `Bearer ${options.token}` }
        : {};
    return {
        server,
        messages,
        subscribed,
        /** You, publishing to the topic from the app. */
        phone: async (message: string) => {
            const response = await fetch(`${server.url.origin}/`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ topic: TOPIC, message }),
            });
            return ((await response.json()) as Stored).id;
        },
        /** You, sending a file from the app. */
        phoneFile: async (name: string, data: Uint8Array, message?: string) => {
            await fetch(
                `${server.url.origin}/${TOPIC}?filename=${name}${message ? `&message=${encodeURIComponent(message)}` : ''}`,
                { method: 'PUT', headers: { ...headers, 'content-type': 'image/png' }, body: data },
            );
        },
        /** You, pressing a button on a notification: the phone makes the request it describes. */
        press: async (message: Stored, label: string) => {
            const action = message.actions?.find((a) => a.label === label);
            if (!action) throw new Error(`no button ${label}`);
            const response = await fetch(action.url, {
                method: action.method,
                headers: action.headers,
                body: action.body,
            });
            if (!response.ok) throw new Error(`the button's request failed: ${response.status}`);
        },
        /** A live message can reach the stream before the cached messages that came first. */
        replay: (message: Stored) => {
            for (const stream of streams) stream.push(JSON.stringify(message));
        },
        /** The connection drops, as networks do. */
        drop: () => {
            for (const stream of streams) stream.end();
        },
        streaming: () => streams.size,
    };
};

const hostFor = (memo: Map<string, string>, more: Partial<Host> = {}) => {
    const received: Array<Record<string, unknown>> = [];
    const claims: Array<[string, string]> = [];
    const statuses: Array<string> = [];
    const host: Host = {
        status: (line) => void statuses.push(line),
        memoGet: async (key) => memo.get(key),
        memoSet: async (key, value) => void memo.set(key, value),
        happened: async () => {},
        received: async (event) => void received.push(event as never),
        claim: async (code, account) => {
            claims.push([code, account]);
            return code === 'right-code';
        },
        ...more,
    };
    return { host, received, claims, statuses };
};

const running: Array<{ stop: () => Promise<void> }> = [];
const servers: Array<{ stop: (force?: boolean) => Promise<void> }> = [];
afterEach(async () => {
    for (const r of running.splice(0)) await r.stop();
    for (const s of servers.splice(0)) await s.stop(true);
});

const start = (settings: Record<string, unknown>, host: Host) => {
    const channel = ntfy.start({ topic: TOPIC, ...settings }, host);
    running.push(channel);
    return channel;
};

/** Publishes a marker and waits for sedge to get it: everything before it has been handled. */
const settled = async (
    fake: ReturnType<typeof fakeNtfy>,
    received: Array<Record<string, unknown>>,
) => {
    const marker = `sync ${Math.random()}`;
    await fake.phone(marker);
    await until(() => received.some((event) => event.text === marker));
    received.splice(
        received.findIndex((event) => event.text === marker),
        1,
    );
};

describe('the ntfy kind, as sedge sees it', () => {
    it('asks for a topic, and optionally a server and a token in a hidden field', () => {
        expect(ntfy.fields).toEqual([
            expect.objectContaining({ name: 'topic', secret: false, optional: false }),
            expect.objectContaining({ name: 'server', secret: false, optional: true }),
            expect.objectContaining({ name: 'token', secret: true, optional: true }),
        ]);
        // The topic's description offers a name nobody could guess.
        expect(ntfy.fields[0]!.description).toMatch(/for example sedge-[a-z2-9]{20}\./);
    });

    it('refuses a topic anyone could guess unless a token protects it', () => {
        expect(weakTopic('alerts', undefined)).toMatch(/Anyone who knows the topic "alerts"/);
        expect(weakTopic('alerts', 'tk_abc')).toBeUndefined();
        expect(weakTopic(TOPIC, undefined)).toBeUndefined();
        expect(weakTopic('has spaces in it, and more', undefined)).toMatch(/isn't a topic/);
    });
});

describe('pairing and talking', () => {
    it('ignores the topic until the right code pairs it, then takes messages and button presses, and never its own', async () => {
        const fake = fakeNtfy();
        servers.push(fake.server);
        const memo = new Map<string, string>();
        const { host, received, claims } = hostFor(memo);
        const channel = start({ server: fake.server.url.origin }, host);

        expect(await channel.invite!('right-code')).toBe(
            `In the ntfy app, subscribe to the topic ${TOPIC} on ${fake.server.url.origin} (or open ${fake.server.url.origin}/${TOPIC} in a browser), and publish this message to it: pair right-code`,
        );
        await until(() => fake.streaming() === 1);
        // The first time, it starts from now: nothing old on the topic is taken for the user's.
        expect(fake.subscribed[0]).toMatch(/^\?since=\d+$/);

        await fake.phone('hello?');
        await fake.phone('pair wrong-code');
        await fake.phone('pair right-code');
        await until(() => fake.messages.some((m) => m.title === TITLE));
        expect(claims).toEqual([
            ['wrong-code', `${fake.server.url.origin}/${TOPIC}`],
            ['right-code', `${fake.server.url.origin}/${TOPIC}`],
        ]);
        expect(fake.messages.at(-1)).toMatchObject({
            title: TITLE,
            message: "Paired. I'm sedge; publish to this topic to write to me any time.",
        });

        const id = await fake.phone('what is **on** today?');
        await until(() => received.length === 1);
        // Neither the message before pairing, the codes, nor sedge's own "Paired." got through.
        expect(received).toEqual([
            { _tag: 'Message', from: TOPIC, text: 'what is **on** today?', key: id },
        ]);

        const ids = await channel.deliver!({
            text: 'May I **merge** it?',
            choices: [
                { label: 'Yes', value: 'approve' },
                { label: 'No', value: 'deny' },
            ],
        });
        const question = fake.messages.find((m) => m.id === ids?.[0])!;
        expect(ids).toHaveLength(1);
        expect(question).toMatchObject({
            title: TITLE,
            message: 'May I **merge** it?',
            markdown: true,
            priority: 4,
        });
        expect(question.actions?.map((a) => [a.action, a.label])).toEqual([
            ['http', 'Yes'],
            ['http', 'No'],
        ]);

        await fake.press(question, 'No');
        await until(() => received.length === 2);
        expect(received[1]).toMatchObject({ _tag: 'Picked', from: TOPIC, value: 'deny' });

        // The question sedge published, and its "Paired.", never came back as the user's.
        await settled(fake, received);
        expect(received.map((event) => event._tag)).toEqual(['Message', 'Picked']);
    });

    it('lists more than three choices by number, and takes the number as the pick', async () => {
        const fake = fakeNtfy();
        servers.push(fake.server);
        const memo = new Map([['paired', `${fake.server.url.origin}/${TOPIC}`]]);
        const { host, received } = hostFor(memo);
        const channel = start({ server: fake.server.url.origin }, host);
        await until(() => fake.streaming() === 1);

        await channel.deliver!({
            text: 'Which one?',
            choices: ['a', 'b', 'c', 'd'].map((value) => ({ label: value.toUpperCase(), value })),
        });
        const question = fake.messages.at(-1)!;
        expect(question.actions).toBeUndefined();
        expect(question.message).toBe(
            'Which one?\n\n1. A\n2. B\n3. C\n4. D\n\nAnswer with a number.',
        );

        await fake.phone('3');
        await until(() => received.length === 1);
        expect(received[0]).toMatchObject({ _tag: 'Picked', value: 'c' });
        // Answered: the next number is a message again.
        await fake.phone('3');
        await until(() => received.length === 2);
        expect(received[1]).toMatchObject({ _tag: 'Message', text: '3' });
    });

    it('splits a long answer into parts ntfy keeps as messages, the buttons on the last', async () => {
        const fake = fakeNtfy();
        servers.push(fake.server);
        const memo = new Map([['paired', `${fake.server.url.origin}/${TOPIC}`]]);
        const { host } = hostFor(memo);
        const channel = start({ server: fake.server.url.origin }, host);
        const text = `${'ä'.repeat(1500)}\n${'b'.repeat(3000)}`;
        const ids = await channel.deliver!({ text, choices: [{ label: 'OK', value: 'ok' }] });
        expect(ids).toHaveLength(2);
        const [first, second] = ids!.map((id) => fake.messages.find((m) => m.id === id)!);
        expect(first!.message).toBe('ä'.repeat(1500));
        expect(second!.message).toBe('b'.repeat(3000));
        expect(first!.actions).toBeUndefined();
        expect(second!.actions?.map((a) => a.label)).toEqual(['OK']);
    });
});

describe('resuming', () => {
    it('after a restart, picks up what was published while it was off, once', async () => {
        const fake = fakeNtfy();
        servers.push(fake.server);
        const memo = new Map([['paired', `${fake.server.url.origin}/${TOPIC}`]]);
        const first = hostFor(memo);
        const one = start({ server: fake.server.url.origin }, first.host);
        await until(() => fake.streaming() === 1);
        await fake.phone('one');
        await until(() => first.received.length === 1);
        await one.stop();
        await until(() => fake.streaming() === 0);

        await fake.phone('two');
        await fake.phone('three');

        const second = hostFor(memo);
        start({ server: fake.server.url.origin }, second.host);
        await until(() => second.received.length === 2);
        await settled(fake, second.received);
        expect(second.received.map((event) => event.text)).toEqual(['two', 'three']);
        expect(first.received.map((event) => event.text)).toEqual(['one']);
    });

    it('ignores history delivered after the pairing code but accepts a new message in the same second', async () => {
        const now = Math.floor(Date.now() / 1000) + 1;
        const fake = fakeNtfy({ time: now });
        servers.push(fake.server);
        const { host, statuses, received } = hostFor(new Map());
        start({ server: fake.server.url.origin }, host);
        await until(() => fake.streaming() === 1);

        const earlier = {
            id: 'earlier',
            time: now - 1,
            topic: TOPIC,
            event: 'message' as const,
            message: 'earlier',
        };
        const sameSecond = { ...earlier, id: 'before', time: now, message: 'just before pairing' };
        fake.messages.push(earlier, sameSecond);
        await fake.phone('pair right-code');
        await until(() => statuses.some((s) => s.endsWith('· paired')));
        fake.replay(earlier);
        fake.replay(sameSecond);
        await fake.phone('after pairing');
        await settled(fake, received);
        expect(received.map((m) => m.text)).toEqual(['after pairing']);
    });

    it('never turns a same-second replay into a new message or a second button press', async () => {
        const fake = fakeNtfy({ time: Math.floor(Date.now() / 1000) + 1 });
        servers.push(fake.server);
        const memo = new Map<string, string>();
        const first = hostFor(memo);
        const settings = { server: fake.server.url.origin };
        const one = start(settings, first.host);
        await until(() => fake.streaming() === 1);
        await fake.phone('before pairing');
        await fake.phone('pair right-code');
        await until(() => first.statuses.some((line) => line.endsWith('· paired')));
        await fake.phone('once');
        const ids = await one.deliver!({
            text: 'Save this change?',
            choices: [{ label: 'Yes', value: 'save' }],
        });
        await fake.press(
            fake.messages.find((m) => m.id === ids?.[0])!,
            'Yes',
        );
        const last = await fake.phone('caught up');
        await until(() => memo.get('since') === last);
        expect(first.received.map((m) => m.text ?? m.value)).toEqual(['once', 'save', 'caught up']);
        await one.stop();

        await fake.phone('while offline');
        const second = hostFor(memo);
        start(settings, second.host);
        await until(() => fake.streaming() === 1);
        await settled(fake, second.received);
        expect(second.received.map((m) => m.text ?? m.value)).toEqual(['while offline']);
    });

    it('connects again when the stream drops, and gets what came meanwhile', async () => {
        const fake = fakeNtfy();
        servers.push(fake.server);
        const memo = new Map([['paired', `${fake.server.url.origin}/${TOPIC}`]]);
        const { host, received } = hostFor(memo);
        start({ server: fake.server.url.origin }, host);
        await until(() => fake.streaming() === 1);
        await fake.phone('before');
        await until(() => received.length === 1);

        fake.drop();
        await fake.phone('while it was gone');
        await until(() => received.length === 2, 10_000);
        await settled(fake, received);
        expect(received.map((event) => event.text)).toEqual(['before', 'while it was gone']);
    }, 15_000);
});

describe('a protected topic', () => {
    it('sends the token on every request, and its buttons carry it', async () => {
        const fake = fakeNtfy({ token: 'tk_secret' });
        servers.push(fake.server);
        const memo = new Map<string, string>();
        const { host, received } = hostFor(memo);
        const channel = start({ server: fake.server.url.origin, token: 'tk_secret' }, host);
        await until(() => fake.streaming() === 1);
        await fake.phone('pair right-code');
        await until(() => fake.messages.some((m) => m.title === TITLE));
        const [id] = (await channel.deliver!({
            text: 'Go?',
            choices: [{ label: 'Go', value: 'go' }],
        }))!;
        await fake.press(
            fake.messages.find((m) => m.id === id)!,
            'Go',
        );
        await until(() => received.length === 1);
        expect(received[0]).toMatchObject({ _tag: 'Picked', value: 'go' });
    });

    it('says what is wrong when the token is missing', async () => {
        const fake = fakeNtfy({ token: 'tk_secret' });
        servers.push(fake.server);
        const { host, statuses } = hostFor(new Map());
        start({ server: fake.server.url.origin }, host);
        await until(() => statuses.some((line) => line.includes('give a token')));
    });
});

describe('files', () => {
    it('saves a file the user sends, and sends sedge’s as attachments', async () => {
        const fake = fakeNtfy({ attachments: true });
        servers.push(fake.server);
        const memo = new Map([['paired', `${fake.server.url.origin}/${TOPIC}`]]);
        const saved = new Map<string, Uint8Array>();
        const { host, received } = hostFor(memo, {
            save: async (name, data) => {
                saved.set(name, data);
                return `/saved/${name}`;
            },
        });
        const channel = start({ server: fake.server.url.origin }, host);
        await until(() => fake.streaming() === 1);

        const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
        await fake.phoneFile('receipt.png', PNG, 'what is this for?');
        await fake.phoneFile('screen.png', PNG);
        await until(() => received.length === 2);
        expect(received).toEqual([
            {
                _tag: 'Message',
                from: TOPIC,
                text: 'what is this for?',
                key: expect.any(String),
                files: [{ path: '/saved/receipt.png', name: 'receipt.png', type: 'image/png' }],
            },
            {
                _tag: 'Message',
                from: TOPIC,
                text: '',
                key: expect.any(String),
                files: [{ path: '/saved/screen.png', name: 'screen.png', type: 'image/png' }],
            },
        ]);
        expect(saved.get('receipt.png')).toEqual(PNG);

        const dir = await mkdtemp(join(tmpdir(), 'sedge-ntfy-'));
        await writeFile(join(dir, 'report.txt'), 'all good');
        const ids = await channel.deliver!({
            text: 'Here it is.',
            files: [{ path: join(dir, 'report.txt'), caption: 'The report' }],
        });
        expect(ids).toHaveLength(2);
        expect(fake.messages.find((m) => m.id === ids![1])).toMatchObject({
            title: TITLE,
            message: 'The report',
            attachment: { name: 'report.txt' },
        });
        // Its own file doesn't come back as the user's.
        await settled(fake, received);
        expect(received).toHaveLength(2);
    });

    it('says so when the server takes no files', async () => {
        const fake = fakeNtfy();
        servers.push(fake.server);
        const memo = new Map([['paired', `${fake.server.url.origin}/${TOPIC}`]]);
        const { host } = hostFor(memo);
        const channel = start({ server: fake.server.url.origin }, host);
        const dir = await mkdtemp(join(tmpdir(), 'sedge-ntfy-'));
        await writeFile(join(dir, 'report.txt'), 'all good');
        await channel.deliver!({ text: 'Here.', files: [{ path: join(dir, 'report.txt') }] });
        expect(fake.messages.at(-1)).toMatchObject({
            title: TITLE,
            message:
                "I couldn't attach report.txt (report.txt: invalid request: attachments not allowed).",
        });
    });
});

describe('splitting text', () => {
    it('counts bytes, cuts at a line break, and never inside a character', () => {
        expect(splitText('short')).toEqual(['short']);
        expect(splitText('')).toEqual(['']);
        const parts = splitText(`${'é'.repeat(10)}\n${'😀'.repeat(10)}`, 24);
        expect(parts.join('').replace(/\n/g, '')).toBe(`${'é'.repeat(10)}${'😀'.repeat(10)}`);
        for (const part of parts) expect(new TextEncoder().encode(part).length).toBeLessThan(25);
        expect(parts[0]).toBe('é'.repeat(10));
    });
});
