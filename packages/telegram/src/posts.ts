import { defineSignal, field, secret, type Happening } from '@sedge-hq/kit';
import { deliveries } from '@sedge-hq/kit/listener';
import { makeBot, type Message } from './bot';
import { prepare } from './updates';

/** Public username, link to a post, or the numeric ID of a private group.
 * Never join an invitation URL or accept a personal account ID. */
export function telegramGroup(input: string) {
    const raw = input.trim();
    if (/^-[1-9]\d+$/.test(raw) && Number.isSafeInteger(Number(raw))) return Number(raw);
    const url = /^https:\/\/t\.me\/(?:s\/)?([a-z][a-z_0-9]{3,31})(?:\/\d+)*\/?(?:\?[^#]*)?$/i.exec(
        raw,
    );
    const name = url?.[1] ?? raw.replace(/^@/, '');
    if (!/^[a-z][a-z\d_]{3,31}$/i.test(name) || /^(?:joinchat|share|proxy|login)$/i.test(name))
        throw new Error(
            'Enter a public @name, a public Telegram post link or a negative group ID.',
        );
    return '@' + name;
}
function post(
    m: Message,
    group: number,
    started: number,
    edits: boolean,
    contains: string | undefined,
) {
    if (m.chat.id !== group || !['group', 'supergroup', 'channel'].includes(m.chat.type)) return;
    if ((m.edited ?? m.date ?? 0) < started || (m.edited && !edits)) return;
    const text = (m.text ?? m.caption)?.trim();
    if (!text || /^(?:\/start(?:@\w+)?|pair)\s+\S+/i.test(text)) return;
    if (contains && !text.toLowerCase().includes(contains)) return;
    const event = m.edited ? 'edited' : 'posted';
    return {
        text: (m.edited ? 'Edited on Telegram: ' : 'Telegram: ') + text,
        details: {
            event,
            chat: String(group),
            id: String(m.message_id),
            text,
            ...(m.from ? { sender: String(m.from.id) } : {}),
            ...(m.thread ? { topic: String(m.thread) } : {}),
        },
    };
}

export default defineSignal({
    name: 'telegram-posts',
    summary: 'new posts, captions and optional edits in a Telegram group or channel',
    settings: {
        group: field.text(
            'Public @name, t.me post link or negative chat ID. Add the bot first. Group privacy settings can limit which posts it sees.',
        ),
        token: secret(
            'A Telegram bot token from @BotFather. You can use the same bot as your Sedge chat.',
        ),
        contains: field.optional(
            field.text('Only posts containing these words in order, ignoring case.'),
        ),
        edits: field.optional(field.flag('Also alert when a post is edited.')),
        api: field.optional(field.text('An optional Telegram Bot API server.')),
    },
    validate({ group, api }) {
        telegramGroup(group);
        if (api) {
            const base = new URL(api);
            const local = ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname);
            if (
                (base.protocol !== 'https:' && !(local && base.protocol === 'http:')) ||
                base.username ||
                base.password ||
                base.search ||
                base.hash
            )
                throw new Error('Use your Bot API server’s HTTPS address by itself.');
        }
    },
    async *watch({ token, api, group, contains, edits }, kit) {
        const controller = new AbortController();
        const signal = AbortSignal.any([kit.signal, controller.signal]);
        const first = Math.floor(Date.now() / 1000);
        const bot = makeBot(token, api?.replace(/\/+$/, ''), signal);
        const {
            data: { me, selected, since },
            poll,
        } = await prepare({ token, api }, { signal, memo: kit.memo }, 'group', async () => {
            const me = await bot.getMe();
            const selected = await bot.group(telegramGroup(group), me.id);
            const previous = await kit.memo.get('subscription');
            const saved = previous
                ? (JSON.parse(previous) as { id: number; since: number })
                : undefined;
            if (saved && saved.id !== selected.id)
                throw new Error(
                    'The Telegram name now points to a different chat. Check the group and reconnect.',
                );
            const since = saved?.since ?? first;
            if (!saved)
                await kit.memo.set('subscription', JSON.stringify({ id: selected.id, since }));
            return { me, selected, since };
        });
        const phrase = contains?.trim().toLowerCase();
        const queue = deliveries<Happening>(signal);
        kit.status(
            selected.type === 'channel'
                ? 'Watching Telegram channel'
                : 'Watching group messages visible to the bot',
        );
        const done = poll(async (u) => {
            const m = u.post ?? u.message;
            if (!m || m.from?.id === me.id) return;
            const event = post(m, selected.id, since, !!edits, phrase);
            if (
                event &&
                !(await queue.offer({ ...event, key: String(u.update_id) })) &&
                !signal.aborted
            )
                throw new Error('Could not save a Telegram post.');
        }).catch((e: unknown) =>
            queue.fail(e instanceof Error ? e : new Error('Telegram disconnected.')),
        );
        try {
            yield* queue;
        } finally {
            controller.abort();
            await done;
        }
    },
});
