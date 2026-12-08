import { defineChannel, field, type ReceivedFile, secret } from '@sedge-hq/kit';
import { DEFAULT_SERVER, type Event, type HttpAction, makeNtfy, splitText } from './api';

/** The title of everything sedge publishes: how its own messages are told apart on the topic. */
export const TITLE = 'sedge';

/** ntfy shows at most three buttons on a notification; more choices become a numbered list. */
const MAX_BUTTONS = 3;

/** How many questions' choices are kept, for picks that come back later (after a restart, too). */
const KEPT = 50;

/** The tag a button's message carries: which question, which choice. */
const PICK = /^sedge-pick-([a-z0-9]+)-(\d+)$/;

/** ntfy's own rule for a topic's name. */
const NAME = /^[-_A-Za-z0-9]{1,64}$/;

/** Shorter than this, without a token, a topic could be guessed. */
const SHORTEST = 16;

const random = (length: number) => {
    const letters = 'abcdefghijkmnpqrstuvwxyz23456789';
    return [...crypto.getRandomValues(new Uint8Array(length))]
        .map((byte) => letters[byte % letters.length])
        .join('');
};

/** A name nobody could guess, to suggest. */
export const suggestTopic = () => `sedge-${random(20)}`;

/** Why a topic won't do, or undefined when it will. */
export const weakTopic = (topic: string, token: string | undefined) => {
    if (!NAME.test(topic))
        return `"${topic}" isn't a topic ntfy takes: up to 64 letters, digits, - and _.`;
    if (!token && topic.length < SHORTEST)
        return `Anyone who knows the topic "${topic}" can read what sedge sends and write to it as you. Pick one nobody could guess, like ${suggestTopic()}, or give a token for a protected topic.`;
    return undefined;
};

/**
 * ntfy as a sedge channel: what sedge tells you arrives as a push notification on your phone
 * (ntfy's app, or its web app), and what you publish to the topic reaches sedge, with buttons for
 * its questions and approvals. No account: on ntfy.sh, the topic's name is the lock.
 *
 * ntfy has no senders, only a topic. Pairing proves you can publish to it: send `pair <code>`,
 * with the code shown only on your screen. From then on, every message on the topic is yours, so
 * a topic anyone could guess would let them talk to sedge as you: pick an unguessable name, or a
 * protected topic with a token.
 */
export default defineChannel({
    name: 'ntfy',
    summary: 'ntfy: push notifications on your phone, and your replies and approvals back',
    settings: {
        topic: field.text(
            `The topic you and sedge share. Anyone who knows a topic's name on ntfy.sh can read and write it, so pick one nobody could guess (at least ${SHORTEST} characters without a token), for example ${suggestTopic()}.`,
        ),
        server: field.optional(
            field.text('The ntfy server, for one of your own. Default: https://ntfy.sh.'),
        ),
        token: field.optional(
            secret(
                'An access token (tk_…) that can read and write the topic, for a protected topic or a server of your own. Buttons carry it, so give one for this topic only.',
            ),
        ),
    },
    connect: async ({ topic, server, token }, kit) => {
        const weak = weakTopic(topic, token);
        if (weak) throw new Error(weak);
        const ntfy = makeNtfy(server ?? DEFAULT_SERVER, topic, token, kit.signal);
        const where = `${ntfy.base}/${topic}`;
        const shown = `${new URL(ntfy.base).host}/${topic}`;

        // Paired to this topic on this server: change either, and it pairs again.
        let paired = (await kit.memo.get('paired')) === where;
        const choices = new Map<string, ReadonlyArray<string>>(
            Object.entries(
                JSON.parse((await kit.memo.get('choices')) ?? '{}') as Record<
                    string,
                    ReadonlyArray<string>
                >,
            ),
        );
        let numbered = await kit.memo.get('numbered');
        // Where to resume: the last message seen, or (the first time) now, so nothing that arrives
        // while it connects is lost.
        let since = await kit.memo.get('since');
        if (!since) {
            since = String(Math.floor(Date.now() / 1000));
            await kit.memo.set('since', since);
        }

        const showStatus = () =>
            kit.status(
                paired ? `${shown} · paired` : `${shown} · send the pairing code to the topic`,
            );
        showStatus();

        const say = (message: string) => ntfy.publish({ message, title: TITLE, markdown: true });

        const keep = async (ref: string, values: ReadonlyArray<string>) => {
            choices.set(ref, values);
            while (choices.size > KEPT) choices.delete(choices.keys().next().value as string);
            await kit.memo.set('choices', JSON.stringify(Object.fromEntries(choices)));
        };
        const answered = async (ref: string) => {
            if (numbered !== ref) return;
            numbered = undefined;
            await kit.memo.set('numbered', '');
        };

        /** A button: pressing it publishes a quiet message to the topic that names the choice. */
        const button = (ref: string, index: number, label: string): HttpAction => ({
            action: 'http',
            label: label.slice(0, 40),
            url: `${ntfy.base}/`,
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                ...(token ? { authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
                topic,
                message: `✓ ${label}`,
                tags: [`sedge-pick-${ref}-${index}`],
                priority: 2,
            }),
            clear: true,
        });

        const handle = async (event: Event) => {
            // What sedge published comes back on the topic too: not a message for it.
            if (event.title === TITLE) return;
            const text = event.message ?? '';

            const pick = event.tags.map((tag) => PICK.exec(tag)).find((match) => match !== null);
            if (pick) {
                const [, ref, index] = pick as unknown as [string, string, string];
                const value = choices.get(ref)?.[Number(index)];
                if (!paired || value === undefined) return;
                await answered(ref);
                return kit.receive({
                    type: 'picked',
                    from: topic,
                    value,
                    key: `${ref}:${index}`,
                });
            }

            const pair = /^\s*pair\s+(\S+)\s*$/i.exec(text);
            if (pair) {
                // A pairing code is never for the agent, whether it pairs or not.
                if (!paired && (await kit.claim(pair[1]!, where))) {
                    paired = true;
                    await kit.memo.set('paired', where);
                    await say("Paired. I'm sedge; publish to this topic to write to me any time.");
                    showStatus();
                }
                return;
            }
            if (!paired) return;

            // An answer to the last numbered question.
            if (numbered && /^\s*\d+\s*$/.test(text)) {
                const index = Number(text) - 1;
                const value = choices.get(numbered)?.[index];
                if (value !== undefined) {
                    const ref = numbered;
                    await answered(ref);
                    return kit.receive({
                        type: 'picked',
                        from: topic,
                        value,
                        key: `${ref}:${index}`,
                    });
                }
            }

            const files: Array<ReceivedFile> = [];
            const attachment = event.attachment;
            if (attachment) {
                try {
                    const data = await ntfy.download(attachment.url);
                    files.push({
                        path: await kit.save(attachment.name, data),
                        name: attachment.name,
                        ...(attachment.type ? { type: attachment.type } : {}),
                    });
                } catch (error) {
                    await say(
                        `I couldn't get ${attachment.name} (${error instanceof Error ? error.message : String(error)}).`,
                    );
                }
            }
            // ntfy writes this for a file sent without words.
            const words =
                attachment && text === `You received a file: ${attachment.name}` ? '' : text;
            if (!words && files.length === 0) return;
            return kit.receive({
                type: 'message',
                from: topic,
                text: words,
                key: event.id,
                ...(files.length > 0 ? { files } : {}),
            });
        };

        return {
            // The topic's JSON stream, from the last message seen. Each is remembered once it went
            // through: a crash hands it over again rather than losing it, and sedge drops repeats.
            listen: async () => {
                for await (const event of ntfy.subscribe(since)) {
                    if (event.event !== 'message') continue;
                    await handle(event);
                    since = event.id;
                    await kit.memo.set('since', event.id);
                }
            },
            invite: (code) =>
                `In the ntfy app, subscribe to the topic ${topic}${ntfy.base === DEFAULT_SERVER ? '' : ` on ${ntfy.base}`} (or open ${where} in a browser), and publish this message to it: pair ${code}`,
            deliver: async (reply) => {
                if (!paired)
                    throw new Error(
                        'ntfy is not paired yet: publish the pairing code to the topic first.',
                    );
                let text = reply.text;
                let actions: Array<HttpAction> | undefined;
                const offered = reply.choices ?? [];
                if (offered.length > 0) {
                    const ref = random(8);
                    await keep(
                        ref,
                        offered.map((choice) => choice.value),
                    );
                    if (offered.length <= MAX_BUTTONS) {
                        actions = offered.map((choice, i) => button(ref, i, choice.label));
                    } else {
                        text = `${text}\n\n${offered.map((choice, i) => `${i + 1}. ${choice.label}`).join('\n')}\n\nAnswer with a number.`;
                        numbered = ref;
                        await kit.memo.set('numbered', ref);
                    }
                }

                const ids: Array<string> = [];
                const files = reply.files ?? [];
                const parts = text.trim() || files.length === 0 ? splitText(text) : [];
                for (const [i, part] of parts.entries()) {
                    const last = i === parts.length - 1;
                    ids.push(
                        await ntfy.publish({
                            message: part,
                            title: TITLE,
                            markdown: true,
                            // A question waits for you: it buzzes.
                            ...(last && offered.length > 0 ? { priority: 4 } : {}),
                            ...(last && actions ? { actions } : {}),
                        }),
                    );
                }
                const missed: Array<string> = [];
                for (const file of files) {
                    try {
                        ids.push(await ntfy.upload(file.path, TITLE, file.caption));
                    } catch (error) {
                        missed.push(
                            `${file.path.split(/[\\/]/).pop()} (${error instanceof Error ? error.message : String(error)})`,
                        );
                    }
                }
                if (missed.length > 0)
                    ids.push(await say(`I couldn't attach ${missed.join(', ')}.`));
                return ids;
            },
        };
    },
});
