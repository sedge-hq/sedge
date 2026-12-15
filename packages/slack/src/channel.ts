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

// One page on Slack's most restricted tier. A channel can have thousands of threads.
const RECENT = 15;
const isPost = (item: Item) => !item.thread_ts || item.thread_ts === item.ts;

async function history(
    api: string,
    botToken: string,
    kit: Kit,
    where: ReturnType<typeof target> & { recent?: boolean },
    last: string | undefined,
) {
    const { channel, thread, recent } = where;
    const entries: Item[] = [];
    let cursor: string | undefined;
    let until: string | undefined;
    // A new reply doesn't move the parent in history. Read the recent parents
    // again even when there are no new posts, then page back to the last post.
    let since = recent && !thread ? undefined : last;
    const pages = new Set<string>();
    while (!kit.signal.aborted) {
        const query = new URLSearchParams({
            channel,
            limit: last || thread || recent ? String(RECENT) : '1',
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
            // A recent post can disappear between the channel read and the thread read.
            if (recent && thread && data.error === 'thread_not_found') return { entries: [] };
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
        if ((!last && !thread && !recent) || (!data.has_more && !next)) break;
        const edge = data.messages.at(-1)?.ts;
        if (
            recent &&
            !thread &&
            (!last || Number(edge) <= Number(last)) &&
            new Set(entries.filter(isPost).map((item) => item.ts)).size >= RECENT
        )
            break;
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

// Slack includes latest_reply on the parent. Only fetch changed threads and keep
// a separate cursor for each so a busy thread can't hide a reply in another.
async function recentReplies(
    api: string,
    token: string,
    kit: Kit,
    channel: string,
    posts: Item[],
    last: string | undefined,
    previous: Map<string, string> | undefined,
) {
    const cursors = new Map<string, string>();
    const entries: Item[] = [];
    let requested = false;
    const parents = new Map(posts.filter(isPost).map((item) => [item.ts, item]));
    for (const post of [...parents.values()].slice(-RECENT)) {
        if (kit.signal.aborted) break;
        const id = post.ts;
        // A post created while we were away may already have replies. An old
        // post entering the window after a deletion only sets a baseline.
        const since = previous?.get(id) ?? (previous && Number(id) > Number(last) ? id : undefined);
        const latest = post.latest_reply || id;
        cursors.set(id, since ?? latest);
        if (!since || !(Number(latest) > Number(since))) continue;
        kit.status('Catching up on Slack replies in ' + channel);
        if (requested) await kit.sleep('1 minute');
        requested = true;
        const page = await history(api, token, kit, { channel, thread: id, recent: true }, since);
        for (const reply of page.entries) {
            // Only advance through replies Slack actually returned. A reply
            // arriving during this read belongs to the next channel snapshot.
            if (Number(reply.ts) > Number(cursors.get(id)) && Number(reply.ts) <= Number(latest)) {
                entries.push(reply);
                cursors.set(id, reply.ts);
            }
        }
    }
    return { cursors, entries };
}

export const channelSignal = (api = DEFAULT_API) =>
    defineSignal({
        name: 'slack-channel',
        summary: 'new posts in a Slack channel, recent replies or one thread',
        settings: {
            channel: field.text(
                'Paste a channel link or ID for top-level posts. Paste a message link to follow just its thread. Invite the bot to that channel first.',
            ),
            botToken: secret(
                'A bot token with channels:history for public channels or groups:history for private channels.',
            ),
            includeReplies: field.optional(
                field.flag('Follow replies to the 15 most recent posts. Off by default.'),
            ),
            bots: field.optional(field.flag('Include updates posted by bots.')),
        },
        validate({ channel }) {
            target(channel);
        },
        async *watch({ channel: input, botToken, bots, includeReplies }, kit) {
            const where = target(input);
            const { channel, thread } = where;
            const recent = !!includeReplies && !thread;
            // Keep a thread separate from the existing channel cursor.
            const key = thread ? 'thread:' + channel + ':' + thread : 'last';
            let last = await kit.memo.get(key);
            const replyKey = 'replies:' + channel;
            let saved = thread ? undefined : await kit.memo.get(replyKey);
            let previous: Map<string, string> | undefined =
                recent && saved ? new Map(JSON.parse(saved)) : undefined;
            // One page a minute also works on reduced tiers. The first read sets
            // a baseline without replaying older posts as new alerts.
            while (!kit.signal.aborted) {
                const { entries, latest } = await history(
                    api,
                    botToken,
                    kit,
                    { ...where, recent },
                    last,
                );
                if (kit.signal.aborted) return;
                let next = latest ?? last ?? thread ?? '0';
                const updates: Item[] = [];
                for (const item of entries) {
                    if (!(Number(item.ts) > Number(next))) continue;
                    next = item.ts;
                    if (thread || isPost(item)) updates.push(item);
                }
                if (recent) {
                    const replies = await recentReplies(
                        api,
                        botToken,
                        kit,
                        channel,
                        entries,
                        last,
                        previous,
                    );
                    previous = replies.cursors;
                    updates.push(...replies.entries);
                    updates.sort((a, b) => Number(a.ts) - Number(b.ts));
                }
                for (const item of updates) {
                    if (kit.signal.aborted) return;
                    const parent = thread ?? (isPost(item) ? undefined : item.thread_ts);
                    const text = item.text?.trim();
                    if (!last || !text || /^pair\s+\S+$/i.test(text)) continue;
                    if (
                        (!bots && (item.bot_id || item.subtype === 'bot_message')) ||
                        (item.subtype &&
                            !['bot_message', 'file_share', 'me_message'].includes(item.subtype) &&
                            !(parent && item.subtype === 'thread_broadcast'))
                    )
                        continue;
                    yield {
                        key: item.ts,
                        text: (parent ? 'Slack reply in ' : 'Slack ') + channel + ' — ' + text,
                        details: {
                            id: item.ts,
                            channel,
                            ...(parent ? { thread: parent } : {}),
                            text,
                            sender: item.user ?? item.bot_id,
                        },
                    };
                }
                if (kit.signal.aborted) return;
                const state = previous ? JSON.stringify([...previous]) : '';
                if (state !== (saved ?? '')) {
                    await kit.memo.set(replyKey, state);
                    saved = state;
                }
                if (last !== next) await kit.memo.set(key, next);
                last = next;
                kit.status(
                    (thread ? 'Watching Slack replies in ' : 'Watching Slack channel ') +
                        channel +
                        (recent ? ' and recent replies' : ''),
                );
                await kit.sleep('1 minute');
            }
        },
    });
export default channelSignal();
