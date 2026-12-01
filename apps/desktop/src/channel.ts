// The app as a sedge channel (channel/desktop.ts, running in the daemon): approval requests
// arrive here with approve/deny choices, and a pick goes back the way a Telegram button press
// does, so `approvals.decide` runs in the daemon and the agent is woken with the answer.
import { signal } from 'nsh';

export type Choice = { label: string; value: string };
export type Reply = { id: string; text: string; choices: Choice[]; at: number; picked?: string };

export class Channel {
    readonly status = signal<'connecting' | 'paired' | 'unpaired' | 'offline'>('connecting');
    readonly replies = signal<Reply[]>([]);
    readonly working = signal(false);
    private socket: WebSocket | null = null;

    constructor(
        private readonly url: string | null,
        private readonly invite: string | null,
    ) {}

    start() {
        // A release has no app channel: approvals come through the daemon (not wired yet).
        if (!this.url) return;
        const socket = new WebSocket(this.url);
        this.socket = socket;
        socket.onmessage = (event) => {
            const message = JSON.parse(typeof event.data === 'string' ? event.data : '') as {
                type: string;
                paired?: boolean;
                ok?: boolean;
                id?: string;
                text?: string;
                choices?: Choice[];
            };
            if (message.type === 'hello') {
                if (message.paired) this.status.set('paired');
                else if (this.invite)
                    socket.send(JSON.stringify({ type: 'pair', code: this.invite }));
                else this.status.set('unpaired');
            } else if (message.type === 'paired') {
                this.status.set(message.ok ? 'paired' : 'unpaired');
            } else if (message.type === 'working') {
                this.working.set(true);
            } else if (message.type === 'reply') {
                this.working.set(false);
                this.replies.set([
                    ...this.replies(),
                    {
                        id: message.id!,
                        text: message.text ?? '',
                        choices: message.choices ?? [],
                        at: Date.now(),
                    },
                ]);
            }
        };
        socket.addEventListener('close', () => {
            this.status.set('offline');
            setTimeout(() => this.start(), 3000);
        });
    }

    /** The approval requests nobody answered yet. */
    pending() {
        return this.replies().filter(
            (r) => !r.picked && r.choices.some((c) => /^(approve|deny):/.test(c.value)),
        );
    }

    pick(reply: Reply, value: string) {
        this.socket?.send(JSON.stringify({ type: 'pick', value }));
        this.replies.set(
            this.replies().map((r) => (r.id === reply.id ? { ...r, picked: value } : r)),
        );
    }

    say(text: string) {
        this.socket?.send(JSON.stringify({ type: 'message', text }));
    }
}
