import { defineChannel, field, type Kit, secret } from '@sedge-hq/kit';
import { chatServer, client, type Direct, directChat, json, type Post } from './chat';

export const mattermostSettings = {
    server: field.text('Your Mattermost server address, like https://chat.example.com.'),
    token: secret(
        'The access token of a dedicated Mattermost bot, from Integrations → Bot Accounts.',
    ),
};
interface Entry {
    id: string;
    channel_id: string;
    user_id: string;
    message: string;
    type: string;
    create_at: number;
    delete_at: number;
    root_id?: string;
}

type Settings = { server: string; token: string } & ({ user: string } | { channel: string });

export async function mattermost(s: Settings, kit: Kit): Promise<Direct> {
    const request = client(s.server, 'Bearer ' + s.token.trim(), kit);
    const me = await request<{ id: string; is_bot: boolean; username: string }>('/api/v4/users/me');
    if (!me.is_bot) throw new Error('Use the access token of a bot account.');
    let id: string;
    let peer: string | undefined;
    if ('channel' in s) {
        const channel = await request<{ id: string; type: string }>(
            '/api/v4/channels/' + s.channel,
        );
        if (channel.id !== s.channel || !['O', 'P'].includes(channel.type))
            throw new Error('Choose a public or private channel the bot has joined.');
        id = channel.id;
    } else {
        const user = s.user.trim().replace(/^@/, '');
        const other = await request<{ id: string; is_bot?: boolean }>(
            '/api/v4/users/username/' + encodeURIComponent(user),
        );
        if (!other.id || other.is_bot || other.id === me.id)
            throw new Error('Choose a person to pair with this bot.');
        peer = other.id;
        const dm = await request<{ id: string; type: string }>(
            '/api/v4/channels/direct',
            json([me.id, peer]),
        );
        if (dm.type !== 'D' || !dm.id)
            throw new Error('Could not open a private chat with your bot.');
        id = dm.id;
    }
    return {
        label: 'Mattermost · ' + (peer ? '@' + me.username : id),
        delay: 5000,
        async read(after) {
            const query = new URLSearchParams({ per_page: after ? '100' : '1' });
            if (after && after !== 'empty') query.set('after', after);
            const page = await request<{ order: string[]; posts: Record<string, Entry> }>(
                '/api/v4/channels/' + encodeURIComponent(id) + '/posts?' + query,
            );
            const posts: Post[] = [];
            const entries = page.order
                .flatMap((k) => (page.posts[k] ? [page.posts[k]!] : []))
                .reverse()
                .sort((a, b) => a.create_at - b.create_at);
            for (const m of entries) {
                if (
                    m.channel_id !== id ||
                    !m.user_id ||
                    m.user_id === me.id ||
                    m.id === after ||
                    m.type ||
                    m.delete_at
                )
                    continue;
                if (peer && m.user_id !== peer) continue;
                posts.push({
                    id: m.id,
                    sender: m.user_id,
                    text: m.message,
                    ...(m.root_id ? { reply: m.root_id } : {}),
                });
            }
            return {
                next: entries.at(-1)?.id ?? after ?? 'empty',
                posts,
                more: entries.length >= 100,
            };
        },
        async send(user, text) {
            if (user !== peer) throw new Error('Replies require a paired private chat.');
            const { id: sent } = await request<{ id: string }>(
                '/api/v4/posts',
                json({ channel_id: id, message: text }),
            );
            return sent;
        },
    };
}

export function validateMattermost(
    s: { server: string } & ({ user: string } | { channel: string }),
) {
    chatServer(s.server);
    if ('channel' in s) {
        if (!/^[a-z0-9]{26}$/.test(s.channel))
            throw new Error('Enter the Mattermost channel ID from Channel Info.');
    } else {
        const user = s.user.trim().replace(/^@/, '');
        if (!/^[\w.-]+$/.test(user) || /^\.+$/.test(user))
            throw new Error('Enter your Mattermost username.');
    }
}

export default defineChannel({
    validate: validateMattermost,
    name: 'mattermost',
    summary: 'private messages and approvals with a Mattermost bot',
    settings: {
        ...mattermostSettings,
        user: field.text(
            'Your username. Sedge opens a direct chat with the bot so you can pair it.',
        ),
    },
    connect: async (settings, kit) => directChat(await mattermost(settings, kit), kit),
});
