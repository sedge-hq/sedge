import type { ChannelKit, Connection, Happening, Kit, Reply } from '@sedge-hq/kit';

/** A connector reads one specific room, or only the bot's one-to-one messages. */
export type Post = { id: string; sender: string; text: string; topic?: string; reply?: string };
export type Page = { next: string; posts: Post[]; more?: boolean };
export interface Reader {
    label: string;
    read: (after?: string) => Promise<Page>;
    delay: number;
}
export interface Direct extends Reader {
    send: (user: string, text: string) => Promise<string>;
}

export function chatServer(server: string) {
    if (!URL.canParse(server.trim()))
        throw new Error('Enter your server address, including https://.');
    const base = new URL(server.trim());
    const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname);
    if (
        base.username ||
        base.password ||
        base.search ||
        base.hash ||
        (base.protocol !== 'https:' && !(base.protocol === 'http:' && loopback))
    )
        throw new Error('Use the HTTPS server address by itself, without a token or password.');
    return base;
}

export const client = (
    server: string,
    auth: string | Record<string, string>,
    kit: Pick<Kit, 'signal'>,
) => {
    const base = chatServer(server);
    return async <T>(path: string, init?: RequestInit) => {
        const headers = new Headers(init?.headers);
        if (typeof auth === 'string') headers.set('authorization', auth);
        else for (const [key, value] of Object.entries(auth)) headers.set(key, value);
        headers.set('accept', 'application/json');
        const response = await fetch(base.href.replace(/\/$/, '') + path, {
            ...init,
            headers,
            redirect: 'error',
            signal: AbortSignal.any([kit.signal, AbortSignal.timeout(45_000)]),
        });
        if (!response.ok) {
            void response.body?.cancel();
            const hint =
                response.status === 401
                    ? 'Check your bot credentials.'
                    : response.status === 403
                      ? 'Give the bot access to this conversation.'
                      : response.status === 404
                        ? 'Check the server and conversation.'
                        : response.status === 429
                          ? 'Too many requests. Sedge will retry.'
                          : 'Check the server address.';
            throw new Error(base.host + ' (' + response.status + '). ' + hint);
        }
        return (await response.json()) as T;
    };
};

export const json = (body: unknown, method = 'POST') => ({
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
});

/** Finish recording the starting position before a pairing code can be shown. */
async function start(reader: Reader, kit: Kit) {
    let cursor = await kit.memo.get('cursor');
    if (cursor === undefined) {
        cursor = (await reader.read()).next;
        if (!cursor) throw new Error('Could not find a starting point for this conversation.');
        if (!kit.signal.aborted) await kit.memo.set('cursor', cursor);
    }
    return cursor;
}

async function* posts(reader: Reader, kit: Kit, cursor: string) {
    while (!kit.signal.aborted) {
        const page = await reader.read(cursor);
        if (!page.next) throw new Error('The server did not return a position for new messages.');
        for (const post of page.posts) {
            if (kit.signal.aborted) return;
            if (post.text.trim()) yield post;
        }
        if (kit.signal.aborted) return;
        // Commit a page only after the daemon accepted each message. Message IDs cover a replay.
        if (cursor !== page.next) {
            await kit.memo.set('cursor', page.next);
            cursor = page.next;
            if (page.more) continue;
        }
        await kit.sleep(reader.delay);
    }
}

export async function* watchRoom(reader: Reader, kit: Kit): AsyncGenerator<Happening> {
    const cursor = await start(reader, kit);
    kit.status('Watching ' + reader.label);
    for await (const p of posts(reader, kit, cursor)) {
        if (/^\s*pair\s+\S+\s*$/i.test(p.text)) continue;
        const text = p.text.slice(0, 12000);
        yield {
            text: reader.label + (p.topic ? ' · ' + p.topic : '') + ' — ' + text,
            key: p.id,
            details: {
                room: reader.label,
                sender: p.sender,
                text,
                id: p.id,
                ...(p.topic ? { topic: p.topic } : {}),
            },
        };
    }
}

type Question = { id: string; user: string; values: string[] };
const load = <T>(s: string | undefined): T[] => (s ? (JSON.parse(s) as T[]) : []);
const prompt = (reply: Reply, id: string) =>
    [
        reply.text,
        ...(reply.choices?.map((c, index) => c.label + ' — reply ' + id + ' ' + (index + 1)) ?? []),
        ...(reply.files?.length ? ['Attachments are available in Sedge on your computer.'] : []),
    ].join('\n');

/** Only paired senders reach the owner chat. A response identifies both a question and a choice. */
export async function directChat(remote: Direct, kit: ChannelKit): Promise<Connection> {
    const cursor = await start(remote, kit);
    const paired = new Set(load<string>(await kit.memo.get('paired')));
    let home = await kit.memo.get('home');
    const questions = load<Question>(await kit.memo.get('questions'));
    const save = () => kit.memo.set('questions', JSON.stringify(questions));
    const status = () =>
        kit.status(remote.label + (paired.size ? ' · paired' : ' · waiting for your pairing code'));
    status();
    const receive = async ({ sender: from, text, id: key, reply }: Post) => {
        const pair = /^\s*pair\s+(\S+)\s*$/i.exec(text);
        if (pair) {
            if (!paired.has(from) && (await kit.claim(pair[1]!, from))) {
                paired.add(from);
                await kit.memo.set('paired', JSON.stringify([...paired]));
                home = from;
                await kit.memo.set('home', home);
                status();
                await remote.send(from, 'Paired. You can now talk to Sedge here.');
            }
            return;
        }
        if (!paired.has(from)) return;
        if (home !== from) {
            home = from;
            await kit.memo.set('home', home);
        }
        const choice = /^\s*([A-F0-9]{6})\s+(\d+)\s*$/i.exec(text);
        if (choice) {
            const index = questions.findIndex(
                (q) => q.id === choice[1]!.toUpperCase() && q.user === from,
            );
            const value = questions[index]?.values[Number(choice[2]) - 1];
            if (value === undefined) return;
            await kit.receive({ type: 'picked', value, from, key });
            questions.splice(index, 1);
            await save();
            return;
        }
        await kit.receive({
            type: 'message',
            from,
            key,
            text,
            ...(reply ? { repliedTo: { id: reply } } : {}),
        });
    };
    return {
        invite: (code) => 'In ' + remote.label + ', send this private message: pair ' + code,
        listen: async () => {
            for await (const post of posts(remote, kit, cursor)) await receive(post);
        },
        deliver: async (reply, to) => {
            const recipient = to ?? home;
            if (!recipient || !paired.has(recipient))
                throw new Error('Pair this private chat before sending a reply.');
            const id = crypto.randomUUID().slice(0, 6).toUpperCase();
            if (reply.choices?.length) {
                questions.push({ id, user: recipient, values: reply.choices.map((c) => c.value) });
                if (questions.length > 50) questions.shift();
                await save();
            }
            const message = Array.from(prompt(reply, id));
            const ids: string[] = [];
            for (let i = 0; i < message.length; i += 3000) {
                ids.push(await remote.send(recipient, message.slice(i, i + 3000).join('')));
            }
            return ids;
        },
    };
}
