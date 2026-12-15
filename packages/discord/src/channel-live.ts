import { makeBot } from './bot';
import { runGateway } from './gateway';

interface Watcher {
    channel: string;
    wake: () => void;
}
interface Feed {
    controller: AbortController;
    watchers: Set<Watcher>;
    online: boolean;
}
const feeds = new Map<string, Feed>();

/** One Guild Messages socket per bot. Use only the channel ID as a wake-up. Fetch the
 * actual posts with the same history cursor as polling, including on reconnect. */
async function listen(feed: Feed, api: string, token: string) {
    const signal = feed.controller.signal;
    function change(online: boolean) {
        if (feed.online === online) return;
        feed.online = online;
        for (const w of feed.watchers) w.wake();
    }
    try {
        await runGateway({
            token,
            signal,
            url: makeBot(token, api, signal).gateway,
            intents: 1 << 9, // GUILD_MESSAGES. No DMs or privileged message content.
            disconnected: () => change(false),
            dispatch: async (type, data) => {
                if (type === 'READY' || type === 'RESUMED') return change(true);
                if (
                    type !== 'MESSAGE_CREATE' ||
                    !data ||
                    typeof data !== 'object' ||
                    !('guild_id' in data) ||
                    !data.guild_id ||
                    !('channel_id' in data)
                )
                    return;
                for (const w of feed.watchers) if (w.channel === data.channel_id) w.wake();
            },
        });
    } catch {
        // A rejected or unavailable socket must not stop a working history subscription.
        change(false);
    }
}

/** A single pending bit coalesces bursts, even while the consumer is fetching a page. */
export function subscribe(api: string, token: string, channel: string, signal: AbortSignal) {
    const key = new Bun.CryptoHasher('sha256').update(api).update(token).digest('hex');
    const feed: Feed = feeds.get(key) ?? {
        controller: new AbortController(),
        watchers: new Set(),
        online: false,
    };
    let pending = false;
    let waiting: (() => void) | undefined;
    const watcher = {
        channel,
        wake: () => {
            pending = true;
            waiting?.();
        },
    };
    const close = () => {
        signal.removeEventListener('abort', close);
        waiting?.();
        if (feed.watchers.delete(watcher) && !feed.watchers.size) {
            feeds.delete(key);
            feed.controller.abort();
        }
    };
    if (!signal.aborted) {
        feed.watchers.add(watcher);
        signal.addEventListener('abort', close, { once: true });
        if (!feeds.has(key)) {
            feeds.set(key, feed);
            void listen(feed, api, token);
        }
    }
    return {
        close,
        online: () => feed.online,
        wait: async () => {
            if (!pending && !signal.aborted)
                await new Promise<void>((resolve) => {
                    const done = () => {
                        clearTimeout(timer);
                        waiting = undefined;
                        resolve();
                    };
                    const timer = setTimeout(done, feed.online ? 60_000 : 15_000);
                    waiting = done;
                });
            pending = false;
        },
    };
}
