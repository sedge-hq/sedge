import { Database } from 'bun:sqlite';
import type { Host } from '@sedge-hq/kit/effect';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { imessage, type Options } from './imessage';
import type { Spawn } from './send';

const ME = '+447700900001';
const SAM = '+447700900123';
const STRANGER = '+447700900555';

/** The part of Messages' schema the channel reads, as macOS has it. */
const SCHEMA = `
CREATE TABLE handle (ROWID INTEGER PRIMARY KEY AUTOINCREMENT UNIQUE, id TEXT NOT NULL, country TEXT, service TEXT NOT NULL, uncanonicalized_id TEXT, person_centric_id TEXT, UNIQUE (id, service));
CREATE TABLE chat (ROWID INTEGER PRIMARY KEY AUTOINCREMENT, guid TEXT UNIQUE NOT NULL, style INTEGER, state INTEGER, account_id TEXT, properties BLOB, chat_identifier TEXT, service_name TEXT, room_name TEXT, account_login TEXT, is_archived INTEGER DEFAULT 0, last_addressed_handle TEXT, display_name TEXT, group_id TEXT);
CREATE TABLE message (ROWID INTEGER PRIMARY KEY AUTOINCREMENT, guid TEXT UNIQUE NOT NULL, text TEXT, replace INTEGER DEFAULT 0, service_center TEXT, handle_id INTEGER DEFAULT 0, subject TEXT, country TEXT, attributedBody BLOB, version INTEGER DEFAULT 0, type INTEGER DEFAULT 0, service TEXT, account TEXT, account_guid TEXT, error INTEGER DEFAULT 0, date INTEGER, date_read INTEGER, date_delivered INTEGER, is_delivered INTEGER DEFAULT 0, is_finished INTEGER DEFAULT 0, is_from_me INTEGER DEFAULT 0, is_read INTEGER DEFAULT 0, cache_has_attachments INTEGER DEFAULT 0, item_type INTEGER DEFAULT 0, associated_message_guid TEXT, associated_message_type INTEGER DEFAULT 0, thread_originator_guid TEXT);
CREATE TABLE chat_message_join (chat_id INTEGER REFERENCES chat (ROWID) ON DELETE CASCADE, message_id INTEGER REFERENCES message (ROWID) ON DELETE CASCADE, message_date INTEGER DEFAULT 0, PRIMARY KEY (chat_id, message_id));
CREATE TABLE attachment (ROWID INTEGER PRIMARY KEY AUTOINCREMENT, guid TEXT UNIQUE NOT NULL, created_date INTEGER DEFAULT 0, filename TEXT, uti TEXT, mime_type TEXT, transfer_state INTEGER DEFAULT 0, is_outgoing INTEGER DEFAULT 0, transfer_name TEXT, total_bytes INTEGER DEFAULT 0);
CREATE TABLE message_attachment_join (message_id INTEGER REFERENCES message (ROWID) ON DELETE CASCADE, attachment_id INTEGER REFERENCES attachment (ROWID) ON DELETE CASCADE, UNIQUE(message_id, attachment_id));
`;

/** A chat.db of our own, written the way Messages writes it, while the channel reads it. */
class Messages {
    readonly db: Database;
    private n = 0;

    constructor(path: string) {
        this.db = new Database(path, { create: true });
        this.db.exec('PRAGMA journal_mode = WAL');
        this.db.exec(SCHEMA);
    }

    private handle(id: string) {
        this.db.run('INSERT OR IGNORE INTO handle (id, service) VALUES (?, ?)', [id, 'iMessage']);
        return this.db
            .query<{ r: number }, [string]>('SELECT ROWID AS r FROM handle WHERE id = ?')
            .get(id)!.r;
    }

    private chat(identifier: string, name?: string) {
        const group = identifier.startsWith('chat');
        const guid = `iMessage;${group ? '+' : '-'};${identifier}`;
        this.db.run(
            'INSERT OR IGNORE INTO chat (guid, style, chat_identifier, service_name, display_name) VALUES (?, ?, ?, ?, ?)',
            [guid, group ? 43 : 45, identifier, 'iMessage', name ?? ''],
        );
        return this.db
            .query<{ r: number }, [string]>('SELECT ROWID AS r FROM chat WHERE guid = ?')
            .get(guid)!.r;
    }

    /** A message in a chat: `from` is who wrote it, unless it's from this account. */
    write(m: {
        chat: string;
        text?: string | null;
        body?: Uint8Array;
        fromMe?: boolean;
        from?: string;
        groupName?: string;
        replyTo?: string;
        tapback?: boolean;
        file?: { path: string; name: string; type: string };
    }) {
        const guid = `MSG-${++this.n}`;
        const handle = m.fromMe ? 0 : this.handle(m.from ?? m.chat);
        this.db.run(
            'INSERT INTO message (guid, text, attributedBody, handle_id, is_from_me, service, date, cache_has_attachments, associated_message_type, thread_originator_guid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [
                guid,
                m.text === undefined ? null : m.text,
                m.body ?? null,
                handle,
                m.fromMe ? 1 : 0,
                'iMessage',
                Date.now(),
                m.file ? 1 : 0,
                m.tapback ? 2000 : 0,
                m.replyTo ?? null,
            ],
        );
        const rowid = this.db.query<{ r: number }, []>('SELECT last_insert_rowid() AS r').get()!.r;
        this.db.run('INSERT INTO chat_message_join (chat_id, message_id) VALUES (?, ?)', [
            this.chat(m.chat, m.groupName),
            rowid,
        ]);
        if (m.file) {
            this.db.run(
                'INSERT INTO attachment (guid, filename, mime_type, transfer_name) VALUES (?, ?, ?, ?)',
                [`AT-${rowid}`, m.file.path, m.file.type, m.file.name],
            );
            this.db.run(
                'INSERT INTO message_attachment_join (message_id, attachment_id) VALUES (?, last_insert_rowid())',
                [rowid],
            );
        }
        return guid;
    }
}

let dir: string;
let messages: Messages;
let memo: Map<string, string>;
let events: Array<Record<string, unknown>>;
let happened: Array<{ text: string }>;
let statuses: Array<string>;
let ran: Array<ReadonlyArray<string>>;
let claims: Array<[string, string]>;
let saved: Map<string, Uint8Array>;
let running: Array<{ stop: () => Promise<void> }>;

beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'sedge-imessage-'));
    messages = new Messages(join(dir, 'chat.db'));
    memo = new Map();
    events = [];
    happened = [];
    statuses = [];
    ran = [];
    claims = [];
    saved = new Map();
    running = [];
});

afterEach(async () => {
    for (const r of running) await r.stop();
    messages.db.close();
    await rm(dir, { recursive: true, force: true });
});

const host = (code = 'good'): Host => ({
    status: (line) => void statuses.push(line),
    memoGet: async (key) => memo.get(key),
    memoSet: async (key, value) => void memo.set(key, value),
    happened: async (h) => void happened.push(h),
    received: async (event) => void events.push(event as never),
    claim: async (given, account) => {
        claims.push([given, account]);
        return given === code;
    },
    save: async (name, data) => {
        saved.set(name, data);
        return `/saved/${name}`;
    },
});

/**
 * Messages, as osascript would drive it: what's sent shows up in chat.db as a row from this
 * account and, sent to yourself, as the copy that arrives too.
 */
const messagesApp: Spawn = async (argv) => {
    ran.push(argv);
    const [what, to] = argv.slice(argv.indexOf('--') + 1);
    const file = argv.some((a) => a.includes('POSIX file'));
    const row = file
        ? { file: { path: what!, name: what!.split('/').pop()!, type: 'image/png' }, text: '￼' }
        : { text: what! };
    messages.write({ chat: to!, fromMe: true, ...row });
    if (to === ME) messages.write({ chat: ME, from: ME, ...row });
    return { code: 0, stderr: '' };
};

const start = (settings: Record<string, unknown> = {}, options: Options = {}, code?: string) => {
    const plugin = imessage({
        chatDb: join(dir, 'chat.db'),
        home: dir,
        spawn: messagesApp,
        platform: 'darwin',
        every: 10,
        retry: 20,
        ...options,
    });
    const channel = plugin.start({ handle: ME, allow: [SAM], ...settings }, host(code));
    running.push(channel);
    return channel;
};

const until = async (ok: () => boolean, what = 'it') => {
    for (let waited = 0; !ok(); waited += 10) {
        if (waited > 3000) throw new Error(`timed out waiting for ${what}`);
        await Bun.sleep(10);
    }
};
const ready = () => until(() => memo.has('rowid'), 'the channel to read chat.db');
const texts = () => events.map((e) => e.text);

describe('reading Messages', () => {
    it('reads each new message once, from where it left off, and never your history', async () => {
        messages.write({ chat: ME, fromMe: true, text: 'from last year' });
        const first = start();
        await ready();
        const hello = messages.write({ chat: ME, fromMe: true, text: 'hello' });
        // The copy of it that arrives, as you are its recipient too.
        messages.write({ chat: ME, from: ME, text: 'hello' });
        messages.write({ chat: ME, fromMe: true, text: 'one more' });
        await until(() => events.length === 2);
        expect(events[0]).toEqual({ _tag: 'Message', from: ME, text: 'hello', key: hello });
        await first.stop();

        messages.write({ chat: ME, fromMe: true, text: 'while it was off' });
        start();
        await until(() => events.length === 3);
        messages.write({ chat: ME, from: ME, text: 'and after' });
        await until(() => events.length === 4);
        await Bun.sleep(50);
        expect(texts()).toEqual(['hello', 'one more', 'while it was off', 'and after']);
    });

    it('reads the words of a message that has them only in attributedBody', async () => {
        start();
        await ready();
        const utf8 = (text: string) => [...new TextEncoder().encode(text)];
        const body = new Uint8Array([
            0x04,
            0x0b,
            ...utf8('streamtyped'),
            0x84,
            0x84,
            0x08,
            ...utf8('NSString'),
            0x01,
            0x94,
            0x84,
            0x01,
            0x2b,
            utf8('hi 👋').length,
            ...utf8('hi 👋'),
            0x86,
        ]);
        // A message with no words anywhere (a sticker, say) is nothing to read.
        messages.write({ chat: ME, fromMe: true, text: null });
        const hi = messages.write({ chat: ME, fromMe: true, text: null, body });
        await until(() => events.length === 1);
        await Bun.sleep(50);
        expect(events).toEqual([{ _tag: 'Message', from: ME, text: 'hi 👋', key: hi }]);
    });

    it('skips tapbacks', async () => {
        start();
        await ready();
        messages.write({ chat: ME, fromMe: true, text: 'Loved "hello"', tapback: true });
        messages.write({ chat: ME, fromMe: true, text: 'real' });
        await until(() => events.length === 1);
        expect(texts()).toEqual(['real']);
    });

    it('saves the files you send, from where Messages keeps them', async () => {
        const folder = join(dir, 'Library', 'Messages', 'Attachments', 'ab');
        await mkdir(folder, { recursive: true });
        await writeFile(join(folder, 'IMG_1.jpeg'), new Uint8Array([0xff, 0xd8, 0xff, 7]));
        start();
        await ready();
        messages.write({
            chat: ME,
            fromMe: true,
            text: '￼what is this?',
            file: {
                path: '~/Library/Messages/Attachments/ab/IMG_1.jpeg',
                name: 'IMG_1.jpeg',
                type: 'image/jpeg',
            },
        });
        await until(() => events.length === 1);
        expect(events[0]).toMatchObject({
            text: 'what is this?',
            files: [{ path: '/saved/IMG_1.jpeg', name: 'IMG_1.jpeg', type: 'image/jpeg' }],
        });
        expect(saved.get('IMG_1.jpeg')).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 7]));
    });

    it("says what to do when it can't read chat.db, and reads it once it can", async () => {
        const channel = start({}, { chatDb: join(dir, 'later.db') });
        await until(() => statuses.some((s) => s.includes('Full Disk Access')));
        // Sending needs no access to read.
        await channel.deliver!({ text: 'still here' });
        expect(ran).toHaveLength(1);
        const later = new Messages(join(dir, 'later.db'));
        try {
            await until(() => memo.has('rowid'));
            later.write({ chat: ME, fromMe: true, text: 'now?' });
            await until(() => events.length === 1);
            expect(statuses.at(-1)).toContain('message yourself');
        } finally {
            await channel.stop();
            later.db.close();
        }
    });

    it('refuses to connect anywhere but a Mac', async () => {
        start({}, { platform: 'linux' });
        await until(() => statuses.length > 0);
        expect(statuses[0]).toContain('only on a Mac');
    });
});

describe("sedge's own messages", () => {
    it('are sent with the text as an argument, never in the script', async () => {
        const channel = start();
        await ready();
        const tricky = '" & (do shell script "touch /tmp/pwned") & "';
        await channel.deliver!({ text: tricky }, SAM);
        await channel.deliver!({ text: '-e oops' }, SAM);
        const [argv, second] = ran;
        expect(argv![0]).toBe('osascript');
        const script = argv!.slice(0, argv!.indexOf('--'));
        expect(script.join('\n')).not.toContain('pwned');
        expect(argv!.slice(argv!.indexOf('--') + 1)).toEqual([`🤖 ${tricky}`, SAM]);
        expect(second!.slice(0, second!.indexOf('--'))).toEqual(script);
        expect(second!.slice(second!.indexOf('--') + 1)).toEqual(['🤖 -e oops', SAM]);
    });

    it('are never read back as yours, even after a restart, and give their ids', async () => {
        const first = start({}, { every: 60_000 });
        await ready();
        const ids = await first.deliver!({ text: '**Done**: see [the docs](https://sedge.sh)' });
        expect(ran[0]!.slice(-2)).toEqual(['Done: see the docs (https://sedge.sh)', ME]);
        expect(ids).toEqual(['MSG-1']);
        await first.stop();

        // Read only after the restart, with nothing but the memo to go on.
        start();
        await Bun.sleep(100);
        expect(events).toEqual([]);
        messages.write({ chat: ME, fromMe: true, text: 'thanks' });
        await until(() => events.length === 1);
        await Bun.sleep(50);
        expect(texts()).toEqual(['thanks']);
    });

    it('turn into numbered choices, and a number back is the pick', async () => {
        const channel = start();
        await ready();
        await channel.deliver!({
            text: 'Run `rm -rf build`?',
            choices: [
                { label: 'Approve', value: 'yes' },
                { label: 'Deny', value: 'no' },
            ],
        });
        expect(ran[0]!.at(-2)).toBe(
            'Run rm -rf build?\n\n1. Approve\n2. Deny\n\nReply with a number.',
        );
        const two = messages.write({ chat: ME, fromMe: true, text: '2' });
        await until(() => events.length === 1);
        expect(events[0]).toEqual({ _tag: 'Picked', from: ME, value: 'no', key: two });
    });

    it('send files through Messages too', async () => {
        const channel = start({}, { every: 60_000 });
        await ready();
        const ids = await channel.deliver!({
            text: 'Here',
            files: [{ path: '/tmp/chart.png' }],
        });
        expect(ran[1]!.join('\n')).toContain('POSIX file (item 1 of argv)');
        expect(ran[1]!.slice(-2)).toEqual(['/tmp/chart.png', ME]);
        expect(ids).toHaveLength(2);
        await channel.stop();
        start();
        await Bun.sleep(100);
        expect(events).toEqual([]);
    });
});

describe('other people', () => {
    it('lets the people you allow talk to sedge, as contacts, and signs what it sends them', async () => {
        const channel = start();
        await ready();
        const asked = messages.write({ chat: SAM, text: 'Is he free at 3?' });
        messages.write({ chat: STRANGER, text: 'hello?' });
        messages.write({ chat: SAM, fromMe: true, text: 'what I wrote to Sam myself' });
        messages.write({ chat: SAM, text: 'thanks' });
        await until(() => events.length === 2);
        expect(events[0]).toEqual({
            _tag: 'Message',
            from: SAM,
            text: 'Is he free at 3?',
            key: asked,
            contact: { name: SAM, trusted: true },
        });
        await channel.deliver!({ text: 'He is, after 3.' }, SAM);
        expect(ran[0]!.slice(-2)).toEqual(['🤖 He is, after 3.', SAM]);
    });

    it('lets anyone in, untrusted, when the channel is open to everyone', async () => {
        start({ everyone: true });
        await ready();
        messages.write({ chat: STRANGER, text: 'hello?' });
        await until(() => events.length === 1);
        expect(events[0]).toMatchObject({ contact: { name: STRANGER, trusted: false } });
    });

    it('pairs whoever sends the code from an invite, and remembers them', async () => {
        const channel = start({}, {}, 'abc123');
        await ready();
        expect(await channel.invite!('abc123')).toBe(`sms:${ME}&body=pair%20abc123`);
        messages.write({ chat: STRANGER, text: 'pair wrong' });
        messages.write({ chat: STRANGER, text: 'pair abc123' });
        await until(() => ran.length === 1);
        expect(claims).toEqual([
            ['wrong', STRANGER],
            ['abc123', STRANGER],
        ]);
        expect(ran[0]!.slice(-2)).toEqual(['🤖 Paired: you can talk to sedge here now.', STRANGER]);
        await channel.stop();

        start();
        messages.write({ chat: STRANGER, text: 'hi, it is me' });
        await until(() => events.length === 1);
        expect(events[0]).toMatchObject({ contact: { name: STRANGER, trusted: true } });
    });

    it('wakes sedge for the chats it watches, and answers nobody there', async () => {
        start({ watch: ['Family', '+44 7700 900555'] });
        await ready();
        messages.write({
            chat: 'chat100',
            groupName: 'Family',
            from: '+447700900777',
            text: 'dinner at 7',
        });
        messages.write({
            chat: 'chat101',
            groupName: 'Work',
            from: '+447700900778',
            text: 'standup',
        });
        messages.write({ chat: STRANGER, text: 'are you there?' });
        await until(() => happened.length === 2);
        await Bun.sleep(50);
        expect(happened.map((h) => h.text)).toEqual([
            '+447700900777 in Family: dinner at 7',
            `${STRANGER}: are you there?`,
        ]);
        expect(events).toEqual([]);
        expect(ran).toEqual([]);
    });
});
