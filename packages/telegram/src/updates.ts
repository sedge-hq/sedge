import { createHash } from 'node:crypto';
import type { Kit } from '@sedge-hq/kit';
import { makeBot, TelegramError, type Update } from './bot';

type Configuration = { token: string; api?: string | undefined };
type Subscriber = {
    kind: 'private' | 'group';
    accept: (update: Update) => Promise<void>;
    stop: (error?: Error) => void;
};
interface Session {
    subscribers: Set<Subscriber>;
    controller?: AbortController;
}
const sessions = new Map<string, Session>();
const starting = new Map<string, Set<Promise<void>>>();
const groups = (s: Session) => [...s.subscribers].some((p) => p.kind === 'group');
const week = 7 * 86400_000;

/** Telegram acknowledges ALL earlier updates when we ask for the next offset. A single poller
 * per bot splits private conversations from group alerts and waits for every active recipient.
 * A second poller would disconnect the first or consume its messages. */
async function listen(key: string, config: Configuration, session: Session) {
    // Allow subscriptions restored together at startup to register before the first poll.
    await Bun.sleep(200);
    // A slow room lookup must finish before another subscription can drain its backlog.
    // Wait only for this bot's initial cohort. A new pairing later must not stall live chats.
    const waiting = starting.get(key);
    if (waiting) await Promise.all(waiting);
    let last = 0;
    let updated = 0;
    while (session.subscribers.size) {
        const controller = (session.controller = new AbortController());
        const bot = makeBot(config.token, config.api, controller.signal);
        let updates: Update[];
        try {
            // Telegram can randomize the next ID after a week without messages.
            const offset = last && Date.now() - updated < week - 60_000 ? last + 1 : undefined;
            updates = await bot.getUpdates(offset, 50, groups(session));
        } catch (e) {
            if (controller.signal.aborted) continue;
            if (e instanceof TelegramError && e.status === 409)
                throw new Error(
                    'Another app is reading this Telegram bot. Give Sedge its own bot.',
                );
            if (e instanceof TelegramError) throw e;
            throw new Error('Unable to receive Telegram updates. Check the connection.');
        }
        for (const u of updates) {
            if (!session.subscribers.size) return;
            const group = (u.post ?? u.message)?.chat;
            const kind =
                group && ['group', 'supergroup', 'channel'].includes(group.type)
                    ? 'group'
                    : 'private';
            await Promise.all(
                [...session.subscribers]
                    .filter((sub) => sub.kind === kind)
                    .map((sub) => sub.accept(u)),
            );
            last = u.update_id;
            updated = Date.now();
        }
    }
}

/** Reserve a place before any network or memo reads. Release it on every path, including
 * a failed group check or an interrupted channel that never starts listening. */
export async function prepare<T>(
    { token, api = 'https://api.telegram.org' }: Configuration,
    kit: Pick<Kit, 'signal' | 'memo'>,
    kind: Subscriber['kind'],
    initialize: () => Promise<T>,
) {
    const config = { token, api: api.replace(/\/+$/, '') };
    const key = createHash('sha256')
        .update(config.api + '\n' + token)
        .digest('hex');
    const waiting = starting.get(key) ?? new Set<Promise<void>>();
    const ready = Promise.withResolvers<void>();
    waiting.add(ready.promise);
    starting.set(key, waiting);
    const release = () => {
        kit.signal.removeEventListener('abort', release);
        if (!waiting.delete(ready.promise)) return;
        if (!waiting.size) starting.delete(key);
        ready.resolve();
    };
    kit.signal.addEventListener('abort', release, { once: true });
    try {
        kit.signal.throwIfAborted();
        const [data, saved, time] = await Promise.all([
            initialize(),
            kit.memo.get('offset'),
            kit.memo.get('offset-time'),
        ]);
        return {
            data,
            poll: (receive: Subscriber['accept']) => {
                release();
                return subscribe(
                    key,
                    config,
                    kit,
                    kind,
                    receive,
                    Number(saved ?? 0),
                    Number(time ?? 0),
                );
            },
        };
    } catch (e) {
        release();
        throw e;
    }
}

async function subscribe(
    key: string,
    config: Configuration,
    kit: Pick<Kit, 'signal' | 'memo'>,
    kind: Subscriber['kind'],
    receive: Subscriber['accept'],
    last: number,
    updated: number,
) {
    if (kit.signal.aborted) return;
    const existing = sessions.get(key);
    const session: Session = existing ?? { subscribers: new Set() };
    const subscribed = groups(session);
    const closed = new Promise<void>((resolve, reject) => {
        const abort = () => stop();
        function stop(error?: Error) {
            kit.signal.removeEventListener('abort', abort);
            const watching = groups(session);
            session.subscribers.delete(sub);
            if (!session.subscribers.size) {
                if (sessions.get(key) === session) sessions.delete(key);
                session.controller?.abort();
            } else if (watching !== groups(session)) session.controller?.abort();
            if (error) reject(error);
            else resolve();
        }
        const sub: Subscriber = {
            kind,
            stop,
            async accept(update) {
                if (
                    kit.signal.aborted ||
                    (update.update_id <= last && Date.now() - updated < week - 60_000)
                )
                    return;
                await receive(update);
                if (kit.signal.aborted) return;
                last = update.update_id;
                updated = Date.now();
                await kit.memo.set('offset', String(last));
                await kit.memo.set('offset-time', String(updated));
            },
        };
        session.subscribers.add(sub);
        kit.signal.addEventListener('abort', abort, { once: true });
    });
    if (!existing) {
        sessions.set(key, session);
        void listen(key, config, session).catch((e: unknown) => {
            for (const sub of session.subscribers)
                sub.stop(e instanceof Error ? e : new Error('Telegram disconnected.'));
        });
    } else if (subscribed !== groups(session)) session.controller?.abort();
    return closed;
}
