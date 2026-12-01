import { defineChannel, field, type ReceivedFile, type Reply } from '@sedge-hq/kit';
import type { ImapFlow } from 'imapflow';
import type { ParsedMail } from 'mailparser';
import { basename } from 'node:path';
import {
    ACCOUNT,
    addressOf,
    imapClient,
    isAutomatic,
    ownWords,
    parse,
    recipientsOf,
    reSubject,
    senderOf,
    smtpTransport,
    subjectFrom,
    verify,
} from './account';

/** A reply continues the conversation it answers when that's this recent; otherwise it starts one. */
const THREAD_FOR = 3 * 24 * 60 * 60 * 1000;
/** Looks for mail now and then even if the server's push (IDLE) went quiet. */
const POLL = 5 * 60 * 1000;

interface Thread {
    readonly id: string;
    readonly references: ReadonlyArray<string>;
    readonly subject: string;
    readonly at: number;
}
type Choices = ReadonlyArray<{ readonly label: string; readonly value: string }>;

/** The choice a reply picks: its number, label or value, alone on the first line. */
export const pickOf = (words: string, choices: Choices) => {
    const first = (words.split('\n')[0] ?? '').trim().replace(/[.)]$/, '').toLowerCase();
    if (first === '') return undefined;
    const n = Number(first);
    if (Number.isInteger(n) && n >= 1 && n <= choices.length) return choices[n - 1];
    return choices.find(
        (choice) => choice.label.toLowerCase() === first || choice.value.toLowerCase() === first,
    );
};

/**
 * Email as a sedge channel: write to sedge's address, and it answers by email. Give it an
 * account of its own (a new address), or share yours through an alias such as you+sedge@gmail.com,
 * so only mail sent to the alias reaches it.
 *
 * It only reads mail from addresses paired through an invite (an email with the code only your
 * screen shows), and only mail their own domain vouched for: since anyone can put any address in
 * `From`, mail that didn't pass DMARC or DKIM, by what your mail server found, gets no answer.
 */
export default defineChannel({
    name: 'email',
    summary: 'email: write to sedge, and it answers by email',
    settings: {
        ...ACCOUNT,
        alias: field.optional(
            field.text(
                'Only mail sent to this address reaches sedge, and its replies come from it: like you+sedge@gmail.com, so it can share your own mailbox.',
            ),
        ),
    },
    connect: async (settings, kit) => {
        const me = (settings.alias ?? addressOf(settings)).toLowerCase();
        const client: ImapFlow = await imapClient(settings);
        await client.connect();
        const box = await client.mailboxOpen('INBOX');

        // Paired addresses, each with the servers that vouched for its pairing mail.
        const paired = new Map<string, ReadonlyArray<string>>(
            Object.entries(
                JSON.parse((await kit.memo.get('paired')) ?? '{}') as Record<
                    string,
                    ReadonlyArray<string>
                >,
            ),
        );
        let home = (await kit.memo.get('home')) ?? paired.keys().next().value;
        const showStatus = (problem?: string) =>
            kit.status(
                problem ??
                    (paired.size > 0 ? `${me} · paired` : `${me} · email the pairing code to pair`),
            );
        showStatus();

        // Where it got to: mail already there when it first connected isn't for it.
        type Seen = { readonly validity: string; readonly uid: number };
        const stored = JSON.parse((await kit.memo.get('seen')) ?? 'null') as Seen | null;
        let seen: Seen =
            stored && stored.validity === String(box.uidValidity)
                ? stored
                : { validity: String(box.uidValidity), uid: (box.uidNext ?? 1) - 1 };
        await kit.memo.set('seen', JSON.stringify(seen));

        const threadKey = (address: string) => `thread:${address}`;
        const choicesKey = (address: string) => `choices:${address}`;

        const send = async (to: string, reply: Reply, inReplyTo?: Thread) => {
            const thread =
                inReplyTo ??
                (JSON.parse((await kit.memo.get(threadKey(to))) ?? 'null') as Thread | null) ??
                undefined;
            const current = thread && Date.now() - thread.at < THREAD_FOR ? thread : undefined;
            const choices = reply.choices ?? [];
            const text =
                choices.length > 0
                    ? `${reply.text}\n\nReply with one of:\n${choices.map((c, i) => `${i + 1}. ${c.label}`).join('\n')}`
                    : reply.text;
            // A connection per message: a signed-in account's token may have been renewed since.
            const smtp = await smtpTransport(settings);
            await smtp
                .sendMail({
                    from: me,
                    to,
                    subject: current ? reSubject(current.subject) : subjectFrom(reply.text),
                    text,
                    ...(current
                        ? { inReplyTo: current.id, references: [...current.references, current.id] }
                        : {}),
                    attachments: (reply.files ?? []).map((file) => ({
                        path: file.path,
                        filename: basename(file.path),
                    })),
                    // Marks it as sent by a program, so auto-replies to it don't loop back.
                    headers: { 'Auto-Submitted': current ? 'auto-replied' : 'auto-generated' },
                })
                .finally(() => smtp.close());
            await kit.memo.set(choicesKey(to), JSON.stringify(choices));
        };

        const filesOf = async (mail: ParsedMail) => {
            const files: Array<ReceivedFile> = [];
            for (const attachment of mail.attachments) {
                // Pictures a message's own layout shows (a signature's logo) aren't sent files.
                if (attachment.related) continue;
                const name = attachment.filename ?? 'attachment';
                files.push({
                    path: await kit.save(name, new Uint8Array(attachment.content)),
                    name,
                    type: attachment.contentType,
                });
            }
            return files;
        };

        /** Hands the mail to sedge if it's for it; true when it took it (so it's marked read). */
        const handle = async (mail: ParsedMail): Promise<boolean> => {
            const from = senderOf(mail);
            if (!from || from === me || isAutomatic(mail)) return false;
            if (settings.alias && !recipientsOf(mail).includes(me)) return false;
            const words = ownWords(mail.text ?? '');
            const thread: Thread = {
                id: mail.messageId ?? '',
                references: [mail.references ?? []].flat(),
                subject: mail.subject ?? '',
                at: Date.now(),
            };

            if (!paired.has(from)) {
                const code = /\bpair\s+(\S+)/i.exec(`${mail.subject ?? ''}\n${words}`)?.[1];
                if (!code) return false;
                const verdict = verify(mail);
                if (!verdict.genuine) {
                    showStatus(`a pairing email from ${from} wasn't verified: ${verdict.why}`);
                    return false;
                }
                if (!(await kit.claim(code, from))) return false;
                paired.set(from, verdict.authservs);
                home = from;
                await kit.memo.set('paired', JSON.stringify(Object.fromEntries(paired)));
                await kit.memo.set('home', from);
                await kit.memo.set(threadKey(from), JSON.stringify(thread));
                await send(from, { text: "Paired. I'm sedge; write to me here any time." }, thread);
                showStatus();
                return true;
            }

            const verdict = verify(mail, paired.get(from));
            if (!verdict.genuine) {
                showStatus(`ignored an email from ${from} that wasn't verified: ${verdict.why}`);
                return false;
            }
            home = from;
            await kit.memo.set('home', from);
            if (mail.messageId) await kit.memo.set(threadKey(from), JSON.stringify(thread));

            const offered = JSON.parse((await kit.memo.get(choicesKey(from))) ?? '[]') as Choices;
            const picked = offered.length > 0 ? pickOf(words, offered) : undefined;
            if (picked) {
                await kit.memo.set(choicesKey(from), '[]');
                await kit.receive({
                    type: 'picked',
                    from,
                    value: picked.value,
                    ...(mail.messageId ? { key: mail.messageId } : {}),
                });
                return true;
            }
            const files = await filesOf(mail);
            // The subject says what it's about when the body doesn't (a forwarded mail, a photo).
            const text =
                words !== '' && !/^re:/i.test(mail.subject ?? '') && mail.subject
                    ? `${mail.subject}\n\n${words}`
                    : words || (mail.subject ?? '');
            if (text === '' && files.length === 0) return true;
            await kit.receive({
                type: 'message',
                from,
                text,
                ...(mail.messageId ? { key: mail.messageId } : {}),
                ...(files.length > 0 ? { files } : {}),
            });
            return true;
        };

        // One look at a time: new mail, oldest first, each marked read once it's handled.
        let looking = Promise.resolve();
        const look = () =>
            (looking = looking.then(async () => {
                // Strict servers refuse `*` in an empty folder.
                const mailbox = client.mailbox;
                if (!mailbox || mailbox.exists === 0) return;
                const fresh = await client.fetchAll(
                    `${seen.uid + 1}:*`,
                    { uid: true, source: true },
                    { uid: true },
                );
                for (const message of fresh.sort((a, b) => a.uid - b.uid)) {
                    // `n:*` also answers with the newest message when nothing is newer than n.
                    if (message.uid <= seen.uid || !message.source) continue;
                    const mail = await parse(message.source);
                    const took = await handle(mail).catch((error: unknown) => {
                        kit.status(
                            `couldn't handle an email: ${error instanceof Error ? error.message : String(error)}`,
                        );
                        return false;
                    });
                    // Only its own mail: in a shared mailbox, the rest stays as it was.
                    if (took)
                        await client.messageFlagsAdd(String(message.uid), ['\\Seen'], {
                            uid: true,
                        });
                    seen = { ...seen, uid: message.uid };
                    await kit.memo.set('seen', JSON.stringify(seen));
                }
            }));

        return {
            listen: () =>
                new Promise<void>((resolve, reject) => {
                    const fail = (error: unknown) => {
                        clearInterval(timer);
                        reject(error instanceof Error ? error : new Error(String(error)));
                    };
                    const poke = () => void look().catch(fail);
                    const timer = setInterval(poke, POLL);
                    client.on('exists', poke);
                    client.on('error', fail);
                    client.on('close', () => {
                        clearInterval(timer);
                        if (kit.signal.aborted) resolve();
                        else reject(new Error('the mail server closed the connection'));
                    });
                    kit.signal.addEventListener('abort', () => client.close(), { once: true });
                    poke();
                }),
            invite: (code) =>
                `Email ${me} with the subject "pair ${code}" (mailto:${me}?subject=pair%20${code})`,
            deliver: async (reply, to) => {
                const address = to ?? home;
                if (!address || paired.size === 0)
                    throw new Error('Email is not paired yet: email the pairing code first.');
                await send(address, reply);
            },
            close: async () => {
                client.close();
            },
        };
    },
});
