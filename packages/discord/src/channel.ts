import { defineSignal, field, secret } from '@sedge-hq/kit';
import { subscribe } from './channel-live';
import { DEFAULT_API, makeBot } from './bot';

export const channelSignal = (api = DEFAULT_API) =>
    defineSignal({
        name: 'discord-channel',
        summary: 'new messages in one Discord server channel or thread',
        settings: {
            channel: field.text(
                'The numeric ID of a server channel or thread. In Discord turn on Developer Mode, then choose Copy Channel ID.',
            ),
            token: secret(
                'A bot token with View Channel and Read Message History. Enable Message Content Intent to read text.',
            ),
            events: field.optional(
                field.oneOf(
                    ['All posts', 'Bot mentions', 'Keywords', 'Mentions or keywords'],
                    'Choose which posts to follow. Mentions follow the bot’s account.',
                ),
            ),
            keywords: field.optional(
                field.list(
                    'Words or phrases, separated by commas. A match on any one counts, regardless of case.',
                ),
            ),
            live: field.optional(
                field.flag(
                    'Discord can send events for all server channels this bot can see. Only your chosen channel triggers this watch. Off by default, with checks every 15 seconds.',
                ),
            ),
            bots: field.optional(field.flag('Include updates posted by other bots.')),
        },
        validate({ channel, events, keywords }) {
            const byWord = events === 'Keywords' || events === 'Mentions or keywords';
            if (byWord && !keywords?.some((word) => word.trim()))
                throw new Error('Add at least one keyword or phrase.');
            if (!byWord && keywords?.length)
                throw new Error('Select Keywords or Mentions or keywords to filter by words.');
            if (!/^\d{1,20}$/.test(channel))
                throw new Error('Use the numeric channel ID from Discord.');
        },
        async *watch({ channel, token, bots, live, events, keywords }, kit) {
            const words = keywords?.map((word) => word.trim().toLowerCase()).filter(Boolean) ?? [];
            const bot = makeBot(token, api, kit.signal);
            const self = await bot.me();
            const name = await bot.textChannel(channel);
            let last = await kit.memo.get('last');
            const updates = live ? subscribe(api, token, channel, kit.signal) : undefined;
            try {
                while (!kit.signal.aborted) {
                    const page = await bot.history(channel, self.id, last);
                    let missing = false;
                    let next = last ?? '0';
                    for (const item of page) {
                        if (BigInt(item.id) <= BigInt(next)) continue;
                        next = item.id;
                        if (!last || item.author.id === self.id || (!bots && item.author.bot))
                            continue;
                        if (events === 'Bot mentions' && !item.mentioned) continue;
                        const text =
                            item.content.trim() ||
                            item.attachments.map((a) => a.filename).join(', ');
                        if (!text) {
                            missing = true;
                            continue;
                        }
                        if (/^pair\s+\S+$/i.test(text)) continue;
                        const lower = words.length ? text.toLowerCase() : '';
                        const keyword = words.find((word) => lower.includes(word));
                        if (events === 'Keywords' && !keyword) continue;
                        if (events === 'Mentions or keywords' && !item.mentioned && !keyword)
                            continue;
                        yield {
                            text: 'Discord #' + name + ' — ' + text,
                            key: item.id,
                            details: {
                                channel,
                                id: item.id,
                                sender: item.author.id,
                                text,
                                mentioned: item.mentioned,
                                ...(keyword ? { keyword } : {}),
                            },
                        };
                    }
                    if (last !== next && !kit.signal.aborted) await kit.memo.set('last', next);
                    kit.status(
                        missing
                            ? 'Missing message text. Check Message Content Intent.'
                            : 'Watching #' +
                                  name +
                                  (!updates
                                      ? ''
                                      : updates.online()
                                        ? ' · live'
                                        : ' · checking every 15 seconds'),
                    );
                    const more = last !== next && page.length === 100;
                    last = next;
                    if (more) continue;
                    if (!updates) await kit.sleep('15 seconds');
                    else {
                        // Give Discord a moment to index the post and batch closely spaced updates.
                        await updates.wait();
                        await kit.sleep(250);
                    }
                }
            } finally {
                updates?.close();
            }
        },
    });

export default channelSignal();
