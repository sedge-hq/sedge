import { type Account, defineSignal, field, type Happening, type Kit, secret } from '@sedge-hq/kit';
import {
    accountSetting,
    clip,
    headersFor,
    parsed,
    queue,
    refusedIf,
    tokenOf,
    withToken,
} from './request';

/** One message from the stream: an SSE event, or a WebSocket message. */
export interface Received {
    readonly data: string;
    /** The SSE event's name, when it isn't the default `message`. */
    readonly event?: string;
    /** The SSE event's id, sent back as `Last-Event-ID` when reconnecting. */
    readonly id?: string;
}

/** Messages a stream sends to keep the connection or say hello, not news. */
export const QUIET = ['keepalive', 'ping', 'pong', 'heartbeat', 'open', 'auth_required', 'auth_ok'];

const FIRST_DELAY = 1_000;
const LAST_DELAY = 5 * 60_000;
/** A connection that stayed up this long counts as working: the next failure starts over. */
const STEADY = 60_000;

/**
 * Server-sent events, as the spec reads them: `data` lines joined, `event` and `id` kept, comments
 * and unknown fields ignored, an event handed over at each blank line. `retry` is the delay the
 * server asks for before reconnecting.
 */
export const sseReader = () => {
    let buffer = '';
    let carriage = false;
    let data: Array<string> = [];
    let event = '';
    // The id this event gave; the last one given (`lastId`) is what a reconnect sends.
    let id: string | undefined;
    const state = {
        retry: undefined as number | undefined,
        lastId: undefined as string | undefined,
    };
    const line = (text: string, out: Array<Received>) => {
        if (text === '') {
            if (data.length > 0) {
                out.push({
                    data: data.join('\n'),
                    ...(event && event !== 'message' ? { event } : {}),
                    ...(id !== undefined ? { id } : {}),
                });
            }
            data = [];
            event = '';
            id = undefined;
            return;
        }
        if (text.startsWith(':')) return;
        const colon = text.indexOf(':');
        const name = colon < 0 ? text : text.slice(0, colon);
        const value = colon < 0 ? '' : text.slice(colon + 1).replace(/^ /, '');
        if (name === 'data') data.push(value);
        else if (name === 'event') event = value;
        else if (name === 'id' && !value.includes('\0')) {
            id = value;
            state.lastId = value;
        } else if (name === 'retry' && /^\d+$/.test(value)) state.retry = Number(value);
    };
    return {
        state,
        push: (chunk: string): Array<Received> => {
            // A chunk that ended in \r may have split a \r\n: its \n isn't another line.
            const text = carriage && chunk.startsWith('\n') ? chunk.slice(1) : chunk;
            carriage = text.endsWith('\r');
            buffer += text;
            const out: Array<Received> = [];
            const lines = buffer.split(/\r\n|\r|\n/);
            buffer = lines.pop() ?? '';
            for (const each of lines) line(each, out);
            return out;
        },
    };
};

async function* sse(
    url: string,
    headers: Record<string, string>,
    lastId: { value: string | undefined; retry: number | undefined },
    signal: AbortSignal,
    failed: (status: number) => void = () => undefined,
): AsyncGenerator<Received> {
    const response = await fetch(url, {
        headers: {
            accept: 'text/event-stream',
            'cache-control': 'no-cache',
            ...headers,
            ...(lastId.value !== undefined ? { 'last-event-id': lastId.value } : {}),
        },
        signal,
    });
    if (!response.ok) {
        await response.body?.cancel();
        failed(response.status);
        throw new Error(`${response.status} ${response.statusText}`.trim());
    }
    const type = response.headers.get('content-type') ?? '';
    if (!type.includes('text/event-stream')) {
        await response.body?.cancel();
        throw new Error(`it answered with ${type || 'no content type'}, not an event stream`);
    }
    if (!response.body) throw new Error('it answered with nothing');
    const reader = sseReader();
    const decoder = new TextDecoder();
    for await (const chunk of response.body) {
        const events = reader.push(decoder.decode(chunk, { stream: true }));
        if (reader.state.retry !== undefined)
            lastId.retry = Math.max(100, Math.min(reader.state.retry, LAST_DELAY));
        yield* events;
    }
}

const websocket = (
    url: string,
    headers: Record<string, string>,
    send: ReadonlyArray<string>,
    signal: AbortSignal,
): AsyncIterable<Received> => {
    const received = queue<Received>(signal);
    // Bun's WebSocket takes headers, which browsers' doesn't.
    const socket = new WebSocket(url, { headers });
    socket.binaryType = 'arraybuffer';
    const close = () => socket.close();
    signal.addEventListener('abort', close);
    socket.addEventListener('open', () => {
        for (const message of send) socket.send(message);
    });
    socket.addEventListener('message', (event: MessageEvent<string | ArrayBuffer>) => {
        received.push({
            data:
                typeof event.data === 'string' ? event.data : new TextDecoder().decode(event.data),
        });
    });
    socket.addEventListener('error', () => received.fail(new Error('the connection failed')));
    socket.addEventListener('close', (event: CloseEvent) => {
        signal.removeEventListener('abort', close);
        received.fail(
            new Error(
                `it closed the connection (${event.code}${event.reason ? `: ${event.reason}` : ''})`,
            ),
        );
    });
    return received;
};

/** What a message says, for the text: a title and message where it has them, else the data. */
const summary = (data: unknown, raw: string) => {
    if (data !== null && typeof data === 'object' && !Array.isArray(data)) {
        const record = data as Record<string, unknown>;
        const said = [record.message, record.text, record.body].find((v) => typeof v === 'string');
        if (typeof said === 'string') {
            return typeof record.title === 'string' && record.title
                ? `${record.title}: ${said}`
                : said;
        }
    }
    return raw.trim();
};

/** A message as a happening, or nothing for a keepalive and the like. */
export const happeningOf = (
    url: string,
    message: Received,
    quiet: ReadonlyArray<string>,
): Happening | undefined => {
    const data = parsed(message.data);
    const record =
        data !== null && typeof data === 'object' ? (data as Record<string, unknown>) : {};
    const kinds = [message.event, record.event, record.type].filter(
        (v): v is string => typeof v === 'string',
    );
    if (kinds.some((kind) => quiet.includes(kind.toLowerCase()))) return undefined;
    if (message.data.trim() === '') return undefined;
    return {
        text: `${new URL(url).host}: ${clip(summary(data, message.data), 2_000)}`,
        details: {
            url,
            ...(message.event ? { event: message.event } : {}),
            ...(message.id !== undefined ? { id: message.id } : {}),
            data,
        },
        ...(message.id !== undefined && message.id !== '' ? { key: `id:${message.id}` } : {}),
    };
};

interface Settings {
    readonly url: string;
    readonly headers?: ReadonlyArray<string> | undefined;
    readonly token?: string | undefined;
    readonly account?: Account | undefined;
    readonly send?: ReadonlyArray<string> | undefined;
    readonly skip?: ReadonlyArray<string> | undefined;
    readonly outages?: boolean | undefined;
}

/** Connects, hands over each message, and connects again with backoff, for as long as it runs. */
export async function* follow(s: Settings, kit: Kit): AsyncGenerator<Happening> {
    const where = new URL(s.url).host;
    const ws = /^wss?:/i.test(s.url);
    const quiet = (s.skip ?? QUIET).map((kind) => kind.toLowerCase());
    const last = {
        value: await kit.memo.get('lastEventId'),
        retry: undefined as number | undefined,
    };
    let saved = last.value;
    let delay = FIRST_DELAY;
    let failures = 0;
    let down = !!s.outages && (await kit.memo.get('down')) === 'yes';
    while (!kit.signal.aborted) {
        const connection = new AbortController();
        const signal = AbortSignal.any([kit.signal, connection.signal]);
        const started = Date.now();
        let reason = 'it closed the connection';
        let first = true;
        try {
            kit.status(`connecting to ${where}`);
            // Each connection with a current token: an account's may have been refreshed.
            const token = await tokenOf(s);
            const url = withToken(s.url, token);
            const send = (s.send ?? []).map((message) => withToken(message, token));
            const headers = headersFor(s.headers, token, [s.url, ...(s.send ?? [])]);
            const messages = ws
                ? websocket(url, headers, send, signal)
                : sse(url, headers, last, signal, (status) => refusedIf(status, s));
            for await (const message of messages) {
                if (first) {
                    kit.status(`connected to ${where}`);
                    first = false;
                    failures = 0;
                    if (down) {
                        yield {
                            text: where + ' is sending updates again.',
                            details: { event: 'up', host: where },
                        };
                        down = false;
                        await kit.memo.set('down', 'no');
                    }
                }
                delay = FIRST_DELAY;
                const happening = happeningOf(s.url, message, quiet);
                if (happening) yield happening;
                // One chunk can contain several events. Advance only after this event was delivered.
                if (message.id !== undefined && message.id !== saved) {
                    saved = message.id;
                    last.value = saved;
                    await kit.memo.set('lastEventId', saved);
                }
            }
        } catch (error) {
            reason = error instanceof Error ? error.message : String(error);
        } finally {
            connection.abort();
        }
        if (kit.signal.aborted) return;
        if (Date.now() - started > STEADY) delay = FIRST_DELAY;
        if (s.outages && first && !down && ++failures >= 3) {
            yield {
                text: 'No updates from ' + where + ' after three failed connections.',
                details: { event: 'down', host: where, failures },
            };
            down = true;
            await kit.memo.set('down', 'yes');
        }
        const wait = last.retry ?? delay * (0.8 + Math.random() * 0.4);
        kit.status(`${where}: ${reason}; connecting again in ${Math.round(wait / 1000)}s`);
        await kit.sleep(wait);
        delay = Math.min(delay * 2, LAST_DELAY);
    }
}

/** A stream that pushes: server-sent events or a WebSocket (ntfy, Gotify, Home Assistant). */
export default defineSignal({
    name: 'stream',
    summary:
        'messages pushed over server-sent events or a WebSocket: ntfy, Gotify, Home Assistant, any live feed',
    settings: {
        url: field.text(
            'The stream: an https:// address that sends text/event-stream, or a ws:// or wss:// WebSocket. {token} stands for the token.',
        ),
        headers: field.optional(
            field.list('Headers to send, each as "Name: value". {token} stands for the token.'),
        ),
        token: field.optional(
            secret(
                'A token for it: sent as "Authorization: Bearer <token>", or wherever {token} appears.',
            ),
        ),
        account: accountSetting(true),
        send: field.optional(
            field.list(
                'WebSocket messages to send once connected, in order: Home Assistant wants {"type": "auth", "access_token": "{token}"}, then {"id": 1, "type": "subscribe_events"}.',
            ),
        ),
        outages: field.optional(
            field.flag(
                'Tell me after three failed connections and again when the stream sends data.',
            ),
        ),
        skip: field.optional(
            field.list(
                `Messages to drop, by their SSE event or their JSON "event" or "type". Default: ${QUIET.join(', ')}. An empty list keeps them all.`,
            ),
        ),
    },
    watch: follow,
});
