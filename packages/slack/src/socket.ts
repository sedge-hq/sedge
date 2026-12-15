import { createHash } from 'node:crypto';
import { makeSlack } from './api';
import type { Envelope } from './slack';

interface Subscriber {
    receive: (message: Envelope) => Promise<void>;
    end: (error?: Error) => void;
    status: (text: string) => void;
}
type Session = { controller: AbortController; subscribers: Set<Subscriber>; online?: boolean };
const sessions = new Map<string, Session>();

/**
 * Slack distributes events across an app's open sockets. Opening one per trigger could send a
 * private message only to a watcher, or a reaction only to the DM handler. Share one transport
 * per Slack app token, but keep each subscription, channel filter and pairing independent.
 */
export function listen(
    api: string,
    token: string,
    kit: { signal: AbortSignal; status: (text: string) => void },
    receive: Subscriber['receive'],
) {
    if (kit.signal.aborted) return Promise.resolve();
    const key = createHash('sha256')
        .update(api.replace(/\/+$/, '') + '\n' + token)
        .digest('hex');
    const existing = sessions.get(key);
    const session: Session = existing ?? {
        controller: new AbortController(),
        subscribers: new Set(),
    };
    const listening = new Promise<void>((resolve, reject) => {
        const stop = () => end();
        function end(error?: Error) {
            kit.signal.removeEventListener('abort', stop);
            session.subscribers.delete(subscriber);
            if (!session.subscribers.size) {
                if (sessions.get(key) === session) sessions.delete(key);
                session.controller.abort();
            }
            if (error) reject(error);
            else resolve();
        }
        const subscriber = { receive, end, status: kit.status };
        kit.signal.addEventListener('abort', stop, { once: true });
        session.subscribers.add(subscriber);
        if (session.online) void receive({ type: 'hello' }).catch(() => undefined);
    });
    if (!existing) {
        sessions.set(key, session);
        void connect(api, token, session).catch((error: unknown) => {
            for (const subscriber of session.subscribers)
                subscriber.end(
                    error instanceof Error ? error : new Error('Slack connection failed'),
                );
        });
    }
    return listening;
}

async function connect(api: string, token: string, session: Session) {
    const { signal } = session.controller;
    const { url } = await makeSlack(api, signal).call<{ url: string }>(
        'apps.connections.open',
        token,
    );
    if (signal.aborted) return;
    await new Promise<void>((resolve, reject) => {
        const socket = new WebSocket(url);
        let done = false;
        const close = () => {
            if (done) return;
            done = true;
            signal.removeEventListener('abort', close);
            socket.close();
            if (signal.aborted) resolve();
            else reject(new Error('Slack closed the connection'));
        };
        signal.addEventListener('abort', close, { once: true });
        socket.addEventListener('error', close);
        socket.addEventListener('close', close);
        socket.addEventListener('message', (message) => {
            if (done) return;
            let envelope: Envelope;
            try {
                envelope = JSON.parse(String(message.data)) as Envelope;
                if (!envelope || typeof envelope.type !== 'string') return;
                if (envelope.envelope_id)
                    socket.send(JSON.stringify({ envelope_id: envelope.envelope_id }));
            } catch {
                return;
            }
            if (envelope.type === 'disconnect') return close();
            if (envelope.type === 'hello') session.online = true;
            for (const sub of session.subscribers) {
                void sub
                    .receive(envelope)
                    .catch(() => sub.status('Couldn’t process a Slack event.'));
            }
        });
    });
}
