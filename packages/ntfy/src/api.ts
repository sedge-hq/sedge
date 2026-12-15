/**
 * The few ntfy calls sedge needs, over plain fetch: publish (JSON to the server's root), upload a
 * file (PUT to the topic), download one, and subscribe to the topic's JSON stream. What arrives is
 * untrusted input: only the fields read here are kept, and each is checked before it's used.
 */

export const DEFAULT_SERVER = 'https://ntfy.sh';

/** ntfy's own limit for one message: longer ones it turns into a file. */
export const MESSAGE_BYTES = 4096;

/** A file a message carries: uploaded to the server, or a link to one elsewhere. */
export interface Attachment {
    readonly name: string;
    readonly url: string;
    readonly type?: string;
}

/** One line of the stream: `open`, `keepalive`, `message`, and a few others sedge skips. */
export interface Event {
    readonly id: string;
    readonly event: string;
    readonly time?: number;
    readonly message?: string;
    readonly title?: string;
    readonly tags: ReadonlyArray<string>;
    readonly attachment?: Attachment;
}

/** An action button: an HTTP request the phone (or the web app) makes when it's pressed. */
export interface HttpAction {
    readonly action: 'http';
    readonly label: string;
    readonly url: string;
    readonly method: 'POST';
    readonly headers: Readonly<Record<string, string>>;
    readonly body: string;
    readonly clear: boolean;
}

export interface Publish {
    readonly message: string;
    readonly title?: string;
    readonly tags?: ReadonlyArray<string>;
    readonly priority?: 1 | 2 | 3 | 4 | 5;
    readonly markdown?: boolean;
    readonly actions?: ReadonlyArray<HttpAction>;
}

/** ntfy refused: `status` 401 or 403 for a protected topic, 413 for a file too big, 429 to slow down. */
export class NtfyError extends Error {
    constructor(
        readonly status: number,
        message: string,
    ) {
        super(message);
    }
}

type Json = Record<string, unknown>;
const record = (value: unknown): Json | undefined =>
    typeof value === 'object' && value !== null ? (value as Json) : undefined;
const str = (value: unknown) => (typeof value === 'string' ? value : undefined);

/** A line of the stream, or undefined when it isn't one sedge can read. */
export const parseEvent = (line: string): Event | undefined => {
    let value: unknown;
    try {
        value = JSON.parse(line);
    } catch {
        return undefined;
    }
    const v = record(value);
    const id = str(v?.id);
    const event = str(v?.event);
    if (!id || !event) return undefined;
    const message = str(v?.message);
    const title = str(v?.title);
    const tags = Array.isArray(v?.tags) ? v.tags.filter((t) => typeof t === 'string') : [];
    const a = record(v?.attachment);
    const name = str(a?.name);
    const url = str(a?.url);
    const type = str(a?.type);
    return {
        id,
        event,
        ...(typeof v?.time === 'number' && Number.isSafeInteger(v.time) ? { time: v.time } : {}),
        tags,
        ...(message !== undefined ? { message } : {}),
        ...(title !== undefined ? { title } : {}),
        ...(name && url ? { attachment: { name, url, ...(type ? { type } : {}) } } : {}),
    };
};

/**
 * Splits text into parts ntfy keeps as messages (it counts bytes, not characters), at a line
 * break or a space where there's one in the second half of a part, never inside a character.
 */
export const splitText = (text: string, limit = MESSAGE_BYTES - 200): Array<string> => {
    const size = (char: string) => {
        const code = char.codePointAt(0) ?? 0;
        return code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
    };
    const parts: Array<string> = [];
    let rest = text;
    for (;;) {
        let bytes = 0;
        let fits = 0;
        for (const char of rest) {
            if (bytes + size(char) > limit) break;
            bytes += size(char);
            fits += char.length;
        }
        if (fits >= rest.length) break;
        const head = rest.slice(0, fits);
        const line = head.lastIndexOf('\n');
        const space = head.lastIndexOf(' ');
        const at = line > fits / 2 ? line : space > fits / 2 ? space : fits;
        parts.push(rest.slice(0, at).trimEnd());
        rest = rest.slice(at).replace(/^[\n ]/, '');
    }
    if (rest.length > 0 || parts.length === 0) parts.push(rest);
    return parts;
};

/** The id ntfy gave a message it took. */
const idOf = (answer: unknown) => str(record(answer)?.id) ?? '';

export const makeNtfy = (
    server: string,
    topic: string,
    token: string | undefined,
    signal: AbortSignal,
) => {
    const base = server.replace(/\/+$/, '');
    const origin = new URL(base).origin;
    const auth: Record<string, string> = token ? { authorization: `Bearer ${token}` } : {};

    const refused = async (response: Response, what: string): Promise<never> => {
        const body = (await response.json().catch(() => ({}))) as { error?: unknown };
        const why = typeof body.error === 'string' ? body.error : `HTTP ${response.status}`;
        throw new NtfyError(
            response.status,
            response.status === 401 || response.status === 403
                ? `${what}: ntfy refused (${why}); the topic is protected, so give a token that can read and write it`
                : `${what}: ${why}`,
        );
    };

    /** Publishes a message on the topic; its id. */
    const publish = async (message: Publish): Promise<string> => {
        const response = await fetch(`${base}/`, {
            method: 'POST',
            headers: { ...auth, 'content-type': 'application/json' },
            body: JSON.stringify({ topic, ...message }),
            signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
        });
        if (!response.ok) return refused(response, 'publish');
        return idOf(await response.json());
    };

    /** Sends a local file as an attachment; the message's id. Names go in the query: any text fits. */
    const upload = async (path: string, title: string, caption?: string): Promise<string> => {
        const name = path.split(/[\\/]/).pop() || 'file';
        const query = new URLSearchParams({
            filename: name,
            title,
            ...(caption ? { message: caption } : {}),
        });
        const response = await fetch(`${base}/${topic}?${query.toString()}`, {
            method: 'PUT',
            headers: auth,
            body: Bun.file(path),
            signal: AbortSignal.any([signal, AbortSignal.timeout(300_000)]),
        });
        if (!response.ok) return refused(response, name);
        return idOf(await response.json());
    };

    /** A file a message carries. The token goes only to this server, never to a link elsewhere. */
    const download = async (url: string): Promise<Uint8Array> => {
        const response = await fetch(url, {
            headers: new URL(url).origin === origin ? auth : {},
            signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
        });
        if (!response.ok) return refused(response, 'download');
        return new Uint8Array(await response.arrayBuffer());
    };

    /**
     * Read cached messages and, unless polling, keep listening for new messages. Ends with an
     * error when the stream drops or goes quiet for longer than ntfy's keepalives allow; returns
     * when `signal` aborts.
     */
    async function* subscribe(since: string, poll = false): AsyncGenerator<Event> {
        const quietMs = poll ? 10_000 : 120_000;
        const quiet = new AbortController();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const awake = () => {
            clearTimeout(timer);
            timer = setTimeout(() => quiet.abort(), quietMs);
        };
        awake();
        const stream = AbortSignal.any([signal, quiet.signal]);
        let cancel: (() => Promise<void>) | undefined;
        try {
            const response = await fetch(
                `${base}/${topic}/json?since=${encodeURIComponent(since)}${poll ? '&poll=1' : ''}`,
                { headers: auth, signal: stream },
            );
            if (!response.ok) await refused(response, 'subscribe');
            if (!response.body) throw new Error('ntfy sent no stream');
            const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
            cancel = () => reader.cancel();
            let buffered = '';
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                awake();
                buffered += value;
                const lines = buffered.split('\n');
                buffered = lines.pop() ?? '';
                for (const line of lines) {
                    const event = line.trim() ? parseEvent(line) : undefined;
                    if (event) yield event;
                }
            }
        } catch (error) {
            if (signal.aborted) return;
            if (quiet.signal.aborted) throw new Error('ntfy went quiet; connecting again');
            throw error;
        } finally {
            clearTimeout(timer);
            void cancel?.().catch(() => undefined);
        }
        if (!signal.aborted && !poll) throw new Error('ntfy closed the stream; connecting again');
    }

    return { base, publish, upload, download, subscribe };
};
