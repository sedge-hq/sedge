/**
 * The few Bot API calls sedge needs, over plain fetch. Updates are untrusted input: only the
 * fields read here are kept, and each is checked before it's used.
 */

export interface Chat {
    readonly id: number;
    readonly type: string;
}
export interface User {
    readonly id: number;
    readonly username?: string;
}
/** A file a message carries: a photo (its largest size), a document, a voice note, audio, video. */
export interface Attachment {
    readonly file_id: string;
    readonly name: string;
    readonly type?: string;
    readonly size?: number;
}
export interface Message {
    readonly message_id: number;
    readonly date?: number;
    readonly edited?: number;
    readonly thread?: number;
    readonly chat: Chat;
    readonly from?: User;
    readonly text?: string;
    readonly caption?: string;
    readonly attachments?: ReadonlyArray<Attachment>;
    /** The message this one replies to, and the part of it they selected, if only some. */
    readonly replyTo?: Omit<Message, 'replyTo' | 'quote'>;
    readonly quote?: string;
}
export interface CallbackQuery {
    readonly id: string;
    readonly from: User;
    readonly data?: string;
    readonly message?: { readonly message_id: number; readonly chat: Chat; readonly text?: string };
}
export interface Update {
    readonly update_id: number;
    readonly message?: Message;
    readonly callback_query?: CallbackQuery;
    /** A channel post or an edited group message. Never becomes a private command. */
    readonly post?: Message;
}

export interface InlineButton {
    readonly text: string;
    readonly callback_data: string;
}

/** A Bot API error. `status` 400 means Telegram refused the content; 429 asks to wait. */
export class TelegramError extends Error {
    constructor(
        readonly method: string,
        message: string,
        readonly status?: number,
        readonly retryAfter?: number,
    ) {
        super(`${method}: ${message}`);
    }
}

// ── Checking what Telegram sends ───────────────────────────────────────────────────────────────

type Json = Record<string, unknown>;
const record = (value: unknown): Json | undefined =>
    typeof value === 'object' && value !== null ? (value as Json) : undefined;
const num = (value: unknown) => (typeof value === 'number' ? value : undefined);
const str = (value: unknown) => (typeof value === 'string' ? value : undefined);

const chat = (value: unknown): Chat | undefined => {
    const v = record(value);
    const id = num(v?.id);
    const type = str(v?.type);
    return id !== undefined && type !== undefined ? { id, type } : undefined;
};
const user = (value: unknown): User | undefined => {
    const v = record(value);
    const id = num(v?.id);
    if (id === undefined) return undefined;
    const username = str(v?.username);
    return username === undefined ? { id } : { id, username };
};
/** One of Telegram's file objects, named for saving: its own name, else one made from its kind. */
const attachment = (
    value: unknown,
    fallback: string,
    defaultType?: string,
): Attachment | undefined => {
    const v = record(value);
    const fileId = str(v?.file_id);
    if (fileId === undefined) return undefined;
    const type = str(v?.mime_type) ?? defaultType;
    const size = num(v?.file_size);
    return {
        file_id: fileId,
        name: str(v?.file_name) ?? fallback,
        ...(type ? { type } : {}),
        ...(size !== undefined ? { size } : {}),
    };
};
const attachments = (v: Json | undefined, id: number): Array<Attachment> => {
    // A photo comes in several sizes, smallest first: the largest is the one worth reading.
    const sizes = Array.isArray(v?.photo) ? v.photo : [];
    return [
        attachment(sizes[sizes.length - 1], `photo-${id}.jpg`, 'image/jpeg'),
        attachment(v?.document, `document-${id}`),
        attachment(v?.voice, `voice-${id}.ogg`, 'audio/ogg'),
        attachment(v?.audio, `audio-${id}.mp3`),
        attachment(v?.video, `video-${id}.mp4`, 'video/mp4'),
        attachment(v?.video_note, `video-note-${id}.mp4`, 'video/mp4'),
    ].filter((a): a is Attachment => a !== undefined);
};
const message = (value: unknown, nested = false): Message | undefined => {
    const v = record(value);
    const id = num(v?.message_id);
    const c = chat(v?.chat);
    if (id === undefined || !c) return undefined;
    const from = user(v?.from);
    const text = str(v?.text);
    const caption = str(v?.caption);
    const files = attachments(v, id);
    const replyTo = nested ? undefined : message(v?.reply_to_message, true);
    const quote = nested ? undefined : str(record(v?.quote)?.text);
    return {
        message_id: id,
        ...(num(v?.date) !== undefined ? { date: num(v?.date)! } : {}),
        ...(num(v?.edit_date) !== undefined ? { edited: num(v?.edit_date)! } : {}),
        ...(num(v?.message_thread_id) !== undefined ? { thread: num(v?.message_thread_id)! } : {}),
        chat: c,
        ...(from ? { from } : {}),
        ...(text !== undefined ? { text } : {}),
        ...(caption !== undefined ? { caption } : {}),
        ...(files.length > 0 ? { attachments: files } : {}),
        ...(replyTo ? { replyTo } : {}),
        ...(quote !== undefined ? { quote } : {}),
    };
};
const callbackQuery = (value: unknown): CallbackQuery | undefined => {
    const v = record(value);
    const id = str(v?.id);
    const from = user(v?.from);
    if (id === undefined || !from) return undefined;
    const data = str(v?.data);
    const m = record(v?.message);
    const mid = num(m?.message_id);
    const mchat = chat(m?.chat);
    const mtext = str(m?.text);
    return {
        id,
        from,
        ...(data !== undefined ? { data } : {}),
        ...(mid !== undefined && mchat
            ? {
                  message: {
                      message_id: mid,
                      chat: mchat,
                      ...(mtext !== undefined ? { text: mtext } : {}),
                  },
              }
            : {}),
    };
};
/** One update; a malformed one keeps only its id, so the offset still moves past it. */
export const update = (value: unknown): Update | undefined => {
    const v = record(value);
    const id = num(v?.update_id);
    if (id === undefined) return undefined;
    const m = message(v?.message);
    const q = callbackQuery(v?.callback_query);
    const post = message(v?.channel_post ?? v?.edited_channel_post ?? v?.edited_message);
    return {
        update_id: id,
        ...(m ? { message: m } : {}),
        ...(q ? { callback_query: q } : {}),
        ...(post ? { post } : {}),
    };
};

/** Telegram rejects messages over 4096 characters; split on line breaks where possible. */
export const splitMessage = (text: string, limit = 4096): Array<string> => {
    const chunks: Array<string> = [];
    let rest = text;
    while (rest.length > limit) {
        const cut = rest.lastIndexOf('\n', limit);
        const at = cut > limit / 2 ? cut : limit;
        chunks.push(rest.slice(0, at));
        rest = rest.slice(at).replace(/^\n/, '');
    }
    if (rest.length > 0 || chunks.length === 0) chunks.push(rest);
    return chunks;
};

export const makeBot = (token: string, api = 'https://api.telegram.org', signal?: AbortSignal) => {
    const send = async (method: string, init: RequestInit, timeoutMs: number) => {
        const response = await fetch(`${api}/bot${token}/${method}`, {
            method: 'POST',
            ...init,
            signal: AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]),
        });
        const payload = (await response.json().catch(() => ({}))) as {
            ok?: boolean;
            result?: unknown;
            description?: string;
            parameters?: { retry_after?: number };
        };
        if (!payload.ok) {
            throw new TelegramError(
                method,
                payload.description ?? `HTTP ${response.status}`,
                response.status,
                payload.parameters?.retry_after,
            );
        }
        return payload.result;
    };
    const call = (method: string, body: Record<string, unknown>, timeoutMs = 30_000) =>
        send(
            method,
            { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
            timeoutMs,
        );

    return {
        getMe: async () => {
            const me = user(await call('getMe', {}));
            if (!me) throw new TelegramError('getMe', 'unexpected answer');
            return me;
        },
        group: async (target: string | number, id: number) => {
            const selected = chat(await call('getChat', { chat_id: target }));
            if (
                !selected ||
                !['group', 'supergroup', 'channel'].includes(selected.type) ||
                selected.id >= 0
            )
                throw new Error(
                    'Select a Telegram group or channel. Private chats cannot be watched.',
                );
            const membership = record(
                await call('getChatMember', { chat_id: selected.id, user_id: id }),
            );
            const status = str(membership?.status);
            if (
                !status ||
                (!['administrator', 'creator', 'member'].includes(status) &&
                    !(status === 'restricted' && membership?.is_member === true))
            )
                throw new Error('Add your bot to the selected Telegram group or channel first.');
            return selected;
        },
        /** Long poll: Telegram holds the request up to `timeout` seconds until updates arrive. */
        getUpdates: async (
            offset: number | undefined,
            timeout = 50,
            watch = false,
        ): Promise<Array<Update>> => {
            const result = await call(
                'getUpdates',
                {
                    offset,
                    timeout,
                    allowed_updates: [
                        'message',
                        'callback_query',
                        ...(watch ? ['channel_post', 'edited_channel_post', 'edited_message'] : []),
                    ],
                },
                (timeout + 10) * 1000,
            );
            return (Array.isArray(result) ? result : []).flatMap((raw) => {
                const u = update(raw);
                return u ? [u] : [];
            });
        },
        sendMessage: async (
            chatId: number,
            text: string,
            buttons?: ReadonlyArray<InlineButton>,
            parseMode?: 'HTML',
        ): Promise<number | undefined> => {
            const sent = await call('sendMessage', {
                chat_id: chatId,
                text,
                ...(parseMode ? { parse_mode: parseMode } : {}),
                link_preview_options: { is_disabled: true },
                ...(buttons ? { reply_markup: { inline_keyboard: [buttons] } } : {}),
            });
            return num(record(sent)?.message_id);
        },
        editMessageText: async (chatId: number, messageId: number, text: string) => {
            await call('editMessageText', { chat_id: chatId, message_id: messageId, text });
        },
        answerCallbackQuery: async (id: string, text?: string) => {
            await call('answerCallbackQuery', { callback_query_id: id, text });
        },
        sendChatAction: async (chatId: number, action: 'typing') => {
            await call('sendChatAction', { chat_id: chatId, action });
        },
        /**
         * Downloads a file someone sent. Bots can fetch up to 20 MB; Telegram refuses larger ones,
         * and that comes back as an error.
         */
        download: async (fileId: string): Promise<Uint8Array> => {
            const file = record(await call('getFile', { file_id: fileId }));
            const path = str(file?.file_path);
            if (!path) throw new TelegramError('getFile', 'no file path (over 20 MB?)');
            const response = await fetch(`${api}/file/bot${token}/${path}`, {
                signal: AbortSignal.any([
                    AbortSignal.timeout(120_000),
                    ...(signal ? [signal] : []),
                ]),
            });
            if (!response.ok) throw new TelegramError('download', `HTTP ${response.status}`);
            return new Uint8Array(await response.arrayBuffer());
        },
        /** Uploads a local file: as a photo when it is an image, otherwise as a document. */
        sendFile: async (
            chatId: number,
            path: string,
            caption?: string,
        ): Promise<number | undefined> => {
            const photo = /\.(png|jpe?g|gif|webp)$/i.test(path);
            const form = new FormData();
            form.append('chat_id', String(chatId));
            form.append(photo ? 'photo' : 'document', Bun.file(path));
            if (caption) form.append('caption', caption.slice(0, 1024));
            const sent = await send(photo ? 'sendPhoto' : 'sendDocument', { body: form }, 120_000);
            return num(record(sent)?.message_id);
        },
    };
};

export type Bot = ReturnType<typeof makeBot>;
