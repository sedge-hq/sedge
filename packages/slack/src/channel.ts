import { defineSignal, field, secret, type Kit } from '@sedge-hq/kit';
import { DEFAULT_API } from './api';
import { target } from './target';

interface Item {
    ts: string;
    thread_ts?: string;
    latest_reply?: string;
    user?: string;
    bot_id?: string;
    subtype?: string;
    text?: string;
}
interface History {
    ok: boolean;
    messages: Item[];
    has_more?: boolean;
    response_metadata?: { next_cursor?: string };
    error?: string;
}

async function history(
    api: string,
    botToken: string,
    kit: Kit,
    where: ReturnType<typeof target>,
    last: string | undefined,
) {
    const { channel, thread } = where;
    const entries: Item[] = [];
    let cursor: string | undefined;
    let until: string | undefined;
    let since = last;
    const pages = new Set<string>();
    while (!kit.signal.aborted) {
        const query = new URLSearchParams({
            channel,
            limit: last || thread ? '15' : '1',
            inclusive: 'false',
        });
        if (thread) query.set('ts', thread);
        if (since) query.set('oldest', since);
        if (until) query.set('latest', until);
        if (cursor) query.set('cursor', cursor);
        const method = thread ? 'replies' : 'history';
        const response = await fetch(api + '/conversations.' + method + '?' + query, {
            headers: { authorization: 'Bearer ' + botToken },
            redirect: 'error',
            signal: AbortSignal.any([kit.signal, AbortSignal.timeout(30_000)]),
        });
        if (response.status === 429) {
            const wait = Number(response.headers.get('retry-after')) || 60;
            await response.body?.cancel();
            kit.status('Slack has asked Sedge to wait before checking again.');
            await kit.sleep(Math.max(60, wait) * 1000);
            continue;
        }
        if (!response.ok) throw new Error('Slack returned ' + response.status);
        const data = (await response.json()) as History;
        if (!data.ok) {
            if (thread && data.error === 'thread_not_found')
                throw new Error(
                    'Slack couldn’t find that thread. Copy the link to its first message.',
                );
            throw new Error('Slack: ' + data.error + '. Check the bot’s access to this channel.');
        }
        // History runs newest first. Replies run oldest first and can repeat the root.
        // Never count the parent as a reply, even when it has been edited.
        if (thread) {
            const root = data.messages.find((item) => item.ts === thread);
            if (!last && root?.latest_reply && Number(root.latest_reply) > Number(thread))
                return { entries: [], latest: root.latest_reply };
            entries.push(
                ...data.messages.filter((item) => item.ts !== thread && item.thread_ts === thread),
            );
        } else entries.push(...data.messages);
        const next = data.response_metadata?.next_cursor?.trim();
        if ((!last && !thread) || (!data.has_more && !next)) break;
        const edge = data.messages.at(-1)?.ts;
        if (
            entries.length > 3000 ||
            pages.size >= 200 ||
            (next
                ? pages.has(next)
                : !edge || (thread ? Number(edge) <= Number(since ?? thread) : edge === until))
        )
            throw new Error('Slack could not finish reading this conversation. Try a quieter one.');
        cursor = next;
        if (cursor) pages.add(cursor);
        else {
            if (thread) since = edge;
            else until = edge;
        }
        kit.status(thread ? 'Catching up on Slack replies' : 'Catching up on #' + channel);
        await kit.sleep('1 minute');
    }
    return { entries: thread ? entries : entries.reverse() };
}

export const channelSignal = (api = DEFAULT_API) =>
    defineSignal({
        name: 'slack-channel',
        summary: 'new top-level posts in a Slack channel or replies to one message',
        settings: {
            channel: field.text(
                'Paste a channel link or ID for top-level posts. Paste a message link to follow just its thread. Invite the bot to that channel first.',
            ),
            botToken: secret(
                'A bot token with channels:history for public channels or groups:history for private channels.',
            ),
            bots: field.optional(field.flag('Include updates posted by bots.')),
        },
        validate({ channel }) {
            target(channel);
        },
        async *watch({ channel: input, botToken, bots }, kit) {
            const where = target(input);
            const { channel, thread } = where;
            // Keep a thread separate from the existing channel cursor.
            const key = thread ? 'thread:' + channel + ':' + thread : 'last';
            let last = await kit.memo.get(key);
            // One page a minute also works on reduced tiers. The first read sets
            // a baseline without replaying older posts as new alerts.
            while (!kit.signal.aborted) {
                const { entries, latest } = await history(api, botToken, kit, where, last);
                if (kit.signal.aborted) return;
                let next = latest ?? last ?? thread ?? '0';
                for (const item of entries) {
                    if (kit.signal.aborted) return;
                    if (!(Number(item.ts) > Number(next))) continue;
                    next = item.ts;
                    const text = item.text?.trim();
                    if (!last || !text || /^pair\s+\S+$/i.test(text)) continue;
                    if (
                        (!bots && (item.bot_id || item.subtype === 'bot_message')) ||
                        (item.subtype &&
                            !['bot_message', 'file_share', 'me_message'].includes(item.subtype) &&
                            !(thread && item.subtype === 'thread_broadcast'))
                    )
                        continue;
                    yield {
                        key: item.ts,
                        text: (thread ? 'Slack reply in ' : 'Slack ') + channel + ' — ' + text,
                        details: {
                            id: item.ts,
                            channel,
                            ...(thread ? { thread } : {}),
                            text,
                            sender: item.user ?? item.bot_id,
                        },
                    };
                }
                if (last !== next && !kit.signal.aborted) await kit.memo.set(key, next);
                last = next;
                kit.status(
                    (thread ? 'Watching Slack replies in ' : 'Watching Slack channel ') + channel,
                );
                await kit.sleep('1 minute');
            }
        },
    });
export default channelSignal();
