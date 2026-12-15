import { defineChannel, field, type Kit, secret } from '@sedge-hq/kit';
import { chatServer, client, type Direct, directChat, type Post } from './chat';

export const zulipSettings = {
    server: field.text('Your Zulip organization URL, like https://yourteam.zulipchat.com.'),
    bot: field.text('The email address of a dedicated generic Zulip bot.'),
    key: secret('The bot’s API key from Personal settings → Bots.'),
};
type Settings = { server: string; bot: string; key: string; channel?: string; topic?: string };
type Message = {
    id: number;
    type: string;
    display_recipient: string | { id: number }[];
    sender_id: number;
    subject: string;
    content: string;
};

export async function zulip(
    { server, bot, key, channel, topic }: Settings,
    kit: Kit,
): Promise<Direct> {
    const request = client(
        server,
        'Basic ' + Buffer.from(bot.trim() + ':' + key.trim()).toString('base64'),
        kit,
    );
    const me = await request<{ user_id: number; is_bot: boolean; full_name: string }>(
        '/api/v1/users/me',
    );
    if (!me.is_bot || !Number.isSafeInteger(me.user_id))
        throw new Error('Use a dedicated Zulip bot and its API key.');
    const narrow = channel
        ? [{ operator: 'stream', operand: channel }]
        : [{ operator: 'is', operand: 'dm' }];
    if (topic) narrow.push({ operator: 'topic', operand: topic });
    return {
        label: 'Zulip · ' + (channel ?? me.full_name),
        delay: 5000,
        async read(after) {
            const query = new URLSearchParams({
                anchor: after ?? 'newest',
                num_before: after ? '0' : '1',
                num_after: after ? '100' : '0',
                include_anchor: after ? 'false' : 'true',
                apply_markdown: 'false',
                narrow: JSON.stringify(narrow),
            });
            const { messages, found_newest } = await request<{
                messages: Message[];
                found_newest: boolean;
            }>('/api/v1/messages?' + query);
            const posts: Post[] = [];
            let cursor = Number(after ?? 0);
            for (const m of messages) {
                if (!Number.isSafeInteger(m.id) || m.id <= cursor) continue;
                cursor = m.id;
                if (m.sender_id === me.user_id || !Number.isSafeInteger(m.sender_id)) continue;
                if (channel) {
                    if (m.type !== 'stream' && m.type !== 'channel') continue;
                    if (
                        typeof m.display_recipient !== 'string' ||
                        m.display_recipient.toLowerCase() !== channel.toLowerCase()
                    )
                        continue;
                    if (topic && m.subject.toLowerCase() !== topic.toLowerCase()) continue;
                } else {
                    // "is:dm" also includes group conversations.
                    if (m.type !== 'private' && m.type !== 'direct') continue;
                    const recipients = m.display_recipient;
                    if (
                        !Array.isArray(recipients) ||
                        recipients.length !== 2 ||
                        !recipients.some((r) => r.id === me.user_id) ||
                        !recipients.some((r) => r.id === m.sender_id)
                    )
                        continue;
                }
                posts.push({
                    sender: String(m.sender_id),
                    id: String(m.id),
                    text: m.content,
                    ...(channel ? { topic: m.subject } : {}),
                });
            }
            return { posts, next: String(cursor), more: !found_newest };
        },
        async send(user, text) {
            const body = new URLSearchParams({
                type: 'direct',
                to: JSON.stringify([Number(user)]),
                content: text,
            });
            const { id } = await request<{ id: number }>('/api/v1/messages', {
                method: 'POST',
                body,
            });
            return String(id);
        },
    };
}

export function validateZulip({
    server,
    bot,
    channel,
}: {
    server: string;
    bot: string;
    channel?: string | undefined;
}) {
    chatServer(server);
    if (!/^[^\s@:]+@[^\s@]+$/.test(bot))
        throw new Error('Enter the email address of your Zulip bot.');
    if (channel !== undefined && !channel.trim()) throw new Error('Enter a Zulip channel name.');
}

export default defineChannel({
    validate: validateZulip,
    name: 'zulip',
    summary: 'private messages and approvals with a Zulip bot',
    settings: zulipSettings,
    connect: async (settings, kit) => directChat(await zulip(settings, kit), kit),
});
