import { defineChannel, field, secret, type Kit } from '@sedge-hq/kit';
import { chatServer, client, directChat, json, type Direct, type Post } from './chat';

export const rocketSettings = {
    server: field.text(
        'Your Rocket.Chat server, version 8.9 or later, like https://chat.example.com.',
    ),
    userId: field.text('The user ID of your dedicated bot. This is different from its username.'),
    token: secret('The bot’s personal access token from My Account → Personal Access Tokens.'),
};

interface Person {
    _id: string;
    username: string;
    roles?: string[];
}
interface Room {
    _id: string;
    t: string;
    encrypted?: boolean;
    usersCount?: number;
    usernames?: string[];
    uids?: string[];
}
interface Message {
    _id: string;
    rid: string;
    u: Person;
    msg?: string;
    ts: string;
    t?: string;
    tmid?: string;
}
type Selected = { user: string } | { channel: string };
type Source = { server: string; userId: string } & Selected;

export function validateRocket(s: Source) {
    chatServer(s.server);
    if (!/^[\w.-]+$/.test(s.userId.trim())) throw new Error('Enter the bot’s user ID.');
    const valid =
        'user' in s
            ? /^@?[^@\s,/?#]+$/.test(s.user.trim())
            : /^#?[^@#\s,/?]+$/.test(s.channel.trim());
    if (!valid) throw new Error('Use one username or channel name from this workspace.');
}

interface Cursor {
    room: string;
    time: number;
    ids: string[];
}
interface History {
    messages: Message[];
    cursor: { previous: string | null };
}
/** Rocket.Chat 8.9+ pages newest first. Follow the server's own older-page cursors
 * until reaching the saved time. Keep all IDs there to handle messages with the same timestamp. */
async function history(
    request: ReturnType<typeof client>,
    room: string,
    bot: string,
    peer: string | undefined,
    after?: string,
) {
    const start: Cursor = after ? JSON.parse(after) : { room, time: 0, ids: [] };
    if (start.room !== room)
        throw new Error('This room has changed. Make a new Rocket.Chat connection.');
    const query = new URLSearchParams({ roomId: room, count: '100' });
    const seen = new Set(start.ids);
    const posts: Post[] = [];
    const next: Cursor = { room, time: start.time, ids: [...start.ids] };
    for (let pages = 0; ; pages++) {
        if (pages >= 100)
            throw new Error('Too many messages to catch up. Reconnect to start from the latest.');
        const data = await request<History>('/api/v1/rooms.history?' + query);
        if (!Array.isArray(data?.messages) || !data.cursor)
            throw new Error('Room history needs Rocket.Chat 8.9 or later.');
        let oldest = Number.POSITIVE_INFINITY;
        for (const m of data.messages) {
            const at = Date.parse(m.ts);
            if (m.rid !== room || !m._id || !Number.isFinite(at)) continue;
            oldest = Math.min(oldest, at);
            if (at < start.time || seen.has(m._id)) continue;
            seen.add(m._id);
            if (at > next.time) {
                next.time = at;
                next.ids = [];
            }
            if (at === next.time) next.ids.push(m._id);
            if (m.t === 'e2e')
                throw new Error('Encrypted Rocket.Chat conversations aren’t supported.');
            if (
                !after ||
                m.t ||
                !m.msg?.trim() ||
                !m.u?._id ||
                m.u._id === bot ||
                (peer && m.u._id !== peer)
            )
                continue;
            posts.push({
                id: m._id,
                sender: m.u._id,
                text: m.msg,
                ...(m.tmid ? { reply: m.tmid } : {}),
            });
        }
        const previous = data.cursor.previous;
        if (!after || oldest <= start.time || !previous || !data.messages.length) break;
        if (previous === query.get('previous'))
            throw new Error('Rocket.Chat could not read the next page.');
        query.set('previous', previous);
    }
    return { next: JSON.stringify(next), posts: posts.reverse() };
}

export async function rocketChat(s: Source & { token: string }, kit: Kit): Promise<Direct> {
    const request = client(
        s.server,
        { 'X-Auth-Token': s.token.trim(), 'X-User-Id': s.userId.trim() },
        kit,
    );
    const me = await request<Person>('/api/v1/me');
    if (!me._id || me._id !== s.userId.trim() || !me.roles?.includes('bot'))
        throw new Error('Use the ID and token of a dedicated Rocket.Chat bot.');
    let room: string;
    let peer: Person | undefined;
    let label: string;
    if ('channel' in s) {
        const name = s.channel.trim().replace(/^#/, '');
        const { channel } = await request<{ channel: Room & { name: string } }>(
            '/api/v1/channels.info?roomName=' + encodeURIComponent(name),
        );
        if (!channel?._id || channel.t !== 'c' || channel.name !== name || channel.encrypted)
            throw new Error('Choose a public Rocket.Chat channel the bot can read.');
        room = channel._id;
        label = '#' + name;
    } else {
        const username = s.user.trim().replace(/^@/, '');
        const { user } = await request<{ user: Person }>(
            '/api/v1/users.info?username=' + encodeURIComponent(username),
        );
        if (
            !user?._id ||
            user._id === me._id ||
            user.username !== username ||
            user.roles?.includes('bot')
        )
            throw new Error('Choose your own Rocket.Chat username to pair with this bot.');
        const dm = await request<{ room: Room & { rid?: string } }>(
            '/api/v1/dm.create',
            json({ username }),
        );
        const names = dm?.room?.usernames;
        room = dm?.room?.rid || dm?.room?._id;
        if (
            !room ||
            dm.room.t !== 'd' ||
            dm.room.encrypted ||
            names?.length !== 2 ||
            !names.includes(username) ||
            !names.includes(me.username)
        )
            throw new Error('Choose an unencrypted private chat between just you and the bot.');
        peer = user;
        label = '@' + me.username;
    }
    const verify = async () => {
        if (!peer) throw new Error('This channel only watches posts.');
        const { room: dm } = await request<{ room: Room }>(
            '/api/v1/rooms.info?roomId=' + encodeURIComponent(room),
        );
        if (
            dm?._id !== room ||
            dm.t !== 'd' ||
            dm.encrypted ||
            (dm.usersCount !== undefined && dm.usersCount !== 2) ||
            (dm.uids &&
                (dm.uids.length !== 2 || !dm.uids.includes(me._id) || !dm.uids.includes(peer._id)))
        )
            throw new Error(
                'Only an unencrypted one-to-one Rocket.Chat conversation can receive replies.',
            );
    };
    if (peer) await verify();
    return {
        label: 'Rocket.Chat · ' + label,
        delay: 10_000,
        read: (after) => history(request, room, me._id, peer?._id, after),
        async send(user, text) {
            if (!peer || user !== peer._id)
                throw new Error('Use your paired Rocket.Chat conversation.');
            await verify();
            const { message } = await request<{ message: Message }>(
                '/api/v1/chat.sendMessage',
                json({ message: { rid: room, msg: text } }),
            );
            if (!message?._id || message.rid !== room)
                throw new Error('Rocket.Chat did not confirm the reply.');
            return message._id;
        },
    };
}

export default defineChannel({
    name: 'rocketchat',
    summary: 'private messages and approvals with a Rocket.Chat bot',
    settings: {
        ...rocketSettings,
        user: field.text(
            'Your own @username on this server. Use a one-to-one chat without end-to-end encryption.',
        ),
    },
    validate: validateRocket,
    connect: async (s, kit) => directChat(await rocketChat(s, kit), kit),
});
