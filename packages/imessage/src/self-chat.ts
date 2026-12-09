/**
 * Who wrote what in your chat with yourself, where every message is yours.
 *
 * Messages keeps a message you send yourself as up to two rows: the one you sent
 * (`is_from_me = 1`) and, because you are also its recipient, the copy that arrived
 * (`is_from_me = 0`). Whether the second appears depends on the device that sent it and the macOS
 * version, so neither row can be relied on alone. And sedge's own answers, sent from this Mac to
 * your handle, land in the same chat in the same two shapes, indistinguishable by their columns.
 *
 * So the chat is read by content:
 * - Before sedge sends to your chat, it notes what it's about to send (`sending`). The first row of
 *   each direction with that content is sedge's, and skipped. Notes are kept with the channel's
 *   memo, so a restart between sending and reading doesn't turn sedge's answer into your message.
 *   (Once a send is done, the GUIDs Messages gave it are kept too, and a row with one of those is
 *   sedge's whatever its content.)
 * - A row of yours that matches one of yours just read in the other direction is its second copy,
 *   and skipped. The same words twice in the same direction are two messages, and both count.
 *
 * Content is the text, trimmed, and the names of the files with it. The cost: if you type exactly
 * what sedge sent you within ten minutes, that one message is taken for sedge's.
 */
export class SelfChat {
    private entries: Array<Entry>;

    constructor(
        saved?: string,
        private readonly now: () => number = Date.now,
    ) {
        this.entries = parse(saved);
    }

    /** sedge is about to send this to your chat: its rows are sedge's, not yours. */
    sending(chat: string, print: string) {
        this.prune();
        this.entries.push({ chat, print, by: 'sedge', seen: [], at: this.now() });
    }

    /**
     * What a row in your chat is: `sedge`'s own, an `echo` (the second copy of one of yours), or
     * a `new` message from you.
     */
    see(chat: string, print: string, fromMe: boolean): 'sedge' | 'echo' | 'new' {
        this.prune();
        const sedge = this.find('sedge', chat, print, fromMe, SEDGE_TTL);
        if (sedge) {
            sedge.seen.push(fromMe);
            return 'sedge';
        }
        const echo = this.find('user', chat, print, fromMe, ECHO_WINDOW);
        if (echo) {
            echo.seen.push(fromMe);
            return 'echo';
        }
        this.entries.push({ chat, print, by: 'user', seen: [fromMe], at: this.now() });
        return 'new';
    }

    /**
     * A row already known to be sedge's (by its GUID): uses up the note `sending` left for its
     * direction, so that note can't take one of yours later.
     */
    own(chat: string, print: string, fromMe: boolean) {
        this.prune();
        this.find('sedge', chat, print, fromMe, SEDGE_TTL)?.seen.push(fromMe);
    }

    /** For the channel's memo. */
    toJSON(): string {
        this.prune();
        return JSON.stringify(this.entries);
    }

    /** The oldest note of `by`'s with this content, not yet read in this direction, recent enough. */
    private find(by: Entry['by'], chat: string, print: string, fromMe: boolean, within: number) {
        const now = this.now();
        return this.entries.find(
            (e) =>
                e.by === by &&
                e.chat === chat &&
                e.print === print &&
                !e.seen.includes(fromMe) &&
                now - e.at <= within,
        );
    }

    private prune() {
        const now = this.now();
        this.entries = this.entries
            .filter((e) => e.seen.length < 2 && now - e.at <= SEDGE_TTL)
            .slice(-LIMIT);
    }
}

/** What a message is, for telling copies apart: its text, trimmed, and its files' names. */
export const fingerprint = (text: string, files: ReadonlyArray<string> = []) =>
    [text.replace(/￼/g, '').trim(), ...files.toSorted()].join('\n');

interface Entry {
    readonly chat: string;
    readonly print: string;
    readonly by: 'sedge' | 'user';
    /** The directions (`is_from_me`) a row of it was read in. */
    readonly seen: Array<boolean>;
    readonly at: number;
}

const SEDGE_TTL = 10 * 60_000;
const ECHO_WINDOW = 2 * 60_000;
const LIMIT = 200;

const parse = (saved: string | undefined): Array<Entry> => {
    try {
        const entries = JSON.parse(saved ?? '[]') as unknown;
        return Array.isArray(entries) ? (entries as Array<Entry>) : [];
    } catch {
        return [];
    }
};
