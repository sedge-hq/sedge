import { defineChannel, field, type Kit, secret } from '@sedge-hq/kit';
import { chatServer, client, type Direct, directChat, json, type Post } from './chat';

export const matrixSettings = {
    server: field.text('The Matrix homeserver URL, like https://matrix.example.org.'),
    room: field.text(
        'The internal room ID from Room settings → Advanced, starting with !. Only unencrypted rooms work.',
    ),
    token: secret('An access token for a dedicated bot account that has joined the room.'),
};

interface Event {
    event_id: string;
    sender: string;
    type: string;
    state_key?: string;
    content: {
        membership?: string;
        join_rule?: string;
        history_visibility?: string;
        body?: string;
        msgtype?: string;
        'm.relates_to'?: { 'm.in_reply_to'?: { event_id: string }; rel_type?: string };
    };
}
interface Timeline {
    events: Event[];
    limited?: boolean;
    prev_batch?: string;
}
interface Sync {
    next_batch: string;
    rooms?: {
        join?: Record<string, { timeline?: Timeline; state?: { events: Event[] } }>;
        leave?: Record<string, unknown>;
    };
}

export async function matrix(
    { server, room, token }: { server: string; room: string; token: string },
    kit: Kit,
    privateRoom: boolean,
): Promise<Direct> {
    const request = client(server, 'Bearer ' + token.trim(), kit);
    const base = '/_matrix/client/v3';
    const url = base + '/rooms/' + encodeURIComponent(room);
    const { user_id: bot } = await request<{ user_id: string }>(base + '/account/whoami');
    if (!bot) throw new Error('Check the Matrix bot account.');
    const encrypted = () => {
        throw new Error('This room is encrypted. Use a separate unencrypted room for Sedge.');
    };
    // Never send owner messages to a shared room, including after a membership change.
    const verify = async () => {
        const state = await request<Event[]>(url + '/state');
        if (state.some((e) => e.type === 'm.room.encryption')) encrypted();
        if (!privateRoom) return;
        const people = state.filter(
            (e) =>
                e.type === 'm.room.member' &&
                ['join', 'invite'].includes(e.content.membership ?? ''),
        );
        const peer = people.find(
            (e) => e.state_key !== bot && e.content.membership === 'join',
        )?.state_key;
        if (
            !peer ||
            people.length !== 2 ||
            !people.some((e) => e.state_key === bot && e.content.membership === 'join') ||
            !state.some(
                (e) => e.type === 'm.room.join_rules' && e.content.join_rule === 'invite',
            ) ||
            state.some(
                (e) =>
                    e.type === 'm.room.history_visibility' &&
                    e.content.history_visibility === 'world_readable',
            )
        )
            throw new Error(
                'Pair in an invite-only room with just you and the bot. For a shared room, add a Matrix room signal.',
            );
        return peer;
    };
    await verify();
    const types = ['m.room.message', 'm.room.encrypted'];
    const filter = {
        presence: { types: [] },
        account_data: { types: [] },
        room: {
            rooms: [room],
            ephemeral: { types: [] },
            state: { types: ['m.room.encryption'] },
            timeline: { limit: 100, types },
        },
    };
    return {
        label: 'Matrix · ' + room,
        delay: 500,
        async read(after) {
            // Synapse can reuse a previous watch's initial /sync for two minutes.
            // Give just the initial filter a unique, namespaced field so we don't
            // replay posts from before setup. A restart uses the saved cursor.
            const query = new URLSearchParams({
                filter: JSON.stringify(
                    after ? filter : { ...filter, 'sh.sedge.initial_sync': crypto.randomUUID() },
                ),
                set_presence: 'offline',
                timeout: after ? '25000' : '0',
            });
            if (after) query.set('since', after);
            const sync = await request<Sync>(base + '/sync?' + query);
            if (sync.rooms?.leave?.[room]) throw new Error('The bot has left the Matrix room.');
            const joined = sync.rooms?.join?.[room];
            if (joined?.state?.events.some((e) => e.type === 'm.room.encryption')) encrypted();
            const timeline = joined?.timeline;
            const posts: Post[] = [];
            if (after && timeline) {
                const events = timeline.events.slice();
                // A limited sync can omit messages after a long pause. Fill that gap first.
                if (timeline.limited) {
                    let from = timeline.prev_batch;
                    if (!from)
                        throw new Error('Matrix did not supply a position for missed messages.');
                    for (let pages = 0; from && from !== after; pages++) {
                        if (pages >= 50)
                            throw new Error(
                                'Too many missed messages. Reconnect the room to start from now.',
                            );
                        const params = new URLSearchParams({
                            from,
                            to: after,
                            dir: 'b',
                            limit: '100',
                            filter: JSON.stringify({ types }),
                        });
                        const page: { chunk: Event[]; end?: string } = await request(
                            url + '/messages?' + params,
                        );
                        events.unshift(...page.chunk.reverse());
                        if (from === page.end) break;
                        from = page.end;
                    }
                }
                if (events.some((e) => e.type === 'm.room.encrypted')) encrypted();
                const other = privateRoom && events.length ? await verify() : undefined;
                const seen = new Set<string>();
                for (const e of events) {
                    if (
                        !e.event_id ||
                        seen.has(e.event_id) ||
                        e.type !== 'm.room.message' ||
                        e.sender === bot ||
                        !e.sender ||
                        (other && e.sender !== other)
                    )
                        continue;
                    const relation = e.content['m.relates_to'];
                    if (
                        relation?.rel_type === 'm.replace' ||
                        e.content.msgtype !== 'm.text' ||
                        typeof e.content.body !== 'string'
                    )
                        continue;
                    seen.add(e.event_id);
                    const reply = relation?.['m.in_reply_to']?.event_id;
                    const text = reply
                        ? e.content.body.replace(/^(?:>[^\n]*\n)+\n/, '')
                        : e.content.body;
                    posts.push({
                        id: e.event_id,
                        sender: e.sender,
                        text,
                        ...(reply ? { reply } : {}),
                    });
                }
            }
            return { posts, next: sync.next_batch };
        },
        async send(user, text) {
            if (!privateRoom || user !== (await verify()))
                throw new Error('The paired person is no longer here.');
            const { event_id } = await request<{ event_id: string }>(
                url + '/send/m.room.message/' + crypto.randomUUID(),
                json({ msgtype: 'm.text', body: text }, 'PUT'),
            );
            return event_id;
        },
    };
}

export function validateMatrix({ server, room }: { server: string; room: string }) {
    chatServer(server);
    if (!/^![^\s/]+$/.test(room))
        throw new Error('Use the internal Matrix room ID starting with !.');
}

export default defineChannel({
    validate: validateMatrix,
    name: 'matrix',
    summary: 'messages and approvals in a private, unencrypted Matrix room for two',
    settings: matrixSettings,
    connect: async (settings, kit) => directChat(await matrix(settings, kit, true), kit),
});
