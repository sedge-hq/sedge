// The daemon's Effect RPC, spoken directly: NDJSON over the Unix socket, through the app's own
// Rust (`Lines`, ext/sedge-native). No bridge process. The wire format is Effect RPC's:
//   -> {"_tag":"Request","id":"1","tag":"Hello","payload":null,"headers":[]}
//   <- {"_tag":"Exit","requestId":"1","exit":{"_tag":"Success","value":{…}}}
//   <- {"_tag":"Chunk","requestId":"2","values":[…]}   (streams; answered with an Ack)
import { signal } from 'nsh';
import { Lines } from 'sedge-native';

/** What went wrong with a call, in the daemon's own words. */
export const messageOf = (e: unknown) =>
    (
        /"message":"((?:[^"\\]|\\.)*)"/.exec(String(e))?.[1] ?? String(e).replace(/^Error: /, '')
    ).replace(/\\"/g, '"');

export type Status = 'connecting' | 'connected' | 'offline';

type Pending = {
    resolve: (value: unknown) => void;
    reject: (error: Error) => void;
    onChunk?: (values: unknown[]) => void;
};

type Exit = {
    _tag: 'Success' | 'Failure';
    value?: unknown;
    cause?: Array<{ _tag: string; error?: unknown; defect?: unknown }>;
};

type FromServer = {
    _tag: string;
    requestId?: string;
    values?: unknown[];
    exit?: Exit;
    defect?: unknown;
};

export class Daemon {
    readonly status = signal<Status>('connecting');
    readonly error = signal<string | null>(null);
    private handle: number | null = null;
    private nextId = 1;
    private pending = new Map<string, Pending>();
    private listeners: Array<() => void> = [];

    constructor(private readonly socketPath: string) {}

    /** Called after every (re)connect: subscriptions start their streams again here. */
    onConnect(listener: () => void) {
        this.listeners.push(listener);
    }

    async start() {
        let lastError = '';
        for (;;) {
            this.status.set('connecting');
            try {
                const handle = await Lines.open(this.socketPath);
                this.handle = handle;
                this.status.set('connected');
                this.error.set(null);
                lastError = '';
                console.log(`daemon: connected on ${this.socketPath}`);
                for (const listener of this.listeners) listener();
                this.checkAnswering(handle);
                await this.readLoop(handle);
                console.log('daemon: disconnected');
            } catch (error) {
                this.error.set(String(error));
                // Once per kind of failure: it retries every 2 seconds.
                if (String(error) !== lastError)
                    console.log(`daemon: not reachable yet: ${(lastError = String(error))}`);
            }
            this.handle = null;
            this.status.set('offline');
            for (const [, p] of this.pending) p.reject(new Error('the daemon went away'));
            this.pending.clear();
            await new Promise((r) => setTimeout(r, 2000));
        }
    }

    /**
     * A request a few seconds in, while a read waits: its answer in the log says requests still
     * go out after connecting (on Windows they once waited on the read, and the app froze), and
     * scripts/smoke.ts waits for it.
     */
    private checkAnswering(handle: number) {
        const connected = Date.now();
        setTimeout(() => {
            if (this.handle !== handle) return;
            const sent = Date.now();
            this.call('Hello').then(
                () =>
                    console.log(
                        `daemon: answering (Hello in ${Date.now() - sent} ms, ${Math.round((sent - connected) / 1000)} s after connecting)`,
                    ),
                (error) => console.warn(`daemon: Hello failed: ${String(error)}`),
            );
        }, 5000);
    }

    private async readLoop(handle: number) {
        for (;;) {
            const line = await Lines.readLine(handle);
            if (line === null) return;
            if (!line) continue;
            let message: FromServer;
            try {
                message = JSON.parse(line) as FromServer;
            } catch {
                continue;
            }
            this.dispatch(handle, message);
        }
    }

    private dispatch(handle: number, message: FromServer) {
        const id = message.requestId === undefined ? undefined : String(message.requestId);
        const p = id === undefined ? undefined : this.pending.get(id);
        switch (message._tag) {
            case 'Chunk':
                p?.onChunk?.(message.values ?? []);
                Lines.write(handle, JSON.stringify({ _tag: 'Ack', requestId: id }));
                return;
            case 'Exit': {
                if (!p || id === undefined) return;
                this.pending.delete(id);
                const exit = message.exit!;
                if (exit._tag === 'Success') p.resolve(exit.value);
                else {
                    const first = exit.cause?.[0];
                    p.reject(
                        new Error(JSON.stringify(first?.error ?? first?.defect ?? exit.cause)),
                    );
                }
                return;
            }
            case 'Defect':
                this.error.set(JSON.stringify(message.defect));
                return;
        }
    }

    /** One request; the success value, or a rejection with the failure. */
    call<A>(tag: string, payload: unknown = null, onStart?: (id: string) => void): Promise<A> {
        return this.send(tag, payload, undefined, onStart) as Promise<A>;
    }

    /** A streaming request: `onChunk` gets each batch of values until it ends. `onStart` gets its id, to stop it. */
    stream<A>(
        tag: string,
        payload: unknown,
        onChunk: (values: A[]) => void,
        onStart?: (id: string) => void,
    ): Promise<void> {
        return this.send(tag, payload, onChunk as (values: unknown[]) => void, onStart).then(
            () => undefined,
        );
    }

    /** Stops a streaming request (closing it, as Effect RPC's client does). */
    interrupt(id: string) {
        if (this.handle === null) return;
        try {
            Lines.write(this.handle, JSON.stringify({ _tag: 'Interrupt', requestId: id }));
        } catch {
            // Gone already.
        }
    }

    private send(
        tag: string,
        payload: unknown,
        onChunk?: (values: unknown[]) => void,
        onStart?: (id: string) => void,
    ) {
        const handle = this.handle;
        if (handle === null) return Promise.reject(new Error('not connected'));
        const id = String(this.nextId++);
        onStart?.(id);
        return new Promise<unknown>((resolve, reject) => {
            this.pending.set(id, { resolve, reject, onChunk });
            try {
                Lines.write(
                    handle,
                    JSON.stringify({ _tag: 'Request', id, tag, payload, headers: [] }),
                );
            } catch (error) {
                this.pending.delete(id);
                reject(new Error(String(error)));
            }
        });
    }
}

// What the screens read, as the protocol (packages/protocol/src/index.ts) encodes it.
export type AgentInfo = {
    name: string;
    purpose: string;
    running: boolean;
    pending: number;
    connections: string[];
};
export type InboxEntry = {
    id: string;
    thread: string;
    source: string;
    prompt: string;
    status: string;
    createdAt: number;
    finishedAt: number | null;
    error: string | null;
    result?: string | null;
    label?: string | null;
};
export type OutboxEntry = {
    alert?: string;
    alertSummary?: string;
    attempts?: number;
    id: string;
    thread: string;
    kind: string;
    text: string;
    status: string;
    createdAt: number;
};
export type ConnectionInfo = {
    name: string;
    kind: string;
    type: string;
    status: string;
    running: boolean;
};
export type DaemonStatus = {
    info: { version: string; pid: number; home: string };
    running: string[];
    pending: number;
    timers: number;
};
export type Completion = {
    itemId: string;
    source: string;
    prompt: string;
    ok: boolean;
    text: string;
};
