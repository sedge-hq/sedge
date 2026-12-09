import { defineChannel, type Duration, field, type ReceivedFile } from '@sedge-hq/kit';
import { basename } from 'node:path';
import { CHAT_DB, type ChatDb, openChatDb, type Row } from './chat-db';
import { decide, handleOf, isSelf, type Rules, watchOf } from './decide';
import { pickedNumber, splitMessage, toPlain, withChoices } from './format';
import { fingerprint, SelfChat } from './self-chat';
import { send, type Spawn, spawn as spawnProcess } from './send';

/** What tests put in place of this Mac: another chat.db, another way to run osascript. */
export interface Options {
    readonly chatDb?: string;
    /** Where `~` in an attachment's path points. */
    readonly home?: string;
    readonly spawn?: Spawn;
    readonly platform?: NodeJS.Platform;
    /** How often to look for new messages. */
    readonly every?: Duration;
    /** How long to wait before trying chat.db again when it can't be read. */
    readonly retry?: Duration;
}

const NO_ACCESS =
    "can't read your messages: in System Settings → Privacy & Security → Full Disk Access, turn on sedge (add it with + if it isn't listed), and make sure Messages is signed in to iMessage. It tries again every 30 seconds.";

/** Messages may still be downloading a file when its message appears: wait this long for it. */
const FILE_WAIT_TRIES = 5;

/**
 * iMessage as a sedge channel, on your own Apple ID, on a Mac: you talk to sedge in your chat with
 * yourself in Messages. It reads Messages' own database (`~/Library/Messages/chat.db`, read-only,
 * which needs Full Disk Access) and sends through the Messages app with AppleScript (which macOS
 * asks you to allow once). The people you list (or pair) can talk to it too, each in a
 * conversation of their own; open it to everyone if you want, untrusted. Chats it only watches
 * wake sedge for you and are never answered.
 */
export const imessage = (options: Options = {}) =>
    defineChannel({
        name: 'imessage',
        summary:
            'your iMessage, on a Mac: message yourself to talk to sedge, and choose who else may',
        settings: {
            handle: field.text(
                'Your own phone number (with its country code, +44 7700 900123) or Apple ID email: the one you message yourself at. Give both, with a comma between, if you write to yourself at either.',
            ),
            allow: field.optional(
                field.list(
                    'Phone numbers (with country codes) or emails that may talk to sedge. Each gets a conversation of their own, and sedge answers them from your iMessage. Pairing with an invite adds people too.',
                ),
            ),
            everyone: field.optional(
                field.flag(
                    "Let anyone who writes to you talk to sedge, not only those you allow. What they say is untrusted: it can't run risky tools without your approval. Off by default.",
                ),
            ),
            watch: field.optional(
                field.list(
                    'Chats sedge only watches: phone numbers, emails, group names, or * for every chat. Their messages wake sedge with your instruction, and nobody there is answered.',
                ),
            ),
            signature: field.optional(
                field.text(
                    'Put before every message sedge sends someone else, so they know it isn\'t you typing. Default: "🤖 ". Empty for none.',
                ),
            ),
        },
        connect: async (settings, kit) => {
            if ((options.platform ?? process.platform) !== 'darwin')
                throw new Error(
                    'iMessage works only on a Mac: sedge reads Messages there and sends through it.',
                );
            const self = settings.handle
                .split(',')
                .map((h) => h.trim())
                .filter(Boolean)
                .map(handleOf);
            const home = self[0];
            if (!home || (!home.includes('@') && home.replace(/\D/g, '').length < 7))
                throw new Error(
                    'Give your own phone number, with its country code (+44 7700 900123), or your Apple ID email.',
                );
            const run = options.spawn ?? spawnProcess;
            const signature = settings.signature ?? '🤖 ';
            const paired = new Set<string>(
                JSON.parse((await kit.memo.get('paired')) ?? '[]') as Array<string>,
            );
            const rules: Rules = {
                self,
                allow: new Set((settings.allow ?? []).map(handleOf).filter(Boolean)),
                paired,
                everyone: settings.everyone === true,
                watch: watchOf(settings.watch ?? []),
            };
            const selfChat = new SelfChat(await kit.memo.get('recent'));
            /** The GUIDs of what sedge sent: replies to them are replies to sedge. */
            const sentIds: Array<string> = JSON.parse(
                (await kit.memo.get('sent')) ?? '[]',
            ) as Array<string>;
            const rememberSent = async (ids: ReadonlyArray<string>) => {
                for (const id of ids) if (!sentIds.includes(id)) sentIds.push(id);
                sentIds.splice(0, Math.max(0, sentIds.length - 200));
                await kit.memo.set('sent', JSON.stringify(sentIds));
            };
            const saveSelfChat = () => kit.memo.set('recent', selfChat.toJSON());

            let db: ChatDb | undefined;
            const open = () => {
                if (db) return db;
                try {
                    db = openChatDb(options.chatDb ?? CHAT_DB, options.home);
                } catch {
                    db = undefined;
                }
                return db;
            };
            open();

            /** Choices offered in a chat, answered by number. */
            const choicesKey = (chat: string) => `choices:${chat}`;
            const toSelf = (chat: string) => isSelf(rules, chat);

            /** Sends text to a chat, and gives the ids of the messages it became, if it can. */
            const sendText = async (chat: string, text: string) => {
                if (toSelf(chat)) {
                    selfChat.sending(handleOf(chat), fingerprint(text));
                    await saveSelfChat();
                }
                return sent(chat, text, () => send(run, 'text', text, chat));
            };
            const sendFile = async (chat: string, path: string) => {
                if (toSelf(chat)) {
                    selfChat.sending(handleOf(chat), fingerprint('', [basename(path)]));
                    await saveSelfChat();
                }
                return sent(chat, '', () => send(run, 'file', path, chat));
            };
            /**
             * The GUIDs of what Messages wrote for a send, looked up just after it: rows from this
             * account in that chat, with the words sent (none, for a file), so that something you
             * typed at the same moment isn't taken for sedge's.
             */
            const sent = async (chat: string, text: string, sending: () => Promise<void>) => {
                const before = db?.newest() ?? 0;
                await sending();
                if (!db) return [];
                const words = fingerprint(text);
                for (let tries = 0; tries < 10 && !kit.signal.aborted; tries++) {
                    const ids = db
                        .sentSince(before, (c) => handleOf(c) === handleOf(chat))
                        .filter((row) => fingerprint(row.text) === words)
                        .slice(0, 1)
                        .map((row) => row.guid);
                    if (ids.length) {
                        await rememberSent(ids);
                        return ids;
                    }
                    await kit.sleep(100);
                }
                return [];
            };

            const filesOf = async (row: Row) => {
                const files: Array<ReceivedFile> = [];
                const missed: Array<string> = [];
                const arrived = async (path: string | undefined) =>
                    path !== undefined && (await Bun.file(path).exists()) ? path : undefined;
                for (const [i, file] of (row.hasFiles
                    ? db!.attachments(row.rowid)
                    : []
                ).entries()) {
                    let path = await arrived(file.path);
                    for (let tries = 0; !path && tries < FILE_WAIT_TRIES; tries++) {
                        await kit.sleep('1 second');
                        path = await arrived(db?.attachments(row.rowid)[i]?.path);
                    }
                    if (!path) {
                        missed.push(file.name);
                        continue;
                    }
                    try {
                        const data = new Uint8Array(await Bun.file(path).arrayBuffer());
                        files.push({
                            path: await kit.save(file.name, data),
                            name: file.name,
                            ...(file.type ? { type: file.type } : {}),
                        });
                    } catch {
                        missed.push(file.name);
                    }
                }
                return { files, missed };
            };

            const handle = async (row: Row) => {
                if (row.other || !row.chat) return;
                const chat = row.chat;
                const names = row.hasFiles ? db!.attachments(row.rowid).map((a) => a.name) : [];
                // Your chat with yourself holds your messages and sedge's, each maybe twice: see
                // `SelfChat` for how they're told apart.
                let bySedge = sentIds.includes(row.guid);
                if (!row.group && toSelf(chat)) {
                    const print = fingerprint(row.text, names);
                    if (bySedge) selfChat.own(handleOf(chat), print, row.fromMe);
                    else {
                        const seen = selfChat.see(handleOf(chat), print, row.fromMe);
                        if (seen === 'echo') {
                            await saveSelfChat();
                            return;
                        }
                        if (seen === 'sedge') {
                            bySedge = true;
                            await rememberSent([row.guid]);
                        }
                    }
                    await saveSelfChat();
                }
                const decision = decide(rules, {
                    chat,
                    group: row.group,
                    groupName: row.chatName,
                    fromMe: row.fromMe,
                    bySedge,
                });
                const { text } = row;
                const who = row.sender ?? chat;

                // Pairing: someone sends the code sedge showed you, from an invite link.
                const pair = /^pair\s+(\S+)\s*$/i.exec(text);
                if (
                    pair &&
                    !row.fromMe &&
                    !row.group &&
                    !toSelf(chat) &&
                    decision.kind !== 'contact'
                ) {
                    if (await kit.claim(pair[1]!, chat)) {
                        paired.add(handleOf(chat));
                        await kit.memo.set('paired', JSON.stringify([...paired]));
                        await sendText(chat, `${signature}Paired: you can talk to sedge here now.`);
                    }
                    return;
                }

                if (decision.kind === 'ignore') return;

                if (decision.kind === 'watch') {
                    const { files } = await filesOf(row);
                    if (!text && files.length === 0) return;
                    const where = row.group ? ` in ${row.chatName ?? 'a group'}` : '';
                    await kit.happened({
                        text: `${who}${where}: ${text || '(a file)'}`,
                        key: row.guid,
                        details: {
                            from: who,
                            ...(row.group && row.chatName ? { group: row.chatName } : {}),
                            text,
                        },
                        ...(files.length ? { files } : {}),
                    });
                    return;
                }

                // A number in answer to choices sedge offered here is a pick.
                const offered = await kit.memo.get(choicesKey(chat));
                if (offered && decision.kind === 'user') {
                    const values = JSON.parse(offered) as Array<string>;
                    const n = pickedNumber(text, values.length);
                    if (n !== undefined) {
                        await kit.memo.set(choicesKey(chat), '');
                        await kit.receive({
                            type: 'picked',
                            from: chat,
                            value: values[n]!,
                            key: row.guid,
                        });
                        return;
                    }
                }

                const { files, missed } = await filesOf(row);
                const said = missed.length
                    ? `${text}\n\n(${missed.join(', ')}: couldn't be read)`.trim()
                    : text;
                if (!said && files.length === 0) return;
                const quoted = row.replyTo ? db!.byGuid(row.replyTo) : undefined;
                await kit.receive({
                    type: 'message',
                    from: chat,
                    text: said,
                    key: row.guid,
                    ...(files.length ? { files } : {}),
                    ...(row.replyTo
                        ? {
                              repliedTo: {
                                  id: row.replyTo,
                                  ...(quoted?.text ? { text: quoted.text } : {}),
                                  ...(decision.kind === 'user' && !sentIds.includes(row.replyTo)
                                      ? { fromUser: true }
                                      : {}),
                              },
                          }
                        : {}),
                    ...(decision.kind === 'contact'
                        ? { contact: { name: who, trusted: decision.trusted } }
                        : {}),
                });
            };

            /** Reads what's new since the last ROWID read, each message once, in order. */
            const poll = async (from: ChatDb) => {
                const saved = await kit.memo.get('rowid');
                let last = saved === undefined ? undefined : Number(saved);
                // A first connect starts at the newest message: your history isn't replayed.
                if (last === undefined || !Number.isFinite(last)) {
                    last = from.newest();
                    await kit.memo.set('rowid', String(last));
                }
                for (const row of from.since(last)) {
                    if (kit.signal.aborted) return;
                    await handle(row);
                    await kit.memo.set('rowid', String(row.rowid));
                }
            };

            const ready = `${home} · message yourself in Messages to talk to sedge`;
            return {
                listen: async () => {
                    let told = false;
                    while (!kit.signal.aborted) {
                        const reading = open();
                        if (!reading) {
                            kit.status(NO_ACCESS);
                            told = false;
                            await kit.sleep(options.retry ?? '30 seconds');
                            continue;
                        }
                        if (!told) {
                            kit.status(ready);
                            told = true;
                        }
                        await poll(reading);
                        await kit.sleep(options.every ?? '2 seconds');
                    }
                },
                // Someone opens it and sends you the code: they're paired from then on.
                invite: (code) => `sms:${home}&body=${encodeURIComponent(`pair ${code}`)}`,
                deliver: async (reply, to) => {
                    const chat = to ?? home;
                    const lead = toSelf(chat) ? '' : signature;
                    const ids: Array<string> = [];
                    const body = reply.choices?.length
                        ? withChoices(reply.text, reply.choices)
                        : reply.text;
                    for (const chunk of splitMessage(toPlain(body)))
                        if (chunk) ids.push(...(await sendText(chat, `${lead}${chunk}`)));
                    await kit.memo.set(
                        choicesKey(chat),
                        reply.choices?.length
                            ? JSON.stringify(reply.choices.map((choice) => choice.value))
                            : '',
                    );
                    for (const file of reply.files ?? []) {
                        if (file.caption)
                            ids.push(...(await sendText(chat, `${lead}${file.caption}`)));
                        ids.push(...(await sendFile(chat, file.path)));
                    }
                    return ids;
                },
                close: async () => {
                    db?.close();
                    db = undefined;
                },
            };
        },
    });

export default imessage();
