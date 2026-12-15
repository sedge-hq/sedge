import { defineSignal, field, type Happening, secret } from '@sedge-hq/kit';
import { deliveries } from '@sedge-hq/kit/listener';
import { DEFAULT_API } from './api';
import type { Envelope } from './slack';
import { listen } from './socket';
import { activityChannel } from './target';

const groups = [
    'All activity',
    'Messages and replies',
    'App mentions',
    'Reactions',
    'Edits and deletions',
    'Pins',
    'People joining or leaving',
    'Channel changes',
    'Slash command',
] as const;
type Group = (typeof groups)[number];
type Filter = {
    channel: string;
    command?: string | undefined;
    events?: Group | undefined;
    bots?: boolean | undefined;
};

/** Extract only the requested channel's event. Never forward an envelope, DM or deleted text. */
export function activity(
    envelope: Envelope,
    { channel, events = 'All activity', bots, command }: Filter,
): Happening | undefined {
    const p = envelope.payload;
    // Commands may contain sensitive arguments. Require the exact command in this channel.
    // Keep the response URL, trigger ID and the rest of the payload out of events.
    if (envelope.type === 'slash_commands') {
        if (
            !command ||
            !p?.user_id ||
            p.channel_id !== channel ||
            p.command !== command.trim() ||
            (events !== 'All activity' && events !== 'Slash command')
        )
            return;
        const args = p.text?.trim().slice(0, 4000) ?? '';
        return {
            text: 'Slack ' + channel + ' — ' + p.command + (args ? ' ' + args : ''),
            ...(envelope.envelope_id ? { key: envelope.envelope_id } : {}),
            details: { event: 'command', channel, user: p.user_id, command: p.command, text: args },
        };
    }
    const e = p?.event;
    if (
        envelope.type !== 'events_api' ||
        !e ||
        e.channel_type === 'im' ||
        e.channel_type === 'mpim'
    )
        return;
    const type = e.type;
    const id = typeof e.channel === 'object' ? e.channel?.id : e.channel;
    if (!type || (id ?? e.channel_id ?? e.item?.channel) !== channel) return;
    if (!bots && (e.bot_id || e.message?.bot_id)) return;
    let group: Group;
    let event: string;
    let text: string;
    let user = e.user;
    let ts = e.ts;
    if (
        [
            'channel_archive',
            'channel_unarchive',
            'channel_rename',
            'channel_deleted',
            'group_archive',
            'group_unarchive',
            'group_rename',
            'group_deleted',
        ].includes(type)
    ) {
        group = 'Channel changes';
        event = type;
        const name = typeof e.channel === 'object' ? e.channel?.name : undefined;
        text = type.endsWith('_archive')
            ? 'The channel was archived.'
            : type.endsWith('_unarchive')
              ? 'The channel was restored.'
              : type.endsWith('_rename')
                ? 'Channel renamed' + (name ? ' to #' + name : '') + '.'
                : 'The channel was deleted.';
    } else if (type === 'reaction_added' || type === 'reaction_removed') {
        if (!e.reaction) return;
        group = 'Reactions';
        event = type;
        ts = e.item?.ts;
        text =
            'Reaction :' + e.reaction + ': ' + (type === 'reaction_added' ? 'added.' : 'removed.');
    } else if (type === 'pin_added' || type === 'pin_removed') {
        group = 'Pins';
        event = type;
        ts = e.item?.message?.ts ?? e.item?.ts;
        text = type === 'pin_added' ? 'An item was pinned.' : 'An item was unpinned.';
    } else if (type === 'member_joined_channel' || type === 'member_left_channel') {
        group = 'People joining or leaving';
        event = type;
        text =
            type === 'member_joined_channel'
                ? 'Someone joined the channel.'
                : 'Someone left the channel.';
    } else if (type === 'message' || type === 'app_mention') {
        const edited = e.subtype === 'message_changed';
        const deleted = e.subtype === 'message_deleted';
        if (type === 'app_mention' && (edited || deleted)) return;
        if (edited || deleted) {
            group = 'Edits and deletions';
            event = edited ? 'edited' : 'deleted';
            user = e.message?.edited?.user ?? user;
            ts = e.message?.ts ?? e.deleted_ts;
            if (edited && !e.message?.edited) return;
            text = edited ? 'A message was edited.' : 'A message was deleted.';
        } else {
            if (
                e.subtype &&
                !['bot_message', 'file_share', 'me_message', 'thread_broadcast'].includes(e.subtype)
            )
                return;
            // Mentioning a bot before or after a pairing command must not expose its code.
            const content = e.text?.replace(/<@[A-Z0-9]+(?:\|[^>]+)?>/gi, ' ').trim();
            if (!e.text?.trim() || /^pair\s+\S+$/i.test(content ?? '')) return;
            group = type === 'app_mention' ? 'App mentions' : 'Messages and replies';
            event =
                type === 'app_mention'
                    ? type
                    : e.thread_ts && e.thread_ts !== e.ts
                      ? 'reply'
                      : 'message';
            text = e.text.trim().slice(0, 4000);
        }
    } else return;
    if (events !== 'All activity' && group !== events) return;
    const key = p.event_id ?? e.event_ts ?? envelope.envelope_id;
    return {
        text: 'Slack ' + channel + ' — ' + text,
        ...(key ? { key } : {}),
        details: {
            event,
            channel,
            ...(ts ? { ts } : {}),
            ...(user ? { user } : {}),
            ...(e.reaction ? { reaction: e.reaction } : {}),
            ...(e.thread_ts ? { thread: e.thread_ts } : {}),
            ...(group === 'Messages and replies' || group === 'App mentions' ? { text } : {}),
        },
    };
}

export const activitySignal = (api = DEFAULT_API) =>
    defineSignal({
        name: 'slack-activity',
        summary:
            'live Slack messages, app mentions, replies, reactions, edits, pins and membership changes',
        settings: {
            channel: field.text(
                'Paste a Slack channel link or ID. Invite your bot to this channel.',
            ),
            appToken: secret(
                'The app-level token (xapp-…) for a Slack app with Socket Mode and the event subscriptions you choose. Use the same app token as your Slack chat in Sedge.',
            ),
            events: field.optional(
                field.oneOf(
                    [...groups],
                    'For App mentions, subscribe to app_mention in Slack and grant app_mentions:read. Otherwise subscribe to the matching bot events. Default is all available activity.',
                ),
            ),
            command: field.optional(
                field.text(
                    'To receive a slash command, enter the exact name registered in Slack, like /triage. Its text will be included. Leave blank to ignore commands.',
                ),
            ),
            bots: field.optional(field.flag('Include messages posted by bots.')),
        },
        validate(settings) {
            if (
                (settings.events === 'Slash command' || settings.command) &&
                !/^\/[\w-]{1,32}$/.test(settings.command?.trim() ?? '')
            )
                throw new Error('Enter the exact slash command, like /triage.');
            if (
                settings.command &&
                settings.events &&
                !['All activity', 'Slash command'].includes(settings.events)
            )
                throw new Error('Choose Slash command or All activity to watch this command.');
            activityChannel(settings.channel);
        },
        async *watch(input, kit) {
            const settings = { ...input, channel: activityChannel(input.channel) };
            const controller = new AbortController();
            const signal = AbortSignal.any([kit.signal, controller.signal]);
            const queue = deliveries<Happening>(signal, 128);
            // One post may arrive as both message and app_mention, with different event IDs.
            // Coalesce them in this channel before dispatching even a fixed alert.
            const recentPosts = new Set<string>();
            kit.status('Opening Slack for ' + settings.channel);
            const done = listen(
                api,
                settings.appToken,
                { signal, status: kit.status },
                async (envelope) => {
                    if (signal.aborted) return;
                    if (envelope.type === 'hello')
                        kit.status('Watching Slack channel ' + settings.channel);
                    const event = activity(envelope, settings);
                    if (!event) return;
                    const e = envelope.payload?.event;
                    const post =
                        e?.type === 'app_mention' ||
                        (e?.type === 'message' &&
                            e.subtype !== 'message_changed' &&
                            e.subtype !== 'message_deleted')
                            ? e.ts
                            : undefined;
                    if (post) {
                        if (recentPosts.has(post)) return;
                        recentPosts.add(post);
                        if (recentPosts.size > 512)
                            recentPosts.delete(recentPosts.values().next().value!);
                    }
                    if (!(await queue.offer(event)) && !signal.aborted) {
                        if (post) recentPosts.delete(post);
                        kit.status(
                            'Slack is sending updates too fast. Choose a narrower activity filter.',
                        );
                    }
                },
            ).catch((error: unknown) =>
                queue.fail(error instanceof Error ? error : new Error('Slack disconnected')),
            );
            try {
                yield* queue;
            } finally {
                controller.abort();
                await done;
            }
        },
    });
export default activitySignal();
