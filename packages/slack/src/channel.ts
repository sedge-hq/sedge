import { defineSignal, field, secret } from '@sedge-hq/kit';
import { DEFAULT_API } from './api';

interface Item {
    ts: string;
    thread_ts?: string;
    user?: string;
    bot_id?: string;
    subtype?: string;
    text?: string;
}
interface History {
    ok: boolean;
    messages: Item[];
    has_more?: boolean;
    error?: string;
}

export const channelSignal = (api = DEFAULT_API) =>
    defineSignal({
        name: 'slack-channel',
        summary: 'new top-level messages in one Slack channel',
        settings: {
            channel: field.text(
                'The channel ID at the bottom of About in Slack. Add the bot to this channel first.',
            ),
            botToken: secret(
                'A bot token with channels:history for public channels or groups:history for private channels.',
            ),
            bots: field.optional(field.flag('Include updates posted by bots.')),
        },
        validate({ channel }) {
            if (!/^[CG][A-Z0-9]+$/.test(channel))
                throw new Error('Choose a channel ID starting with C or G.');
        },
        async *watch({ channel, botToken, bots }, kit) {
            let last = await kit.memo.get('last');
            // History leaves Socket Mode available for DMs. One page a minute also works on reduced tiers.
            while (!kit.signal.aborted) {
                const entries: Item[] = [];
                let until: string | undefined;
                while (!kit.signal.aborted) {
                    const query = new URLSearchParams({
                        channel,
                        limit: last ? '15' : '1',
                        inclusive: 'false',
                    });
                    if (last) query.set('oldest', last);
                    if (until) query.set('latest', until);
                    const response = await fetch(api + '/conversations.history?' + query, {
                        headers: { authorization: 'Bearer ' + botToken },
                        redirect: 'error',
                        signal: AbortSignal.any([kit.signal, AbortSignal.timeout(30_000)]),
                    });
                    if (response.status === 429) {
                        const wait = Number(response.headers.get('retry-after')) || 60;
                        kit.status('Slack has asked Sedge to wait before checking again.');
                        await kit.sleep(Math.max(60, wait) * 1000);
                        continue;
                    }
                    if (!response.ok) throw new Error('Slack returned ' + response.status);
                    const data = (await response.json()) as History;
                    if (!data.ok)
                        throw new Error(
                            'Slack: ' + data.error + '. Check the bot’s access to this channel.',
                        );
                    entries.push(...data.messages);
                    if (!last || !data.has_more) break;
                    const before = data.messages.at(-1)?.ts;
                    if (!before || before === until || entries.length > 3000)
                        throw new Error(
                            'Slack could not finish reading this busy channel. Try a quieter one.',
                        );
                    until = before;
                    kit.status('Catching up on #' + channel);
                    await kit.sleep('1 minute');
                }
                const next = entries[0]?.ts ?? last ?? '0';
                if (last) {
                    for (const item of entries.reverse()) {
                        if (kit.signal.aborted) return;
                        const text = item.text?.trim();
                        if (!text || Number(item.ts) <= Number(last) || /^pair\s+\S+$/i.test(text))
                            continue;
                        if (
                            (!bots && item.bot_id) ||
                            (item.subtype &&
                                !['bot_message', 'file_share', 'me_message'].includes(item.subtype))
                        )
                            continue;
                        yield {
                            key: item.ts,
                            text: 'Slack ' + channel + ' — ' + text,
                            details: {
                                id: item.ts,
                                channel,
                                text,
                                sender: item.user ?? item.bot_id,
                            },
                        };
                    }
                }
                if (last !== next && !kit.signal.aborted) await kit.memo.set('last', next);
                last = next;
                kit.status('Watching Slack channel ' + channel);
                await kit.sleep('1 minute');
            }
        },
    });
export default channelSignal();
