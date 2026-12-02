import {
    type Account,
    account,
    defineChannel,
    field,
    type ReceivedFile,
    type Reply,
    secret,
} from '@sedge-hq/kit';
import { SCOPES, slack as slackProvider } from '@sedge-hq/oauth';
import { DEFAULT_API, makeSlack, REFUSED, SlackError } from './api';
import { toMrkdwn } from './mrkdwn';

/** Slack's limit for one block of text. */
const SECTION = 3000;

const blocks = (reply: Reply) => {
    const text = toMrkdwn(reply.text);
    const sections = [];
    for (let i = 0; i < text.length; i += SECTION) {
        sections.push({
            type: 'section',
            text: { type: 'mrkdwn', text: text.slice(i, i + SECTION) },
        });
    }
    if (reply.choices?.length) {
        sections.push({
            type: 'actions',
            elements: reply.choices.slice(0, 25).map((choice, i) => ({
                type: 'button',
                action_id: `sedge-${i}`,
                text: { type: 'plain_text', text: choice.label.slice(0, 75) },
                value: choice.value.slice(0, 2000),
            })),
        });
    }
    return { text, blocks: sections };
};

interface Envelope {
    readonly envelope_id?: string;
    readonly type: string;
    readonly payload?: {
        readonly event?: {
            readonly type?: string;
            readonly channel_type?: string;
            readonly channel?: string;
            readonly user?: string;
            readonly text?: string;
            readonly ts?: string;
            readonly thread_ts?: string;
            readonly bot_id?: string;
            readonly subtype?: string;
            readonly files?: ReadonlyArray<{
                readonly id?: string;
                readonly name?: string;
                readonly mimetype?: string;
                readonly url_private_download?: string;
            }>;
        };
        readonly type?: string;
        readonly user?: { readonly id?: string };
        readonly channel?: { readonly id?: string };
        readonly actions?: ReadonlyArray<{
            readonly value?: string;
            readonly text?: { readonly text?: string };
        }>;
        readonly message?: { readonly ts?: string; readonly text?: string };
    };
}

/** The token for Web API calls: the bot's, or, with an account, yours (refreshed when it's due). */
const tokenFor = (settings: { botToken?: string | undefined; account?: Account | undefined }) => {
    const { botToken, account } = settings;
    return async () => {
        if (account) return account.token();
        if (!botToken) throw new Error('Give the bot token, or a Slack account to act as.');
        return botToken;
    };
};

/** Calls Slack; a refused token on an account tells sedge, so it can ask you to sign in again. */
const calling = (
    slack: ReturnType<typeof makeSlack>,
    token: () => Promise<string>,
    account: Account | undefined,
) => {
    const refused = (error: unknown) => {
        if (error instanceof SlackError && REFUSED.has(error.code)) account?.refused();
        throw error;
    };
    return {
        call: async <A = Record<string, unknown>>(method: string, body?: Record<string, unknown>) =>
            slack.call<A>(method, await token(), body).catch(refused),
        upload: async (channel: string, path: string, caption?: string) =>
            slack.upload(await token(), channel, path, caption).catch(refused),
    };
};

/**
 * Slack as a sedge channel: message the bot in a DM, and sedge answers there. It connects with
 * Socket Mode, so nothing has to be reachable from the internet.
 *
 * Make an app at api.slack.com/apps: turn on Socket Mode (that gives the app-level token, with
 * `connections:write`), subscribe to the `message.im` bot event, turn on Interactivity, and add
 * the bot scopes `chat:write`, `im:history`, `files:write` and `files:read` (for files you send it). Install it, and give sedge both
 * tokens.
 *
 * Or, instead of the bot token, a Slack account signed in to with sedge: then it reads and posts
 * as you, not as a bot, in your DM with yourself, because Slack gives apps that sign in on a
 * computer user tokens only. Socket Mode still needs the app-level token.
 *
 * It only talks to people paired through an invite: they send `pair <code>`, with a code shown
 * only on your screen. Everyone else gets no answer.
 */
export default defineChannel({
    name: 'slack',
    summary: 'your Slack: message sedge in a DM, and it answers there',
    settings: {
        appToken: secret(
            'The app-level token (xapp-…), from Basic Information → App-Level Tokens, with connections:write. Needed for Socket Mode, with a bot token or an account.',
        ),
        botToken: field.optional(
            secret(
                'The bot token (xoxb-…), from OAuth & Permissions: sedge answers as the bot. Leave it out when you give an account instead.',
            ),
        ),
        account: field.optional(
            account(
                'A Slack account signed in to with sedge (sign_in), instead of the bot token. sedge then reads and posts AS YOU, not as a bot: you talk to it in your DM with yourself, and its answers show under your name.',
                [
                    slackProvider([
                        SCOPES.slackChatWrite,
                        SCOPES.slackImHistory,
                        SCOPES.slackFilesRead,
                        SCOPES.slackFilesWrite,
                    ]),
                ],
                { instead: 'botToken' },
            ),
        ),
        api: field.optional(field.text('The Slack API address. Default: slack.com/api.')),
    },
    actions: {
        post: {
            description:
                'Post a message in a Slack channel (not a DM with the user: send_message does that). With a bot token it posts as the bot, in channels it is in; with an account it posts as the user. Needs chat:write.',
            input: {
                channel: field.text('The channel: its ID (C0123…) or #name.'),
                text: field.text('The message, in Markdown.'),
            },
            run: async ({ channel, text }, settings, kit) => {
                const slack = calling(
                    makeSlack(settings.api ?? DEFAULT_API, kit.signal),
                    tokenFor(settings),
                    settings.account,
                );
                await slack.call('chat.postMessage', {
                    channel,
                    unfurl_links: false,
                    ...blocks({ text }),
                });
                return `Posted in ${channel}${settings.account ? ' as you' : ''}.`;
            },
        },
    },
    connect: async (settings, kit) => {
        const { appToken, api } = settings;
        // With an account, sedge is you: it answers in your DM with yourself, under your name.
        const asYou = settings.account !== undefined;
        const raw = makeSlack(api ?? DEFAULT_API, kit.signal);
        const slack = calling(raw, tokenFor(settings), settings.account);
        const me = await slack.call<{
            user_id: string;
            team_id: string;
            bot_id?: string;
            team?: string;
        }>('auth.test');
        const bot =
            asYou || !me.bot_id
                ? { bot: undefined }
                : await slack
                      .call<{ bot?: { app_id?: string } }>('bots.info', { bot: me.bot_id })
                      .catch(() => ({ bot: undefined }));
        const appId = bot.bot?.app_id;

        const paired = new Set<string>(
            JSON.parse((await kit.memo.get('paired')) ?? '[]') as Array<string>,
        );
        let home = (await kit.memo.get('home')) ?? undefined;
        const showStatus = () =>
            kit.status(
                paired.size > 0
                    ? `${me.team ?? me.team_id} · paired${asYou ? ', as you' : ''}`
                    : `${me.team ?? me.team_id} · send ${asYou ? 'yourself' : 'the bot'} the pairing code`,
            );
        showStatus();

        // As you, what sedge posts comes back as your own messages: those are not for it.
        const sent = new Set<string>();
        const sentFiles = new Set<string>();
        const sentTexts: Array<string> = [];
        const remember = <A>(set: Set<A>, value: A) => {
            set.add(value);
            if (set.size > 200) set.delete(set.values().next().value as A);
        };
        const ours = (event: NonNullable<NonNullable<Envelope['payload']>['event']>) => {
            if (!asYou) return false;
            if (event.ts && sent.has(event.ts)) return true;
            const files = event.files ?? [];
            if (files.length > 0 && files.every((f) => f.id && sentFiles.has(f.id))) return true;
            // The event can beat chat.postMessage's answer: match the text while it's in flight.
            const i = sentTexts.indexOf(event.text ?? '');
            if (i >= 0) {
                sentTexts.splice(i, 1);
                return true;
            }
            return false;
        };

        /** A text sedge is about to post as you, so its echo isn't taken for yours. */
        const sending = (text: string) => {
            if (!asYou) return;
            sentTexts.push(text);
            setTimeout(() => {
                const i = sentTexts.indexOf(text);
                if (i >= 0) sentTexts.splice(i, 1);
            }, 30_000).unref?.();
        };

        const post = async (channel: string, reply: Reply) => {
            const message = { channel, unfurl_links: false, ...blocks(reply) };
            sending(message.text);
            const answer = await slack.call<{ ts?: string }>('chat.postMessage', message);
            if (asYou && answer.ts) remember(sent, answer.ts);
            return answer.ts;
        };

        const handle = async (envelope: Envelope) => {
            const event = envelope.payload?.event;
            if (envelope.type === 'events_api' && event?.type === 'message') {
                // Direct messages from people only: not the bot's own, not edits, not channels.
                // A message with files is one too (subtype file_share).
                if (
                    event.channel_type !== 'im' ||
                    event.bot_id ||
                    (event.subtype && event.subtype !== 'file_share') ||
                    !event.user ||
                    !event.channel
                )
                    return;
                if (ours(event)) return;
                // As you, Slack sends every DM you're in: only yours, and only in the paired one.
                if (asYou && (event.user !== me.user_id || (home && event.channel !== home)))
                    return;
                const pair = /^\s*pair\s+(\S+)\s*$/i.exec(event.text ?? '');
                if (pair && !paired.has(event.user)) {
                    if (await kit.claim(pair[1]!, event.user)) {
                        paired.add(event.user);
                        home = event.channel;
                        await kit.memo.set('paired', JSON.stringify([...paired]));
                        await kit.memo.set('home', home);
                        await post(event.channel, {
                            text: asYou
                                ? "Paired. I'm sedge, and I write here as you; write to me here any time."
                                : "Paired. I'm sedge; write to me here any time.",
                        });
                        showStatus();
                    }
                    return;
                }
                if (!paired.has(event.user)) return;
                home = event.channel;
                await kit.memo.set('home', home);
                // Files they shared: fetched with the token (it needs files:read) and saved.
                const files: Array<ReceivedFile> = [];
                const missed: Array<string> = [];
                for (const file of event.files ?? []) {
                    const name = file.name ?? 'file';
                    try {
                        if (!file.url_private_download) throw new Error('no download link');
                        const response = await fetch(file.url_private_download, {
                            headers: { authorization: `Bearer ${await tokenFor(settings)()}` },
                            signal: AbortSignal.any([kit.signal, AbortSignal.timeout(120_000)]),
                        });
                        // Without files:read, Slack answers with its login page instead.
                        if (
                            !response.ok ||
                            response.headers.get('content-type')?.startsWith('text/html')
                        )
                            throw new Error('the app needs the files:read scope');
                        files.push({
                            path: await kit.save(
                                name,
                                new Uint8Array(await response.arrayBuffer()),
                            ),
                            name,
                            ...(file.mimetype ? { type: file.mimetype } : {}),
                        });
                    } catch (error) {
                        missed.push(
                            `${name} (${error instanceof Error ? error.message : String(error)})`,
                        );
                    }
                }
                if (missed.length > 0)
                    await post(event.channel, { text: `I couldn't get ${missed.join(', ')}.` });
                if (!event.text && files.length === 0) return;
                return kit.receive({
                    type: 'message',
                    from: event.channel,
                    text: event.text ?? '',
                    key: event.ts ?? '',
                    ...(files.length > 0 ? { files } : {}),
                    // In a thread, what they answer is the message the thread hangs from.
                    ...(event.thread_ts && event.thread_ts !== event.ts
                        ? { repliedTo: { id: `${event.channel}:${event.thread_ts}` } }
                        : {}),
                });
            }
            const payload = envelope.payload;
            if (envelope.type === 'interactive' && payload?.type === 'block_actions') {
                const user = payload.user?.id;
                const channel = payload.channel?.id;
                const action = payload.actions?.[0];
                if (!user || !channel || !action?.value || !paired.has(user)) return;
                // The buttons go; what was picked stays in the message.
                if (payload.message?.ts) {
                    await slack
                        .call('chat.update', {
                            channel,
                            ts: payload.message.ts,
                            text: `${payload.message.text ?? ''}\n\n✓ ${action.text?.text ?? action.value}`,
                            blocks: [],
                        })
                        .catch(() => undefined);
                }
                return kit.receive({
                    type: 'picked',
                    from: channel,
                    value: action.value,
                    key: `${payload.message?.ts}:${action.value}`,
                });
            }
        };

        const chatFor = (to?: string) => {
            const channel = to ?? home;
            if (!channel || paired.size === 0)
                throw new Error(
                    `Slack is not paired yet: send ${asYou ? 'yourself' : 'the bot'} the pairing code first.`,
                );
            return channel;
        };

        return {
            // Socket Mode: a WebSocket Slack hands events to. Each is acknowledged at once; when Slack
            // says it's moving the connection, this returns an error and the kit connects again.
            listen: async () => {
                const { url } = await raw.call<{ url: string }>('apps.connections.open', appToken);
                await new Promise<void>((resolve, reject) => {
                    const socket = new WebSocket(url);
                    const stop = () => {
                        socket.close();
                        resolve();
                    };
                    kit.signal.addEventListener('abort', stop, { once: true });
                    socket.addEventListener('message', (message) => {
                        const envelope = JSON.parse(String(message.data)) as Envelope;
                        if (envelope.envelope_id)
                            socket.send(JSON.stringify({ envelope_id: envelope.envelope_id }));
                        if (envelope.type === 'disconnect') return socket.close();
                        void handle(envelope).catch((error: unknown) =>
                            kit.status(
                                `couldn't handle a Slack event: ${error instanceof Error ? error.message : String(error)}`,
                            ),
                        );
                    });
                    socket.addEventListener('close', () => {
                        kit.signal.removeEventListener('abort', stop);
                        if (!kit.signal.aborted) reject(new Error('Slack closed the connection'));
                    });
                    socket.addEventListener('error', () =>
                        reject(new Error('Slack connection failed')),
                    );
                });
            },
            invite: (code) =>
                asYou
                    ? `In Slack, open your DM with yourself (your own name under Direct messages) and send this message: pair ${code}. sedge reads and answers there as you.`
                    : `In Slack, send the sedge bot this message: pair ${code}${appId ? ` (open its DM: https://slack.com/app_redirect?app=${appId}&team=${me.team_id})` : ''}`,
            deliver: async (reply, to) => {
                const channel = chatFor(to);
                const ts = await post(channel, reply);
                for (const file of reply.files ?? []) {
                    if (file.caption) sending(file.caption);
                    const id = await slack.upload(channel, file.path, file.caption);
                    if (asYou) remember(sentFiles, id);
                }
                return ts ? [`${channel}:${ts}`] : [];
            },
        };
    },
});
