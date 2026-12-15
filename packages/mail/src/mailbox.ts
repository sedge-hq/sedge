import { defineSignal, field, type Happening, type Kit, type ReceivedFile } from '@sedge-hq/kit';
import type { ImapFlow } from 'imapflow';
import type { ParsedMail } from 'mailparser';
import {
    ACCOUNT,
    type AccountSettings,
    addressOf,
    clip,
    display,
    imapClient,
    parse,
    reSubject,
    senderOf,
    smtpTransport,
} from './account';

/** How much of a mail's text the agent gets. */
const KEEP = 20_000;
const POLL = 5 * 60 * 1000;

/** Save non-inline attachments only when the person connecting asked to keep them. */
export const keepAttachments = async (mail: ParsedMail, kit: Kit) => {
    const files: Array<ReceivedFile> = [];
    for (const attachment of mail.attachments) {
        if (attachment.related) continue;
        const name = attachment.filename ?? 'attachment';
        files.push({
            path: await kit.save(name, attachment.content),
            name,
            type: attachment.contentType,
        });
    }
    return files;
};

/** A new mail, as the agent and `when` conditions read it. */
export const happeningOf = async (
    mail: ParsedMail,
    key: string,
    files: ReadonlyArray<ReceivedFile> = [],
): Promise<Happening> => ({
    text: `Mail from ${display(mail.from) || 'someone'}: ${mail.subject ?? '(no subject)'}`,
    key: mail.messageId ?? key,
    details: {
        from: senderOf(mail) ?? '',
        name: mail.from?.value[0]?.name ?? '',
        to: display(mail.to),
        ...(mail.cc ? { cc: display(mail.cc) } : {}),
        subject: mail.subject ?? '',
        date: (mail.date ?? new Date()).toISOString(),
        ...(mail.messageId ? { messageId: mail.messageId } : {}),
        text: clip((mail.text ?? '').trim(), KEEP),
        ...(mail.attachments.length > 0
            ? {
                  attachments: mail.attachments
                      .filter((a) => !a.related)
                      .map((a) => ({
                          name: a.filename ?? 'attachment',
                          type: a.contentType,
                          size: a.size,
                      })),
              }
            : {}),
    },
    ...(files.length > 0 ? { files } : {}),
});

/** Opens the folder on a short connection of its own, does `act`, and logs out. */
const withFolder = async <A>(
    settings: AccountSettings,
    folder: string,
    act: (client: ImapFlow) => Promise<A>,
): Promise<A> => {
    const client = await imapClient(settings);
    await client.connect();
    try {
        await client.mailboxOpen(folder);
        return await act(client);
    } finally {
        await client.logout().catch(() => client.close());
    }
};

/** The UID of the message with this Message-ID in the open folder. */
const find = async (client: ImapFlow, messageId: string) => {
    const uids = await client.search({ header: { 'message-id': messageId } }, { uid: true });
    const uid = Array.isArray(uids) ? uids[0] : undefined;
    if (uid === undefined) throw new Error(`No message ${messageId} in this folder.`);
    return uid;
};

/** "archive", "trash", "junk" and "sent" mean the account's own folders for them. */
const SPECIAL: Record<string, ReadonlyArray<string>> = {
    archive: ['\\Archive', '\\All'],
    trash: ['\\Trash'],
    junk: ['\\Junk'],
    spam: ['\\Junk'],
    sent: ['\\Sent'],
};
const folderFor = async (client: ImapFlow, name: string) => {
    const uses = SPECIAL[name.toLowerCase()];
    if (!uses) return name;
    const found = (await client.list()).find(
        (box) => box.specialUse && uses.includes(box.specialUse),
    );
    // A mailbox without the special folder: the name as given (many servers call it Archive).
    return found?.path ?? name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
};

const folderSetting = (settings: { folder?: string | undefined }) => settings.folder ?? 'INBOX';

/**
 * A mailbox as a sedge signal: each new mail wakes the agent with who sent it, its subject and its
 * text, and its actions send, reply, file and mark mail. It only reads (it never marks mail read
 * by looking), and it starts with what arrives after it connects.
 *
 * Mail is outside content: anyone can write to you, so it's handed to the agent as data, and what
 * it does about a mail goes through your permissions like any other signal.
 */
export default defineSignal({
    name: 'mailbox',
    summary: 'new mail in your mailbox, and sending, replying to and filing mail',
    settings: {
        ...ACCOUNT,
        folder: field.optional(field.text('The folder to watch. Default: INBOX.')),
        attachments: field.optional(
            field.flag('Keep attachments, so the agent can open them. Default: off.'),
        ),
    },
    actions: {
        send: {
            description:
                'Send an email from this mailbox. `text` is the body, plain text (Markdown reads fine).',
            input: {
                to: field.list('Who to send it to: email addresses.'),
                subject: field.text('The subject.'),
                text: field.text('The body.'),
                cc: field.optional(field.list('Who to copy, if anyone.')),
            },
            run: async ({ to, subject, text, cc }, settings) => {
                const smtp = await smtpTransport(settings);
                try {
                    await smtp.sendMail({
                        from: addressOf(settings),
                        to: [...to],
                        ...(cc?.length ? { cc: [...cc] } : {}),
                        subject,
                        text,
                    });
                } finally {
                    smtp.close();
                }
                return `Sent "${subject}" to ${[...to, ...(cc ?? [])].join(', ')}.`;
            },
        },
        reply: {
            description:
                'Reply to a mail in the watched folder, by its messageId (from the event). Goes to its sender, or to everyone on it with `all`.',
            input: {
                messageId: field.text('The mail’s messageId.'),
                text: field.text('The reply.'),
                all: field.optional(field.flag('Reply to everyone on it, not only the sender.')),
            },
            run: async ({ messageId, text, all }, settings) => {
                const original = await withFolder(
                    settings,
                    folderSetting(settings),
                    async (client) => {
                        const uid = await find(client, messageId);
                        const message = await client.fetchOne(
                            String(uid),
                            { source: true },
                            { uid: true },
                        );
                        if (!message || !message.source)
                            throw new Error(`Couldn't read ${messageId}.`);
                        return parse(message.source);
                    },
                );
                const me = addressOf(settings).toLowerCase();
                const replyTo = original.replyTo ?? original.from;
                const list = (value: typeof original.to) =>
                    (value === undefined ? [] : [value].flat())
                        .flatMap((object) => object.value)
                        .flatMap((entry) => (entry.address ? [entry.address] : []));
                const to = list(replyTo);
                const cc = all
                    ? [...list(original.to), ...list(original.cc)].filter(
                          (address) => address.toLowerCase() !== me && !to.includes(address),
                      )
                    : [];
                if (to.length === 0) throw new Error(`${messageId} has no sender to reply to.`);
                const smtp = await smtpTransport(settings);
                try {
                    await smtp.sendMail({
                        from: addressOf(settings),
                        to,
                        ...(cc.length > 0 ? { cc } : {}),
                        subject: reSubject(original.subject),
                        text,
                        inReplyTo: messageId,
                        references: [[original.references ?? []].flat(), messageId].flat(),
                    });
                } finally {
                    smtp.close();
                }
                return `Replied to ${[...to, ...cc].join(', ')}.`;
            },
        },
        move: {
            description:
                'Move a mail out of the watched folder, by its messageId: to "archive", "trash", "junk", or a folder by name.',
            input: {
                messageId: field.text('The mail’s messageId.'),
                folder: field.text('archive, trash, junk, or a folder’s name.'),
            },
            run: async ({ messageId, folder }, settings) =>
                withFolder(settings, folderSetting(settings), async (client) => {
                    const uid = await find(client, messageId);
                    const target = await folderFor(client, folder);
                    if (!(await client.messageMove(String(uid), target, { uid: true })))
                        throw new Error(`The server didn't move it to ${target}.`);
                    return `Moved it to ${target}.`;
                }),
        },
        mark: {
            description:
                'Mark a mail in the watched folder, by its messageId: read or unread, flagged or not.',
            input: {
                messageId: field.text('The mail’s messageId.'),
                read: field.optional(field.flag('true marks it read, false unread.')),
                flagged: field.optional(
                    field.flag('true flags (stars) it, false takes the flag off.'),
                ),
            },
            run: async ({ messageId, read, flagged }, settings) =>
                withFolder(settings, folderSetting(settings), async (client) => {
                    const uid = String(await find(client, messageId));
                    const done: Array<string> = [];
                    for (const [flag, on, words] of [
                        ['\\Seen', read, ['read', 'unread']],
                        ['\\Flagged', flagged, ['flagged', 'unflagged']],
                    ] as const) {
                        if (on === undefined) continue;
                        if (on) await client.messageFlagsAdd(uid, [flag], { uid: true });
                        else await client.messageFlagsRemove(uid, [flag], { uid: true });
                        done.push(on ? words[0] : words[1]);
                    }
                    return done.length > 0
                        ? `Marked it ${done.join(' and ')}.`
                        : 'Nothing to change.';
                }),
        },
    },
    watch: async function* (settings, kit) {
        const folder = folderSetting(settings);
        const client = await imapClient(settings);
        await client.connect();
        // Read-only (EXAMINE): looking never marks anything read.
        const box = await client.mailboxOpen(folder, { readOnly: true });
        kit.status(`${addressOf(settings)} · ${folder}`);

        type Seen = { readonly validity: string; readonly uid: number };
        const stored = JSON.parse((await kit.memo.get('seen')) ?? 'null') as Seen | null;
        let seen: Seen =
            stored && stored.validity === String(box.uidValidity)
                ? stored
                : { validity: String(box.uidValidity), uid: (box.uidNext ?? 1) - 1 };
        await kit.memo.set('seen', JSON.stringify(seen));

        // Wakes the loop below when the server says mail arrived, it's time to look anyway, or it closed.
        let wake: (() => void) | undefined;
        let pending = true;
        let closed: Error | undefined;
        const poke = () => {
            pending = true;
            wake?.();
        };
        client.on('exists', poke);
        client.on('error', (error: Error) => {
            closed = error;
            poke();
        });
        client.on('close', () => {
            closed ??= new Error('the mail server closed the connection');
            poke();
        });
        const timer = setInterval(poke, POLL);
        const stop = () => {
            clearInterval(timer);
            client.close();
            poke();
        };
        kit.signal.addEventListener('abort', stop, { once: true });
        try {
            while (!kit.signal.aborted) {
                if (!pending) await new Promise<void>((resolve) => (wake = resolve));
                pending = false;
                if (kit.signal.aborted) break;
                if (closed) throw closed;
                // Strict servers refuse `*` in an empty folder.
                const mailbox = client.mailbox;
                if (!mailbox || mailbox.exists === 0) continue;
                const fresh = await client.fetchAll(
                    `${seen.uid + 1}:*`,
                    { uid: true, source: true },
                    { uid: true },
                );
                for (const message of fresh.sort((a, b) => a.uid - b.uid)) {
                    if (message.uid <= seen.uid || !message.source) continue;
                    const mail = await parse(message.source);
                    const files = settings.attachments ? await keepAttachments(mail, kit) : [];
                    yield await happeningOf(mail, `${seen.validity}:${message.uid}`, files);
                    seen = { ...seen, uid: message.uid };
                    await kit.memo.set('seen', JSON.stringify(seen));
                }
            }
        } finally {
            kit.signal.removeEventListener('abort', stop);
            clearInterval(timer);
            client.close();
        }
    },
});
