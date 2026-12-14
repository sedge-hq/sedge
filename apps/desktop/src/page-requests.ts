// The agent can ask about a page while its native web view is opening. Reads can wait for
// the first snapshot. Never queue a click or a keystroke to run on a page the user hasn't seen.
type Request = { kind: 'agent'; id: number; op: string; input: unknown };
type Reply = { value?: unknown; error?: string };

export function pageRequests(name: string, post: (message: Request) => void) {
    let next = 0;
    let ready = false;
    const pending = new Map<
        number,
        {
            unsent: Request | undefined;
            finish: (reply: Reply) => void;
        }
    >();
    const answer = (id: number, reply: Reply) => {
        const request = pending.get(id);
        if (!request || request.unsent) return;
        request.finish(reply);
    };
    return {
        ask: (op: string, input: unknown) =>
            new Promise<unknown>((resolve, reject) => {
                if (!ready && !['check', 'snapshot', 'query'].includes(op))
                    return reject(new Error(`${name} is still loading.`));
                const message: Request = { kind: 'agent', id: ++next, op, input };
                const { id } = message;
                const timer = setTimeout(() => {
                    pending.delete(id);
                    reject(new Error(`${name}'s page didn't answer.`));
                }, 30_000);
                pending.set(id, {
                    unsent: ready ? undefined : message,
                    finish: (reply) => {
                        clearTimeout(timer);
                        pending.delete(id);
                        if (reply.error !== undefined) reject(new Error(reply.error));
                        else resolve(reply.value);
                    },
                });
                if (ready) post(message);
            }),
        opened: () => {
            if (ready) return;
            ready = true;
            for (const request of pending.values()) {
                const message = request.unsent;
                if (!message) continue;
                request.unsent = undefined;
                post(message);
            }
        },
        answer,
        // An in-flight interaction belongs to the document it was sent to.
        reload: () => {
            ready = false;
            for (const request of pending.values())
                if (!request.unsent) request.finish({ error: `${name} was reloaded.` });
        },
        close: (error = `${name} was closed.`) => {
            ready = false;
            for (const request of pending.values()) request.finish({ error });
        },
    };
}
