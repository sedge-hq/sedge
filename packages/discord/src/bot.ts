/**
 * The few calls of Discord's REST API (v10) sedge needs, over plain fetch, and the events it reads
 * from the Gateway. Events are untrusted input: only the fields read here are kept, and each is
 * checked before it's used.
 */

export const DEFAULT_API = 'https://discord.com/api/v10';

/** Discord's limit for one message's text. */
export const MESSAGE_LIMIT = 2000;

export interface User {
    readonly id: string;
    readonly username?: string;
    readonly bot?: boolean;
}
/** A file a message carries, with the address Discord serves it from. */
export interface Attachment {
    readonly id: string;
    readonly filename: string;
    readonly url: string;
    readonly type?: string;
    readonly size?: number;
}
export interface Message {
    readonly id: string;
    readonly channel_id: string;
    /** Set when it was written in a server; a DM has none. */
    readonly guild_id?: string;
    readonly author: User;
    readonly content: string;
    readonly attachments: ReadonlyArray<Attachment>;
    /** It carries a sticker, which sedge can't read. */
    readonly sticker?: boolean;
    /** The id of the message this one replies to, and that message, when Discord still has it. */
    readonly reference?: string;
    readonly replyTo?: Omit<Message, 'replyTo' | 'reference'>;
}
/** A click on one of the buttons sedge sent. */
export interface ButtonClick {
    readonly id: string;
    readonly token: string;
    readonly channel_id: string;
    readonly guild_id?: string;
    /** Who clicked: in a DM, `user`; in a server, the member's user. */
    readonly user: User;
    readonly custom_id: string;
    readonly message?: {
        readonly id: string;
        readonly content: string;
        /** The clicked button's label. */
        readonly label?: string;
    };
}

/** A REST API error: `status` 429 asks to wait; `code` is Discord's own (50007: can't DM them). */
export class DiscordError extends Error {
    constructor(
        readonly route: string,
        message: string,
        readonly status?: number,
        readonly code?: number,
    ) {
        super(`${route}: ${message}`);
    }
}

// ── Checking what Discord sends ────────────────────────────────────────────────────────────────

type Json = Record<string, unknown>;
const record = (value: unknown): Json | undefined =>
    typeof value === 'object' && value !== null ? (value as Json) : undefined;
const num = (value: unknown) => (typeof value === 'number' ? value : undefined);
const str = (value: unknown) => (typeof value === 'string' ? value : undefined);
const list = (value: unknown): ReadonlyArray<unknown> => (Array.isArray(value) ? value : []);

export const user = (value: unknown): User | undefined => {
    const v = record(value);
    const id = str(v?.id);
    if (id === undefined) return undefined;
    const username = str(v?.username);
    return {
        id,
        ...(username !== undefined ? { username } : {}),
        ...(v?.bot === true ? { bot: true } : {}),
    };
};
const attachment = (value: unknown): Attachment | undefined => {
    const v = record(value);
    const id = str(v?.id);
    const url = str(v?.url);
    if (id === undefined || url === undefined) return undefined;
    const type = str(v?.content_type);
    const size = num(v?.size);
    return {
        id,
        filename: str(v?.filename) ?? `file-${id}`,
        url,
        ...(type ? { type } : {}),
        ...(size !== undefined ? { size } : {}),
    };
};

/** A MESSAGE_CREATE's message, or undefined when it isn't one. */
export const message = (value: unknown, nested = false): Message | undefined => {
    const v = record(value);
    const id = str(v?.id);
    const channel = str(v?.channel_id);
    const author = user(v?.author);
    if (id === undefined || channel === undefined || !author) return undefined;
    const guild = str(v?.guild_id);
    const files = list(v?.attachments).flatMap((a) => {
        const found = attachment(a);
        return found ? [found] : [];
    });
    const reference = nested ? undefined : str(record(v?.message_reference)?.message_id);
    const replyTo = nested || !reference ? undefined : message(v?.referenced_message, true);
    return {
        id,
        channel_id: channel,
        ...(guild !== undefined ? { guild_id: guild } : {}),
        author,
        content: str(v?.content) ?? '',
        attachments: files,
        ...(list(v?.sticker_items).length > 0 ? { sticker: true } : {}),
        ...(reference ? { reference } : {}),
        ...(replyTo ? { replyTo } : {}),
    };
};

/** An INTERACTION_CREATE that is a button click (a message component), or undefined. */
export const buttonClick = (value: unknown): ButtonClick | undefined => {
    const v = record(value);
    const id = str(v?.id);
    const token = str(v?.token);
    const channel = str(v?.channel_id) ?? str(record(v?.channel)?.id);
    const clicker = user(v?.user) ?? user(record(v?.member)?.user);
    const customId = str(record(v?.data)?.custom_id);
    // 3: a message component.
    if (
        num(v?.type) !== 3 ||
        id === undefined ||
        token === undefined ||
        channel === undefined ||
        !clicker ||
        customId === undefined
    )
        return undefined;
    const guild = str(v?.guild_id);
    const m = record(v?.message);
    const mid = str(m?.id);
    const label = list(m?.components)
        .flatMap((row) => list(record(row)?.components))
        .map(record)
        .find((button) => str(button?.custom_id) === customId)?.label;
    return {
        id,
        token,
        channel_id: channel,
        ...(guild !== undefined ? { guild_id: guild } : {}),
        user: clicker,
        custom_id: customId,
        ...(mid !== undefined
            ? {
                  message: {
                      id: mid,
                      content: str(m?.content) ?? '',
                      ...(typeof label === 'string' ? { label } : {}),
                  },
              }
            : {}),
    };
};

// ── Text ───────────────────────────────────────────────────────────────────────────────────────

/** The code fence a chunk leaves open, if any (its opening line, as "```ts"). */
const openFence = (text: string): string | undefined => {
    let open: string | undefined;
    for (const line of text.split('\n')) {
        const fence = /^\s*(```\S*)/.exec(line);
        if (fence) open = open === undefined ? fence[1] : undefined;
    }
    return open;
};

/**
 * Discord refuses messages over 2000 characters: split on line breaks where possible, then on
 * spaces. A code block cut in two is closed at the end of one chunk and opened again in the next.
 */
export const splitMessage = (text: string, limit = MESSAGE_LIMIT): Array<string> => {
    const chunks: Array<string> = [];
    let rest = text;
    let reopen = '';
    while (reopen.length + rest.length > limit) {
        // Room for this chunk's text, leaving space to close a code block it cuts.
        const room = limit - reopen.length - 4;
        let at = rest.lastIndexOf('\n', room);
        if (at <= room / 2) at = rest.lastIndexOf(' ', room);
        if (at <= room / 2) at = room;
        const chunk = reopen + rest.slice(0, at);
        rest = rest.slice(at).replace(/^[\n ]/, '');
        const fence = openFence(chunk);
        if (fence) {
            chunks.push(`${chunk}\n\`\`\``);
            reopen = `${fence.length <= 24 ? fence : '```'}\n`;
        } else {
            chunks.push(chunk);
            reopen = '';
        }
    }
    if (rest.length > 0 || chunks.length === 0) chunks.push(reopen + rest);
    return chunks;
};

// ── Calls ──────────────────────────────────────────────────────────────────────────────────────

/** A row of buttons, as Discord takes them: up to five each, up to five rows. */
export interface Button {
    readonly label: string;
    readonly custom_id: string;
}

const pause = (ms: number, signal?: AbortSignal) =>
    new Promise<void>((resolve) => {
        if (signal?.aborted) return resolve();
        const timer = setTimeout(resolve, ms);
        signal?.addEventListener('abort', () => {
            clearTimeout(timer);
            resolve();
        });
    });

/** How long to wait at most when Discord asks for it; longer, the call fails instead. */
const LONGEST_WAIT = 60_000;
const ATTEMPTS = 5;

export const makeBot = (token: string, api = DEFAULT_API, signal?: AbortSignal) => {
    const base = api.replace(/\/$/, '');
    /** Per route, and `*` for all of them: when Discord said calls may go again. */
    const blocked = new Map<string, number>();

    const request = async (
        method: string,
        path: string,
        body?: Record<string, unknown> | FormData,
        timeoutMs = 30_000,
    ): Promise<unknown> => {
        const route = `${method} ${path.split('?')[0]!.replace(/\/interactions\/.*/, '/interactions')}`;
        for (let attempt = 1; ; attempt++) {
            const wait = Math.max(blocked.get(route) ?? 0, blocked.get('*') ?? 0) - Date.now();
            if (wait > 0) await pause(wait, signal);
            if (signal?.aborted) throw new DiscordError(route, 'stopped');
            const response = await fetch(`${base}${path}`, {
                method,
                headers: {
                    authorization: `Bot ${token}`,
                    'user-agent': 'DiscordBot (https://sedge.sh, 1)',
                    ...(body && !(body instanceof FormData)
                        ? { 'content-type': 'application/json' }
                        : {}),
                },
                ...(body ? { body: body instanceof FormData ? body : JSON.stringify(body) } : {}),
                signal: AbortSignal.any([
                    AbortSignal.timeout(timeoutMs),
                    ...(signal ? [signal] : []),
                ]),
            });
            // Out of calls on this route until it resets: wait before the next one.
            const resetAfter = Number(response.headers.get('x-ratelimit-reset-after'));
            if (response.headers.get('x-ratelimit-remaining') === '0' && resetAfter > 0) {
                blocked.set(route, Date.now() + resetAfter * 1000);
            }
            const payload = (await response.json().catch(() => undefined)) as Json | undefined;
            if (response.status === 429) {
                const after =
                    (num(payload?.retry_after) ?? Number(response.headers.get('retry-after'))) || 1;
                if (attempt >= ATTEMPTS || after * 1000 > LONGEST_WAIT) {
                    throw new DiscordError(route, `rate limited for ${after}s`, 429);
                }
                blocked.set(payload?.global === true ? '*' : route, Date.now() + after * 1000);
                continue;
            }
            if (!response.ok) {
                throw new DiscordError(
                    route,
                    str(payload?.message) ?? `HTTP ${response.status}`,
                    response.status,
                    num(payload?.code),
                );
            }
            return payload;
        }
    };

    /** A message's buttons, five to a row. */
    const components = (buttons?: ReadonlyArray<Button>) => {
        if (!buttons?.length) return undefined;
        const rows = [];
        for (let i = 0; i < Math.min(buttons.length, 25); i += 5) {
            rows.push({
                type: 1,
                components: buttons.slice(i, i + 5).map((button) => ({
                    type: 2,
                    style: 2,
                    label: button.label.slice(0, 80) || button.custom_id.slice(0, 80),
                    custom_id: button.custom_id,
                })),
            });
        }
        return rows;
    };

    /** Nobody is pinged by what sedge writes, and links don't unfold into previews. */
    const QUIET = { allowed_mentions: { parse: [] }, flags: 1 << 2 };

    return {
        /** The bot itself; fails when the token is refused. */
        me: async () => {
            const me = user(await request('GET', '/users/@me'));
            if (!me) throw new DiscordError('GET /users/@me', 'unexpected answer');
            return me;
        },
        /** A signal only reads guild channels. DMs belong to the paired channel. */
        textChannel: async (id: string, guild?: string) => {
            const value = record(await request('GET', '/channels/' + id));
            if (
                !value?.guild_id ||
                (guild && value.guild_id !== guild) ||
                value.id !== id ||
                ![0, 5, 10, 11, 12].includes(Number(value.type))
            )
                throw new Error('Pick a text channel, announcement channel or thread in a server.');
            return str(value.name) ?? id;
        },
        history: async (id: string, bot: string, after?: string) => {
            const page = await request(
                'GET',
                '/channels/' + id + '/messages?' + (after ? 'limit=100&after=' + after : 'limit=1'),
            );
            if (!Array.isArray(page)) throw new DiscordError('GET messages', 'unexpected answer');
            return page
                .flatMap((v) => {
                    const item = message(v);
                    if (!item || item.channel_id !== id || !/^\d+$/.test(item.id)) return [];
                    const mentioned = list(record(v)?.mentions).some(
                        (entry) => record(entry)?.id === bot,
                    );
                    return [{ ...item, mentioned }];
                })
                .sort((a, b) =>
                    BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0,
                );
        },
        /** Where the Gateway is. */
        gateway: async () => {
            const url = str(record(await request('GET', '/gateway/bot'))?.url);
            if (!url) throw new DiscordError('GET /gateway/bot', 'no gateway address');
            return url;
        },
        /** The DM channel with a user (opened if it wasn't). */
        openDm: async (userId: string) => {
            const id = str(
                record(await request('POST', '/users/@me/channels', { recipient_id: userId }))?.id,
            );
            if (!id) throw new DiscordError('POST /users/@me/channels', 'no channel');
            return id;
        },
        send: async (
            channel: string,
            content: string,
            buttons?: ReadonlyArray<Button>,
        ): Promise<string | undefined> => {
            const rows = components(buttons);
            const sent = await request('POST', `/channels/${channel}/messages`, {
                content,
                ...QUIET,
                ...(rows ? { components: rows } : {}),
            });
            return str(record(sent)?.id);
        },
        /** Uploads a local file as an attachment, with the caption as its message. */
        sendFile: async (
            channel: string,
            path: string,
            caption?: string,
        ): Promise<string | undefined> => {
            const filename = path.split(/[/\\]/).pop() || 'file';
            const form = new FormData();
            form.append(
                'payload_json',
                JSON.stringify({
                    ...(caption ? { content: caption.slice(0, MESSAGE_LIMIT) } : {}),
                    ...QUIET,
                    attachments: [{ id: 0, filename }],
                }),
            );
            form.append('files[0]', Bun.file(path), filename);
            const sent = await request('POST', `/channels/${channel}/messages`, form, 120_000);
            return str(record(sent)?.id);
        },
        typing: async (channel: string) => {
            await request('POST', `/channels/${channel}/typing`);
        },
        /**
         * Answers a button click by changing the message it was on: Discord shows the click
         * failed unless it's answered within three seconds.
         */
        answerClick: async (
            click: Pick<ButtonClick, 'id' | 'token'>,
            content: string,
        ): Promise<void> => {
            await request('POST', `/interactions/${click.id}/${click.token}/callback`, {
                type: 7,
                data: { content: content.slice(0, MESSAGE_LIMIT), components: [] },
            });
        },
        /** Acknowledges a click without changing anything. */
        ackClick: async (click: Pick<ButtonClick, 'id' | 'token'>): Promise<void> => {
            await request('POST', `/interactions/${click.id}/${click.token}/callback`, {
                type: 6,
            });
        },
        /** Downloads a file someone sent, from Discord's CDN (no token goes with it). */
        download: async (url: string): Promise<Uint8Array> => {
            const response = await fetch(url, {
                signal: AbortSignal.any([
                    AbortSignal.timeout(120_000),
                    ...(signal ? [signal] : []),
                ]),
            });
            if (!response.ok) throw new DiscordError('download', `HTTP ${response.status}`);
            return new Uint8Array(await response.arrayBuffer());
        },
    };
};

export type Bot = ReturnType<typeof makeBot>;
