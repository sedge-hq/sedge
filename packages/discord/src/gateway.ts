/**
 * Discord's Gateway, the WebSocket its events come over: say hello, keep the heartbeat, identify
 * (or resume a session cut short, so what happened meanwhile is replayed), and reconnect when
 * Discord asks or the connection drops. Only codes that say reconnecting can't help end it.
 */

/** DIRECT_MESSAGES: messages in DMs, their text included (no privileged intent needed). */
export const INTENTS = 1 << 12;

/** Close codes after which reconnecting won't help, and what they mean. */
const FATAL: Record<number, string> = {
    4004: 'Discord refused the bot token',
    4010: 'Discord refused the shard',
    4011: 'Discord wants this bot sharded',
    4012: 'Discord refused the API version',
    4013: 'Discord refused the intents',
    4014: 'Discord refused the intents: turn them on in the Developer Portal',
};
/** Close codes after which the session is gone: identify again. */
const FRESH = new Set([4007, 4009]);

export interface GatewayOptions {
    readonly token: string;
    /** Where to connect when there's no session to resume (GET /gateway/bot). */
    readonly url: () => Promise<string>;
    readonly signal: AbortSignal;
    /** Each event, in order; the next waits for it. */
    readonly dispatch: (type: string, data: unknown) => Promise<void>;
    readonly intents?: number;
    /** A live signal keeps polling while its notification socket reconnects. */
    readonly disconnected?: () => void;
    /** Before reconnecting: how long after the n-th failure in a row. */
    readonly backoff?: (failures: number) => number;
}

interface Outcome {
    /** The session started or resumed: the connection worked. */
    readonly ready: boolean;
    readonly code?: number;
}

const delay = (failures: number) => Math.min(500 * 2 ** failures, 30_000);

const pause = (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve) => {
        if (signal.aborted) return resolve();
        const finish = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', finish);
            resolve();
        };
        const timer = setTimeout(finish, ms);
        signal.addEventListener('abort', finish, { once: true });
    });

// A bot can serve both a private chat and several public watches. Discord limits new
// Identifies to one per five seconds per bucket. Resuming doesn't need a slot.
const identified = new Map<string, number>();

async function identifySlot(url: string, token: string, signal: AbortSignal) {
    const key = new Bun.CryptoHasher('sha256').update(url).update(token).digest('hex');
    while (!signal.aborted) {
        const now = Date.now();
        const remaining = (identified.get(key) ?? 0) - now;
        if (remaining <= 0) {
            identified.set(key, now + 5_100);
            setTimeout(() => {
                if ((identified.get(key) ?? 0) <= Date.now()) identified.delete(key);
            }, 5_150).unref();
            return;
        }
        await pause(remaining, signal);
    }
}

/** Listens until `signal` aborts; throws when Discord won't take the bot, or can't be reached. */
export const runGateway = async (options: GatewayOptions): Promise<void> => {
    const { token, signal } = options;
    const backoff = options.backoff ?? delay;
    let session: { id: string; url: string } | undefined;
    let seq: number | null = null;
    let address: string | undefined;
    let failures = 0;

    const connect = (url: string) =>
        new Promise<Outcome>((resolve) => {
            const target = new URL(url);
            target.searchParams.set('v', '10');
            target.searchParams.set('encoding', 'json');
            const socket = new WebSocket(target.href);
            let ready = false;
            let acked = true;
            let first: ReturnType<typeof setTimeout> | undefined;
            let beating: ReturnType<typeof setInterval> | undefined;
            let queue = Promise.resolve();
            let done = false;
            const send = (op: number, d: unknown) => {
                if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ op, d }));
            };
            const beat = () => {
                // No answer to the last heartbeat: the connection is dead even if it looks open.
                // A code other than 1000 keeps the session, to resume.
                if (!acked) return socket.close(4000, 'no heartbeat ack');
                acked = false;
                send(1, seq);
            };
            const finish = (code?: number) => {
                if (done) return;
                done = true;
                clearTimeout(first);
                clearInterval(beating);
                signal.removeEventListener('abort', stop);
                // What was received is handled before reconnecting.
                void queue.then(() => resolve({ ready, ...(code !== undefined ? { code } : {}) }));
            };
            const stop = () => {
                socket.close(1000);
                finish();
            };
            signal.addEventListener('abort', stop, { once: true });
            socket.addEventListener('message', (event) => {
                if (done) return;
                let payload: { op?: unknown; d?: unknown; s?: unknown; t?: unknown };
                try {
                    payload = JSON.parse(String(event.data)) as typeof payload;
                } catch {
                    return;
                }
                if (typeof payload.s === 'number') seq = payload.s;
                const d = payload.d as Record<string, unknown> | null | undefined;
                switch (payload.op) {
                    case 10: {
                        // Hello: start the heartbeat, then identify, or resume the session.
                        const interval = Number(d?.heartbeat_interval) || 41_250;
                        first = setTimeout(() => {
                            beat();
                            beating = setInterval(beat, interval);
                        }, interval * Math.random());
                        if (session) send(6, { token, session_id: session.id, seq });
                        else
                            send(2, {
                                token,
                                intents: options.intents ?? INTENTS,
                                properties: {
                                    os: process.platform,
                                    browser: 'sedge',
                                    device: 'sedge',
                                },
                            });
                        return;
                    }
                    case 11:
                        acked = true;
                        return;
                    case 1:
                        send(1, seq);
                        return;
                    case 7:
                        // Discord asks to reconnect and resume.
                        socket.close(4000, 'reconnect');
                        return;
                    case 9:
                        // Invalid session: resumable only when Discord says so.
                        if (d !== (true as unknown)) {
                            session = undefined;
                            seq = null;
                        }
                        socket.close(4000, 'invalid session');
                        return;
                    case 0: {
                        const type = typeof payload.t === 'string' ? payload.t : '';
                        if (type === 'READY') {
                            const id = d?.session_id;
                            const resumeUrl = d?.resume_gateway_url;
                            if (typeof id === 'string' && typeof resumeUrl === 'string')
                                session = { id, url: resumeUrl };
                            ready = true;
                        }
                        if (type === 'RESUMED') ready = true;
                        queue = queue.then(() =>
                            options.dispatch(type, payload.d).catch(() => undefined),
                        );
                        return;
                    }
                }
            });
            socket.addEventListener('close', (event) => finish(event.code));
            socket.addEventListener('error', () => {
                if (socket.readyState !== WebSocket.OPEN) finish();
            });
        });

    while (!signal.aborted) {
        let url = session?.url;
        if (!url) url = address ??= await options.url();
        if (!session) await identifySlot(url, token, signal);
        if (signal.aborted) return;
        const { ready, code } = await connect(url);
        options.disconnected?.();
        if (signal.aborted) return;
        if (code !== undefined && FATAL[code]) throw new Error(`${FATAL[code]} (${code})`);
        if (code !== undefined && FRESH.has(code)) {
            session = undefined;
            seq = null;
        }
        failures = ready ? 0 : failures + 1;
        if (failures >= 6) throw new Error("couldn't reach Discord's gateway");
        // The address may have moved: ask again after a failure, and start over after a few.
        if (!ready) address = undefined;
        if (failures >= 3) {
            session = undefined;
            seq = null;
        }
        await pause(backoff(failures), signal);
    }
};
