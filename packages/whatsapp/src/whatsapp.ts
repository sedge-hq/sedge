import { defineChannel, field, type ReceivedFile } from '@sedge-hq/kit';
import type * as BaileysModule from '@whiskeysockets/baileys';
import type { WAMessage, WASocket } from '@whiskeysockets/baileys';
import type { ILogger } from '@whiskeysockets/baileys/lib/Utils/logger';
import { memoAuthState } from './auth';
import { decide, digits, type Incoming, isSelf, numberOf, type Rules, watchOf } from './decide';
import { pickedNumber, splitMessage, toWhatsApp, withChoices } from './format';

/** Baileys talks a lot; sedge keeps its own status line instead. */
const quiet: ILogger = {
    level: 'silent',
    child: () => quiet,
    trace: () => undefined,
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
};

type Baileys = typeof BaileysModule;
type Socket = WASocket;

const IMAGE = /\.(png|jpe?g|gif|webp)$/i;
const VIDEO = /\.(mp4|mov|3gp)$/i;
const AUDIO = /\.(mp3|m4a|ogg|opus|aac|wav)$/i;

/** What's in a message: its words, and whether it carries a file. */
const contentOf = (baileys: Baileys, message: WAMessage) => {
    const content = baileys.normalizeMessageContent(message.message);
    const text =
        content?.conversation ??
        content?.extendedTextMessage?.text ??
        content?.imageMessage?.caption ??
        content?.videoMessage?.caption ??
        content?.documentMessage?.caption ??
        '';
    const media = content?.imageMessage
        ? { kind: 'photo', ext: 'jpg' }
        : content?.videoMessage
          ? { kind: 'video', ext: 'mp4' }
          : content?.audioMessage
            ? { kind: 'voice note', ext: 'ogg' }
            : content?.stickerMessage
              ? { kind: 'sticker', ext: 'webp' }
              : content?.documentMessage
                ? {
                      kind: 'document',
                      ext: '',
                      name: content.documentMessage.fileName ?? 'document',
                  }
                : undefined;
    const context = content?.extendedTextMessage?.contextInfo;
    return { text, media, context };
};

/**
 * WhatsApp as a sedge channel, on your own number: it joins as a linked device (like WhatsApp Web),
 * and you talk to sedge in "Message yourself". The people you list (or pair) can talk to it too,
 * each in a conversation of their own; open it to everyone if you want, untrusted. Chats it only
 * watches wake sedge for you and are never answered.
 *
 * It uses Baileys, an unofficial WhatsApp Web library: WhatsApp may ban numbers that use it, so a
 * second number is the safe choice.
 */
export default defineChannel({
    name: 'whatsapp',
    summary: 'your WhatsApp: message yourself to talk to sedge, and choose who else may',
    settings: {
        phone: field.text(
            'Your WhatsApp number, with its country code (+44 7700 900123). sedge links to it as a device, with a code you enter on your phone.',
        ),
        allow: field.optional(
            field.list(
                'Numbers that may talk to sedge, with their country codes. Each gets a conversation of their own, and sedge answers them from your number. Pairing with an invite adds people too.',
            ),
        ),
        everyone: field.optional(
            field.flag(
                "Let anyone who writes to you talk to sedge, not only the numbers you allow. What they say is untrusted: it can't run risky tools without your approval. Off by default.",
            ),
        ),
        watch: field.optional(
            field.list(
                'Chats sedge only watches: numbers, group names, or * for every chat. Their messages wake sedge with your instruction, and nobody there is answered.',
            ),
        ),
        signature: field.optional(
            field.text(
                'Put before every message sedge sends someone else, so they know it isn\'t you typing. Default: "🤖 ". Empty for none.',
            ),
        ),
    },
    connect: async (settings, kit) => {
        const baileys = await import('@whiskeysockets/baileys');
        const phone = digits(settings.phone);
        if (phone.length < 8)
            throw new Error('Give your number with its country code, like +44 7700 900123.');
        const signature = settings.signature ?? '🤖 ';
        const paired = new Set<string>(
            JSON.parse((await kit.memo.get('paired')) ?? '[]') as Array<string>,
        );
        const rules = (self: ReadonlyArray<string>): Rules => ({
            self,
            allow: new Set((settings.allow ?? []).map(digits).filter(Boolean)),
            paired,
            everyone: settings.everyone === true,
            watch: watchOf(settings.watch ?? []),
        });
        /** What sedge sent, so its own messages in "Message yourself" aren't read as yours. */
        const sent = new Set<string>();
        const remember = (id: string | null | undefined) => {
            if (!id) return;
            sent.add(id);
            if (sent.size > 500) sent.delete(sent.values().next().value!);
        };
        const groups = new Map<string, string>();
        let socket: Socket | undefined;
        let open = false;

        const self = () => {
            const user = socket?.user;
            return [user?.id, user?.lid]
                .filter((id): id is string => !!id)
                .map((id) => baileys.jidNormalizedUser(id));
        };
        const home = () =>
            self().find((id) => id.endsWith('@s.whatsapp.net')) ?? `${phone}@s.whatsapp.net`;

        const groupName = async (chat: string) => {
            if (!chat.endsWith('@g.us') || !socket) return undefined;
            if (!groups.has(chat)) {
                const meta = await socket.groupMetadata(chat).catch(() => undefined);
                if (meta?.subject) groups.set(chat, meta.subject);
            }
            return groups.get(chat);
        };

        const saveMedia = async (message: WAMessage) => {
            const { media } = contentOf(baileys, message);
            if (!media) return { files: [] as Array<ReceivedFile>, missed: undefined };
            const name =
                'name' in media && media.name
                    ? media.name
                    : `${media.kind.replace(' ', '-')}-${message.key.id ?? Date.now()}.${media.ext}`;
            try {
                const data = await baileys.downloadMediaMessage(message, 'buffer', {});
                return {
                    files: [{ path: await kit.save(name, new Uint8Array(data)), name }],
                    missed: undefined,
                };
            } catch (error) {
                return {
                    files: [],
                    missed: `${name} (${error instanceof Error ? error.message : String(error)})`,
                };
            }
        };

        const send = async (chat: string, text: string) => {
            const message = await socket!.sendMessage(chat, { text });
            remember(message?.key.id);
            return message?.key.id ?? undefined;
        };

        /** Choices offered in a chat, answered by number. */
        const choicesKey = (chat: string) => `choices:${chat}`;

        const handle = async (message: WAMessage) => {
            const key = message.key;
            if (!key.remoteJid || !key.id) return;
            const incoming: Incoming = {
                chat: key.remoteJid,
                chatAlt: key.remoteJidAlt,
                fromMe: key.fromMe === true,
                bySedge: sent.has(key.id),
                sender: key.participant ?? undefined,
                senderAlt: key.participantAlt,
            };
            const group = await groupName(incoming.chat);
            const decision = decide(rules(self()), incoming, group);
            const { text, context } = contentOf(baileys, message);
            const who =
                message.pushName ||
                ((numberOf(incoming.chatAlt) ?? numberOf(incoming.chat))
                    ? `+${numberOf(incoming.chatAlt) ?? numberOf(incoming.chat)}`
                    : 'Someone');

            // Pairing: someone sends the code sedge showed you, from an invite link.
            const pair = /^pair\s+(\S+)\s*$/i.exec(text);
            if (pair && !incoming.fromMe && !group && decision.kind !== 'contact') {
                if (await kit.claim(pair[1]!, incoming.chat)) {
                    paired.add(incoming.chat);
                    if (incoming.chatAlt) paired.add(incoming.chatAlt);
                    await kit.memo.set('paired', JSON.stringify([...paired]));
                    await send(
                        incoming.chat,
                        `${signature}Paired: you can talk to sedge here now.`,
                    );
                }
                return;
            }

            if (decision.kind === 'ignore') return;

            if (decision.kind === 'watch') {
                const where = group ? ` in ${group}` : '';
                const { files } = await saveMedia(message);
                await kit.happened({
                    text: `${who}${where}: ${text || '(a file)'}`,
                    key: `${incoming.chat}:${key.id}`,
                    details: {
                        from: who,
                        number: numberOf(incoming.senderAlt ?? incoming.chatAlt ?? incoming.chat),
                        ...(group ? { group } : {}),
                        text,
                    },
                    ...(files.length ? { files } : {}),
                });
                return;
            }

            // A number in answer to choices sedge offered here is a pick.
            const offered = await kit.memo.get(choicesKey(incoming.chat));
            if (offered && decision.kind === 'user') {
                const values = JSON.parse(offered) as Array<string>;
                const n = pickedNumber(text, values.length);
                if (n !== undefined) {
                    await kit.memo.set(choicesKey(incoming.chat), '');
                    await kit.receive({
                        type: 'picked',
                        from: incoming.chat,
                        value: values[n]!,
                        key: `${incoming.chat}:${key.id}`,
                    });
                    return;
                }
            }

            const { files, missed } = await saveMedia(message);
            if (missed) await send(incoming.chat, `I couldn't get ${missed}.`);
            if (!text && files.length === 0) return;
            const quoted = context?.stanzaId
                ? {
                      id: context.stanzaId,
                      ...(context.quotedMessage
                          ? {
                                text:
                                    context.quotedMessage.conversation ??
                                    context.quotedMessage.extendedTextMessage?.text ??
                                    undefined,
                            }
                          : {}),
                      ...(!sent.has(context.stanzaId) && decision.kind === 'user'
                          ? { fromUser: true }
                          : {}),
                  }
                : undefined;
            await kit.receive({
                type: 'message',
                from: incoming.chat,
                text,
                key: `${incoming.chat}:${key.id}`,
                ...(files.length ? { files } : {}),
                ...(quoted
                    ? {
                          repliedTo: {
                              id: quoted.id,
                              ...(quoted.text ? { text: quoted.text } : {}),
                              ...(quoted.fromUser ? { fromUser: true } : {}),
                          },
                      }
                    : {}),
                ...(decision.kind === 'contact'
                    ? { contact: { name: who, trusted: decision.trusted } }
                    : {}),
            });
        };

        /** One socket, until it closes. Pairs first if this computer isn't linked yet. */
        const session = async (): Promise<'again' | 'unlinked'> => {
            const auth = await memoAuthState(kit.memo);
            const sock = baileys.makeWASocket({
                auth: {
                    creds: auth.state.creds,
                    keys: baileys.makeCacheableSignalKeyStore(auth.state.keys, quiet),
                },
                logger: quiet,
                browser: baileys.Browsers.macOS('sedge'),
                // Your phone keeps its notifications: sedge doesn't show you as online.
                markOnlineOnConnect: false,
                syncFullHistory: false,
                shouldSyncHistoryMessage: () => false,
                getMessage: async () => undefined,
            });
            socket = sock;
            sock.ev.on('creds.update', () => void auth.saveCreds());
            let asked = false;
            return new Promise((resolve) => {
                const stop = () => void sock.end(undefined);
                kit.signal.addEventListener('abort', stop, { once: true });
                sock.ev.on('connection.update', (update) => {
                    if (update.qr && !sock.authState.creds.registered && !asked) {
                        asked = true;
                        sock.requestPairingCode(phone)
                            .then((code) => {
                                const shown = code.match(/.{1,4}/g)?.join('-') ?? code;
                                kit.status(
                                    `link it: on your phone, WhatsApp → Linked devices → Link a device → Link with phone number instead, and enter ${shown}`,
                                );
                            })
                            .catch((error: unknown) =>
                                kit.status(
                                    `couldn't get a code to link with: ${error instanceof Error ? error.message : String(error)}`,
                                ),
                            );
                    }
                    if (update.connection === 'open') {
                        open = true;
                        kit.status(`+${phone} · write to yourself in WhatsApp to talk to sedge`);
                    }
                    if (update.connection === 'close') {
                        open = false;
                        kit.signal.removeEventListener('abort', stop);
                        const status = (
                            update.lastDisconnect?.error as { output?: { statusCode?: number } }
                        )?.output?.statusCode;
                        resolve(
                            status === baileys.DisconnectReason.loggedOut ? 'unlinked' : 'again',
                        );
                    }
                });
                sock.ev.on('messages.upsert', ({ messages, type }) => {
                    // New messages only, not history coming in after linking.
                    if (type !== 'notify') return;
                    for (const message of messages)
                        void handle(message).catch((error: unknown) =>
                            kit.status(
                                `couldn't read a message: ${error instanceof Error ? error.message : String(error)}`,
                            ),
                        );
                });
            });
        };

        const chatFor = (to?: string) => {
            if (!socket || !open) throw new Error("WhatsApp isn't connected yet.");
            return to ?? home();
        };
        const toSomeoneElse = (chat: string) => !isSelf({ self: self() }, { chat });

        return {
            listen: async () => {
                while (!kit.signal.aborted) {
                    const ended = await session();
                    if (kit.signal.aborted) return;
                    if (ended === 'unlinked') {
                        const auth = await memoAuthState(kit.memo);
                        await auth.unlink();
                        kit.status('unlinked from your phone; linking again');
                    }
                    await kit.sleep('2 seconds');
                }
            },
            // Someone opens it and sends you the code: they're paired from then on.
            invite: (code) => `https://wa.me/${phone}?text=${encodeURIComponent(`pair ${code}`)}`,
            working: async (to) => {
                await socket?.sendPresenceUpdate('composing', chatFor(to));
            },
            deliver: async (reply, to) => {
                const chat = chatFor(to);
                const lead = toSomeoneElse(chat) ? signature : '';
                const ids: Array<string> = [];
                const body = reply.choices?.length
                    ? withChoices(reply.text, reply.choices)
                    : reply.text;
                for (const chunk of splitMessage(toWhatsApp(body))) {
                    const id = await send(chat, `${lead}${chunk}`);
                    if (id) ids.push(id);
                }
                await kit.memo.set(
                    choicesKey(chat),
                    reply.choices?.length
                        ? JSON.stringify(reply.choices.map((choice) => choice.value))
                        : '',
                );
                for (const file of reply.files ?? []) {
                    const name = file.path.split(/[\\/]/).pop() ?? 'file';
                    const caption = file.caption ? `${lead}${file.caption}` : undefined;
                    const content = IMAGE.test(name)
                        ? { image: { url: file.path }, ...(caption ? { caption } : {}) }
                        : VIDEO.test(name)
                          ? { video: { url: file.path }, ...(caption ? { caption } : {}) }
                          : AUDIO.test(name)
                            ? { audio: { url: file.path }, mimetype: Bun.file(file.path).type }
                            : {
                                  document: { url: file.path },
                                  fileName: name,
                                  mimetype: Bun.file(file.path).type || 'application/octet-stream',
                                  ...(caption ? { caption } : {}),
                              };
                    const message = await socket!.sendMessage(chat, content);
                    remember(message?.key.id);
                    if (message?.key.id) ids.push(message.key.id);
                }
                return ids;
            },
            close: async () => {
                await socket?.end(undefined);
            },
        };
    },
});
