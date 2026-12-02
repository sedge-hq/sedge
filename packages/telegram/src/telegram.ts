import { defineChannel, field, type ReceivedFile, secret } from '@sedge-hq/kit';
import { makeBot, splitMessage, TelegramError, type Update } from './bot';
import { toTelegramHtml } from './format';

/** A message's id, unique across chats: Telegram counts them per chat. */
const sentId = (chat: number, message: number) => `${chat}:${message}`;

/**
 * Telegram as a sedge channel: you write to your bot from anywhere, sedge answers there, and what
 * it tells you unasked arrives in the same chat.
 *
 * It only talks to accounts paired through an invite link (`t.me/<bot>?start=<code>`): the code is
 * shown only on your screen, so opening the link proves the account is yours. Everyone else gets
 * no answer at all.
 */
export default defineChannel({
    name: 'telegram',
    summary: 'your Telegram: message sedge from anywhere, and it answers there',
    settings: {
        token: secret('The bot token. Create a bot by writing /newbot to @BotFather in Telegram.'),
        api: field.optional(
            field.text("The address of a Bot API server of your own. Default: Telegram's."),
        ),
    },
    connect: async ({ token, api }, kit) => {
        const bot = makeBot(token, api, kit.signal);
        const me = await bot.getMe();
        const paired = new Set<number>(
            JSON.parse((await kit.memo.get('paired')) ?? '[]') as Array<number>,
        );
        // In a private chat the chat id is the user's id: their usual conversation.
        let home = paired.values().next().value as number | undefined;
        const showStatus = () =>
            kit.status(
                paired.size > 0
                    ? `@${me.username} · paired`
                    : `@${me.username} · open the invite link to pair`,
            );
        showStatus();

        const handle = async (update: Update) => {
            const message = update.message;
            if (message) {
                // Only private chats; a group the bot is in never reaches sedge.
                if (message.chat.type !== 'private' || !message.from) return;
                const start = /^\/start\s+(\S+)/.exec(message.text ?? '');
                if (start && !paired.has(message.from.id)) {
                    if (await kit.claim(start[1]!, String(message.from.id))) {
                        paired.add(message.from.id);
                        home = message.chat.id;
                        await kit.memo.set('paired', JSON.stringify([...paired]));
                        await bot.sendMessage(
                            message.chat.id,
                            "Paired. I'm sedge; write to me here any time.",
                        );
                        showStatus();
                    }
                    return;
                }
                if (!paired.has(message.from.id)) return;
                home = message.chat.id;
                const text = message.text ?? message.caption ?? '';
                // Photos, documents, voice notes: saved where the agent can read them.
                const files: Array<ReceivedFile> = [];
                const missed: Array<string> = [];
                for (const file of message.attachments ?? []) {
                    try {
                        const data = await bot.download(file.file_id);
                        files.push({
                            path: await kit.save(file.name, data),
                            name: file.name,
                            ...(file.type ? { type: file.type } : {}),
                        });
                    } catch (error) {
                        missed.push(
                            `${file.name} (${error instanceof Error ? error.message : String(error)})`,
                        );
                    }
                }
                if (missed.length > 0) {
                    await bot.sendMessage(message.chat.id, `I couldn't get ${missed.join(', ')}.`);
                }
                if (!text && files.length === 0) {
                    if (missed.length > 0) return;
                    return bot.sendMessage(
                        message.chat.id,
                        'I can read text, photos, files and voice notes; not this kind of message yet.',
                    );
                }
                const { replyTo } = message;
                const repliedText =
                    replyTo &&
                    (replyTo.text ??
                        replyTo.caption ??
                        // Without words, what it was: "(photo-12.jpg)".
                        (replyTo.attachments?.length
                            ? `(${replyTo.attachments.map((a) => a.name).join(', ')})`
                            : undefined));
                return kit.receive({
                    type: 'message',
                    from: String(message.chat.id),
                    text,
                    key: String(update.update_id),
                    ...(files.length > 0 ? { files } : {}),
                    ...(replyTo
                        ? {
                              repliedTo: {
                                  id: sentId(replyTo.chat.id, replyTo.message_id),
                                  ...(repliedText ? { text: repliedText } : {}),
                                  ...(replyTo.from?.id === message.from.id
                                      ? { fromUser: true }
                                      : {}),
                                  ...(message.quote ? { selected: message.quote } : {}),
                              },
                          }
                        : {}),
                });
            }
            const query = update.callback_query;
            if (query && paired.has(query.from.id)) {
                await bot.answerCallbackQuery(query.id);
                if (query.message?.text) {
                    await bot
                        .editMessageText(
                            query.message.chat.id,
                            query.message.message_id,
                            `${query.message.text}\n\n✓`,
                        )
                        .catch(() => undefined);
                }
                await kit.receive({
                    type: 'picked',
                    from: String(query.message?.chat.id ?? query.from.id),
                    value: query.data ?? '',
                    key: String(update.update_id),
                });
            }
        };

        const chatFor = (to?: string) => {
            const chat = to !== undefined ? Number(to) : home;
            if (chat === undefined || !paired.has(chat)) {
                throw new Error('Telegram is not paired yet; open the invite link first.');
            }
            return chat;
        };

        return {
            // Long polling. The offset is saved once each update went through: a crash redelivers
            // rather than drops, and sedge drops repeats.
            listen: async () => {
                while (!kit.signal.aborted) {
                    const offset = Number((await kit.memo.get('offset')) ?? '0');
                    const updates = await bot.getUpdates(offset ? offset + 1 : undefined, 50);
                    for (const update of updates) {
                        await handle(update);
                        await kit.memo.set('offset', String(update.update_id));
                    }
                }
            },
            invite: (code) => `https://t.me/${me.username}?start=${code}`,
            working: async (to) => {
                await bot.sendChatAction(chatFor(to), 'typing');
            },
            deliver: async (reply, to) => {
                const chat = chatFor(to);
                const sent: Array<string> = [];
                const keep = (id: number | undefined) => {
                    if (id !== undefined) sent.push(sentId(chat, id));
                };
                const chunks = splitMessage(reply.text, 3500);
                for (const [i, chunk] of chunks.entries()) {
                    const buttons =
                        i === chunks.length - 1 && reply.choices?.length
                            ? reply.choices.map((c) => ({
                                  text: c.label,
                                  callback_data: c.value.slice(0, 64),
                              }))
                            : undefined;
                    // Formatted when Telegram accepts it; plain text if it rejects the markup.
                    keep(
                        await bot
                            .sendMessage(chat, toTelegramHtml(chunk), buttons, 'HTML')
                            .catch((error: unknown) => {
                                if (error instanceof TelegramError && error.status === 400) {
                                    return bot.sendMessage(chat, chunk, buttons);
                                }
                                throw error;
                            }),
                    );
                }
                for (const file of reply.files ?? []) {
                    keep(await bot.sendFile(chat, file.path, file.caption));
                }
                return sent;
            },
        };
    },
});
