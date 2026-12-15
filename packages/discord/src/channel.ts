import { defineSignal, field, secret } from '@sedge-hq/kit';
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
            bots: field.optional(field.flag('Include updates posted by other bots.')),
        },
        validate({ channel }) {
            if (!/^\d{1,20}$/.test(channel))
                throw new Error('Use the numeric channel ID from Discord.');
        },
        async *watch({ channel, token, bots }, kit) {
            const bot = makeBot(token, api, kit.signal);
            const self = await bot.me();
            const name = await bot.textChannel(channel);
            let last = await kit.memo.get('last');
            while (!kit.signal.aborted) {
                const page = await bot.history(channel, last);
                let missing = false;
                let next = last ?? '0';
                for (const item of page) {
                    if (BigInt(item.id) <= BigInt(next)) continue;
                    next = item.id;
                    if (!last || item.author.id === self.id || (!bots && item.author.bot)) continue;
                    const text =
                        item.content.trim() || item.attachments.map((a) => a.filename).join(', ');
                    if (!text) {
                        missing = true;
                        continue;
                    }
                    if (/^pair\s+\S+$/i.test(text)) continue;
                    yield {
                        text: 'Discord #' + name + ' — ' + text,
                        key: item.id,
                        details: { channel, id: item.id, sender: item.author.id, text },
                    };
                }
                if (last !== next && !kit.signal.aborted) await kit.memo.set('last', next);
                kit.status(
                    missing
                        ? 'Missing message text. Check Message Content Intent.'
                        : 'Watching #' + name,
                );
                const more = last !== next && page.length === 100;
                last = next;
                if (!more) await kit.sleep('15 seconds');
            }
        },
    });

export default channelSignal();
