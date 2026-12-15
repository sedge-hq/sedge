import { isIPv4 } from 'node:net';
import { field } from './index';

/** Settings for an opt-in, local-only device receiver. Never bind every interface. */
export const receiverFields = (port: number) => ({
    host: field.optional(
        field.text(
            'Listen on this computer only by default. To receive from another device, enter this computer’s private IPv4 address on a trusted network. Traffic is unencrypted.',
        ),
    ),
    port: field.optional(field.number('Listening port. Defaults to ' + port + '.')),
    senders: field.optional(
        field.list(
            'Private IPv4 addresses of devices allowed to send. Required for a network listener.',
        ),
    ),
});

export const privateV4 = (address: string) =>
    isIPv4(address) && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2[0-9]|3[01])\.)/.test(address);
export const receiver = (
    settings: {
        readonly host?: string | undefined;
        readonly port?: number | undefined;
        readonly senders?: readonly string[] | undefined;
    },
    defaultPort: number,
) => {
    const host = settings.host?.trim() || '127.0.0.1';
    const port = settings.port ?? defaultPort;
    if (!Number.isInteger(port) || port < 1 || port > 65535)
        throw new Error('Choose a listening port from 1 to 65535.');
    const local = host === '127.0.0.1';
    if (!local && !privateV4(host))
        throw new Error(
            'Enter this computer’s private IPv4 address or use 127.0.0.1 for local access.',
        );
    const allowed = new Set(settings.senders?.map((s) => s.trim()).filter(Boolean));
    if (!local && (!allowed.size || [...allowed].some((a) => !privateV4(a))))
        throw new Error('List the private IPv4 addresses of the devices allowed to send.');
    return {
        host,
        port,
        accepts: (ip: string | undefined) => {
            const sender = ip?.replace(/^::ffff:/i, '') ?? '';
            return local ? sender === host : allowed.has(sender);
        },
    };
};

/** Bridge a callback-based receiver to a signal. Apply backpressure. Let senders retry if full or stopped. */
export const deliveries = <A>(signal: AbortSignal, capacity = 8) => {
    type Pending = { item: A; done: (accepted: boolean) => void };
    const incoming: Pending[] = [];
    let wake: (() => void) | undefined;
    let error: Error | undefined;
    let closed = false;
    const stop = () => {
        closed = true;
        for (const { done } of incoming.splice(0)) done(false);
        wake?.();
    };
    signal.addEventListener('abort', stop, { once: true });
    return {
        offer: (item: A) =>
            new Promise<boolean>((done) => {
                if (signal.aborted || closed || incoming.length >= capacity) return done(false);
                incoming.push({ item, done });
                wake?.();
            }),
        fail: (reason: Error) => {
            error = reason;
            stop();
        },
        async *[Symbol.asyncIterator](): AsyncGenerator<A> {
            try {
                while (!closed && !signal.aborted) {
                    const next = incoming[0];
                    if (next) {
                        yield next.item;
                        incoming.shift()?.done(true);
                    } else {
                        await new Promise<void>((resolve) => {
                            wake = resolve;
                        });
                        wake = undefined;
                    }
                }
                if (error) throw error;
            } finally {
                stop();
                signal.removeEventListener('abort', stop);
            }
        },
    };
};
