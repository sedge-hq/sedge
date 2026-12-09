import { Database } from 'bun:sqlite';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { decodeAttributedBody } from './typedstream';

/** Where Messages keeps every message on this Mac. */
export const CHAT_DB = join(homedir(), 'Library', 'Messages', 'chat.db');

/** A message, as read from `chat.db`. */
export interface Row {
    readonly rowid: number;
    readonly guid: string;
    /** Its words: `text`, else decoded from `attributedBody`; empty for none. */
    readonly text: string;
    readonly fromMe: boolean;
    /** Who wrote it, for a message that came in (`handle.id`). */
    readonly sender: string | undefined;
    /** The chat's identifier: a person's handle, or a group's id. */
    readonly chat: string | undefined;
    /** A group's name, when it has one. */
    readonly chatName: string | undefined;
    readonly group: boolean;
    readonly hasFiles: boolean;
    /** The message this one answers, in a thread (`thread_originator_guid`). */
    readonly replyTo: string | undefined;
    /** A tapback, a group rename, or anything else that isn't someone writing. */
    readonly other: boolean;
}

export interface Attachment {
    /** Where the file is, `~` expanded; `undefined` until it has arrived. */
    readonly path: string | undefined;
    readonly name: string;
    readonly type: string | undefined;
}

export interface ChatDb {
    /** The newest message's ROWID: where to start reading on a first connect. */
    readonly newest: () => number;
    /** Messages after this ROWID, oldest first. */
    readonly since: (rowid: number, limit?: number) => Array<Row>;
    readonly attachments: (rowid: number) => Array<Attachment>;
    /** Messages sent from this account after this ROWID, to the chats `isChat` picks. */
    readonly sentSince: (
        rowid: number,
        isChat: (chat: string) => boolean,
    ) => Array<{ guid: string; text: string }>;
    /** A message by its GUID: its words and whether it was yours. */
    readonly byGuid: (guid: string) => { text: string; fromMe: boolean } | undefined;
    readonly close: () => void;
}

/** `chat.style` for a group chat (45 is one person). */
const GROUP_STYLE = 43;

/** The words in `text` or `attributedBody`, without the placeholder an attachment leaves. */
const wordsOf = (text: string | null, body: Uint8Array | null) =>
    (text ?? (body ? decodeAttributedBody(body) : undefined) ?? '').replace(/￼/g, '').trim();

/**
 * Opens `chat.db` read-only: Messages keeps it in WAL mode, so reading works while it writes, and
 * nothing here can change it. Throws when it can't be read (no Full Disk Access, or no Messages
 * set up). Columns newer than macOS 11 are read only where they exist.
 */
export const openChatDb = (path: string = CHAT_DB, home: string = homedir()): ChatDb => {
    const db = new Database(path, { readonly: true });
    try {
        const columns = new Set(
            db
                .query<{ name: string }, []>('PRAGMA table_info(message)')
                .all()
                .map((c) => c.name),
        );
        // Without access, opening works and the first read fails: fail here, not later.
        if (columns.size === 0) throw new Error(`${path} has no messages table`);
        const col = (name: string, fallback = 'NULL') =>
            columns.has(name) ? `m.${name}` : fallback;
        const rows = db.query<
            {
                rowid: number;
                guid: string;
                text: string | null;
                body: Uint8Array | null;
                fromMe: number;
                sender: string | null;
                chat: string | null;
                chatName: string | null;
                style: number | null;
                files: number | null;
                replyTo: string | null;
                associated: number | null;
                itemType: number | null;
            },
            [number, number]
        >(`
            SELECT m.ROWID AS rowid, m.guid AS guid, m.text AS text,
                ${col('attributedBody')} AS body, m.is_from_me AS fromMe, h.id AS sender,
                c.chat_identifier AS chat, c.display_name AS chatName, c.style AS style,
                ${col('cache_has_attachments', '0')} AS files,
                ${col('thread_originator_guid')} AS replyTo,
                ${col('associated_message_type', '0')} AS associated,
                ${col('item_type', '0')} AS itemType
            FROM message m
            LEFT JOIN handle h ON h.ROWID = m.handle_id
            LEFT JOIN chat_message_join j ON j.message_id = m.ROWID
            LEFT JOIN chat c ON c.ROWID = j.chat_id
            WHERE m.ROWID > ?1
            GROUP BY m.ROWID
            ORDER BY m.ROWID
            LIMIT ?2
        `);
        const files = db.query<
            { path: string | null; name: string | null; type: string | null },
            [number]
        >(`
            SELECT a.filename AS path, a.transfer_name AS name, a.mime_type AS type
            FROM attachment a
            JOIN message_attachment_join j ON j.attachment_id = a.ROWID
            WHERE j.message_id = ?1
            ORDER BY a.ROWID
        `);
        const sent = db.query<
            { guid: string; text: string | null; body: Uint8Array | null; chat: string | null },
            [number]
        >(`
            SELECT m.guid AS guid, m.text AS text, ${col('attributedBody')} AS body,
                c.chat_identifier AS chat
            FROM message m
            JOIN chat_message_join j ON j.message_id = m.ROWID
            JOIN chat c ON c.ROWID = j.chat_id
            WHERE m.ROWID > ?1 AND m.is_from_me = 1
            ORDER BY m.ROWID
        `);
        const one = db.query<
            { text: string | null; body: Uint8Array | null; fromMe: number },
            [string]
        >(
            `SELECT m.text AS text, ${col('attributedBody')} AS body, m.is_from_me AS fromMe FROM message m WHERE m.guid = ?1`,
        );
        const newest = db.query<{ max: number | null }, []>(
            'SELECT MAX(ROWID) AS max FROM message',
        );
        const expand = (path: string) =>
            path === '~' ? home : path.startsWith('~/') ? join(home, path.slice(2)) : path;
        return {
            newest: () => newest.get()?.max ?? 0,
            since: (rowid, limit = 100) =>
                rows.all(rowid, limit).map((r) => ({
                    rowid: r.rowid,
                    guid: r.guid,
                    text: wordsOf(r.text, r.body),
                    fromMe: r.fromMe === 1,
                    sender: r.sender ?? undefined,
                    chat: r.chat ?? r.sender ?? undefined,
                    chatName: r.chatName?.trim() || undefined,
                    group: r.style === GROUP_STYLE || /^chat\d+$/.test(r.chat ?? ''),
                    hasFiles: (r.files ?? 0) !== 0,
                    replyTo: r.replyTo ?? undefined,
                    other: (r.associated ?? 0) !== 0 || (r.itemType ?? 0) !== 0,
                })),
            attachments: (rowid) =>
                files.all(rowid).map((a) => ({
                    path: a.path ? expand(a.path) : undefined,
                    name: a.name || (a.path ? basename(a.path) : 'file'),
                    type: a.type ?? undefined,
                })),
            sentSince: (rowid, isChat) =>
                sent
                    .all(rowid)
                    .filter((r) => r.chat !== null && isChat(r.chat))
                    .map((r) => ({ guid: r.guid, text: wordsOf(r.text, r.body) })),
            byGuid: (guid) => {
                const r = one.get(guid);
                return r ? { text: wordsOf(r.text, r.body), fromMe: r.fromMe === 1 } : undefined;
            },
            close: () => db.close(),
        };
    } catch (error) {
        db.close();
        throw error;
    }
};
