import { defineChannel, field, type ReceivedFile, type Reply, secret } from '@sedge-hq/kit';
import {
    type Button,
    type ButtonClick,
    DEFAULT_API,
    makeBot,
    message as readMessage,
    buttonClick,
    MESSAGE_LIMIT,
    type Message,
    splitMessage,
} from './bot';
import { runGateway } from './gateway';

/** A message's id as sedge knows it, with its channel's, so a reply finds it. */
const sentId = (channel: string, message: string) => `${channel}:${message}`;

/** Discord's limit for a button's custom_id; longer values are kept in memo under a hash. */
const CUSTOM_ID = 100;
const LONG = 'sedge-long:';

const hash = (value: string) =>
    new Bun.CryptoHasher('sha256').update(value).digest('hex').slice(0, 40);

/**
 * Discord as a sedge channel: you DM your bot, sedge answers there, and what it tells you unasked
 * arrives in the same DM. It connects to Discord's Gateway, so nothing has to be reachable from
 * the internet.
 *
 * It only talks to people paired through an invite: they send the bot `pair <code>` in a DM, with
 * a code shown only on your screen. Messages in servers never reach sedge, and everyone else gets
 * no answer at all.
 */
export default defineChannel({
    name: 'discord',
    summary: 'your Discord: DM your bot, and sedge answers there',
    settings: {
        token: secret(
            'The bot token, from the Discord Developer Portal (discord.com/developers/applications): your app → Bot → Reset Token.',
        ),
        api: field.optional(
            field.text('The Discord API address, for a proxy. Default: discord.com/api/v10.'),
        ),
    },
    connect: async ({ token, api }, kit) => {
        const bot = makeBot(token, api ?? DEFAULT_API, kit.signal);
        const me = await bot.me();
        const paired = new Set<string>(
            JSON.parse((await kit.memo.get('paired')) ?? '[]') as Array<string>,
        );
        // The DM the user last wrote from: where answers go unless sedge says otherwise.
        let home = await kit.memo.get('home');
        const showStatus = () =>
            kit.status(
                paired.size > 0
                    ? `@${me.username ?? me.id} · paired`
                    : `@${me.username ?? me.id} · send the bot the pairing code`,
            );
        showStatus();

        /** A choice's value as a button's custom_id: as it is, or a hash of a long one. */
        const customId = async (value: string) => {
            if (value.length <= CUSTOM_ID && !value.startsWith(LONG)) return value;
            const key = hash(value);
            await kit.memo.set(`choice:${key}`, value);
            return `${LONG}${key}`;
        };
        const choiceOf = async (id: string) =>
            id.startsWith(LONG) ? kit.memo.get(`choice:${id.slice(LONG.length)}`) : id;

        const onMessage = async (message: Message) => {
            // DMs only, from people: a server the bot is in never reaches sedge, nor do bots.
            if (message.guild_id || message.author.bot || message.author.id === me.id) return;
            const from = message.author.id;
            const pair = /^\s*pair\s+(\S+)\s*$/i.exec(message.content);
            if (pair && !paired.has(from)) {
                if (await kit.claim(pair[1]!, from)) {
                    paired.add(from);
                    home = message.channel_id;
                    await kit.memo.set('paired', JSON.stringify([...paired]));
                    await kit.memo.set('home', home);
                    await bot.send(
                        message.channel_id,
                        "Paired. I'm sedge; write to me here any time.",
                    );
                    showStatus();
                }
                return;
            }
            if (!paired.has(from)) return;
            if (home !== message.channel_id) {
                home = message.channel_id;
                await kit.memo.set('home', home);
            }
            // Photos, documents, voice messages: saved where the agent can read them.
            const files: Array<ReceivedFile> = [];
            const missed: Array<string> = [];
            for (const file of message.attachments) {
                try {
                    const data = await bot.download(file.url);
                    files.push({
                        path: await kit.save(file.filename, data),
                        name: file.filename,
                        ...(file.type ? { type: file.type } : {}),
                    });
                } catch (error) {
                    missed.push(
                        `${file.filename} (${error instanceof Error ? error.message : String(error)})`,
                    );
                }
            }
            if (missed.length > 0) {
                await bot.send(message.channel_id, `I couldn't get ${missed.join(', ')}.`);
            }
            if (!message.content && files.length === 0) {
                if (missed.length > 0 || !message.sticker) return;
                await bot.send(
                    message.channel_id,
                    'I can read text, photos, files and voice messages; not stickers yet.',
                );
                return;
            }
            const { reference, replyTo } = message;
            const repliedText =
                replyTo &&
                (replyTo.content ||
                    // Without words, what it was: "(photo.png)".
                    (replyTo.attachments.length
                        ? `(${replyTo.attachments.map((a) => a.filename).join(', ')})`
                        : undefined));
            await kit.receive({
                type: 'message',
                from: message.channel_id,
                text: message.content,
                key: message.id,
                ...(files.length > 0 ? { files } : {}),
                ...(reference
                    ? {
                          repliedTo: {
                              id: sentId(message.channel_id, reference),
                              ...(repliedText ? { text: repliedText } : {}),
                              ...(replyTo?.author.id === from ? { fromUser: true } : {}),
                          },
                      }
                    : {}),
            });
        };

        const onClick = async (click: ButtonClick) => {
            // Only in DMs, and only paired people: anyone else's click goes unanswered.
            if (click.guild_id || !paired.has(click.user.id)) return;
            const value = await choiceOf(click.custom_id);
            if (value === undefined) return bot.ackClick(click).catch(() => undefined);
            // The buttons go; what was picked stays in the message.
            await bot
                .answerClick(
                    click,
                    `${(click.message?.content ?? '').slice(0, MESSAGE_LIMIT - 100)}\n\n✓ ${click.message?.label ?? value}`.trim(),
                )
                .catch(() => undefined);
            await kit.receive({
                type: 'picked',
                from: click.channel_id,
                value,
                key: `${click.message?.id ?? click.id}:${value}`,
            });
        };

        const chatFor = async (to?: string) => {
            if (paired.size === 0) {
                throw new Error('Discord is not paired yet: send the bot the pairing code first.');
            }
            if (to) return to;
            if (!home) {
                // Paired, but where they wrote from was lost: open the DM again.
                home = await bot.openDm(paired.values().next().value as string);
                await kit.memo.set('home', home);
            }
            return home;
        };

        return {
            listen: () =>
                runGateway({
                    token,
                    url: bot.gateway,
                    signal: kit.signal,
                    dispatch: async (type, data) => {
                        try {
                            if (type === 'MESSAGE_CREATE') {
                                const message = readMessage(data);
                                if (message) await onMessage(message);
                            } else if (type === 'INTERACTION_CREATE') {
                                const click = buttonClick(data);
                                if (click) await onClick(click);
                            }
                        } catch (error) {
                            kit.status(
                                `couldn't handle a Discord event: ${error instanceof Error ? error.message : String(error)}`,
                            );
                        }
                    },
                }),
            invite: (code) =>
                `In Discord, send the bot @${me.username ?? me.id} this message: pair ${code} (open its DM: https://discord.com/users/${me.id})`,
            working: async (to) => {
                await bot.typing(await chatFor(to));
            },
            deliver: async (reply: Reply, to) => {
                const channel = await chatFor(to);
                const sent: Array<string> = [];
                const keep = (id: string | undefined) => {
                    if (id !== undefined) sent.push(sentId(channel, id));
                };
                const buttons: Array<Button> = [];
                for (const choice of reply.choices ?? []) {
                    const id = await customId(choice.value);
                    // Discord refuses two buttons with one id.
                    if (!buttons.some((b) => b.custom_id === id))
                        buttons.push({ label: choice.label, custom_id: id });
                }
                const chunks = reply.text.trim() ? splitMessage(reply.text) : [];
                if (chunks.length === 0 && buttons.length > 0) chunks.push('…');
                for (const [i, chunk] of chunks.entries()) {
                    keep(
                        await bot.send(
                            channel,
                            chunk,
                            i === chunks.length - 1 && buttons.length > 0 ? buttons : undefined,
                        ),
                    );
                }
                for (const file of reply.files ?? []) {
                    keep(await bot.sendFile(channel, file.path, file.caption));
                }
                return sent;
            },
        };
    },
});
