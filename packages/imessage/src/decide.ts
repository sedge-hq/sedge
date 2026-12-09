/** A message as the channel sees it in Messages' database, before it decides who it's from. */
export interface Incoming {
    /** The chat: a person's handle (`+447700900123`, `sam@icloud.com`) or a group's id. */
    readonly chat: string;
    /** A group chat. */
    readonly group: boolean;
    /** A group's name, when it has one. */
    readonly groupName?: string | undefined;
    /** Sent from your account: by you on any of your devices, or by sedge. */
    readonly fromMe: boolean;
    /** Sent by sedge itself (see `SelfChat`). */
    readonly bySedge: boolean;
}

/** Who may do what on the channel, from its settings and the contacts paired since. */
export interface Rules {
    /** Your own handles: your chat with yourself is your chat with sedge. */
    readonly self: ReadonlyArray<string>;
    /** Handles that may talk to sedge, as `handleOf` gives them. */
    readonly allow: ReadonlySet<string>;
    /** Handles paired through an invite (`pair <code>`). */
    readonly paired: ReadonlySet<string>;
    /** Anyone else who writes may talk to sedge, untrusted. */
    readonly everyone: boolean;
    /** Chats whose messages wake sedge for you without answering them. */
    readonly watch: Watch;
}

export interface Watch {
    readonly all: boolean;
    readonly handles: ReadonlySet<string>;
    /** Group names, lowercased. */
    readonly groups: ReadonlySet<string>;
}

export type Decision =
    /** You, in your chat with yourself. */
    | { readonly kind: 'user' }
    /** Someone you let talk to sedge: answered in a conversation of their own. */
    | { readonly kind: 'contact'; readonly trusted: boolean }
    /** A chat sedge only watches: it wakes sedge for you, and nobody is answered. */
    | { readonly kind: 'watch' }
    | { readonly kind: 'ignore' };

const PHONE = /^\+?[\d\s().-]+$/;

/**
 * A handle as Messages keeps it, so two ways of writing one match: a number as `+` and its digits
 * (`+44 7700 900123` → `+447700900123`; give the country code), an address in lowercase.
 */
export const handleOf = (raw: string): string => {
    const handle = raw.trim();
    if (PHONE.test(handle) && /\d/.test(handle)) return `+${handle.replace(/\D/g, '')}`;
    return handle.toLowerCase();
};

const isHandle = (entry: string) =>
    entry.includes('@') || (PHONE.test(entry) && entry.replace(/\D/g, '').length >= 3);

/** Your own chat: the one with yourself, under any of your handles. */
export const isSelf = (rules: Pick<Rules, 'self'>, chat: string) =>
    rules.self.some((me) => handleOf(me) === handleOf(chat));

/**
 * What a message is: you talking to sedge, a contact who may, a chat sedge watches, or nothing
 * for sedge. Group chats are only ever watched; what you write to other people is never read.
 */
export const decide = (rules: Rules, message: Incoming): Decision => {
    if (message.bySedge) return { kind: 'ignore' };
    // Both copies of what you write to yourself are yours: `SelfChat` drops the second.
    if (!message.group && isSelf(rules, message.chat)) return { kind: 'user' };
    if (message.fromMe) return { kind: 'ignore' };
    if (message.group) {
        const watched =
            rules.watch.all ||
            (message.groupName !== undefined &&
                rules.watch.groups.has(message.groupName.trim().toLowerCase()));
        return watched ? { kind: 'watch' } : { kind: 'ignore' };
    }
    const handle = handleOf(message.chat);
    if (rules.paired.has(handle) || rules.allow.has(handle))
        return { kind: 'contact', trusted: true };
    if (rules.everyone) return { kind: 'contact', trusted: false };
    if (rules.watch.all || rules.watch.handles.has(handle)) return { kind: 'watch' };
    return { kind: 'ignore' };
};

/** The watch setting, as people write it: handles, group names, or `*` for every chat. */
export const watchOf = (entries: ReadonlyArray<string>): Watch => {
    const handles = new Set<string>();
    const groups = new Set<string>();
    let all = false;
    for (const entry of entries.map((e) => e.trim()).filter(Boolean)) {
        if (entry === '*') all = true;
        else if (isHandle(entry)) handles.add(handleOf(entry));
        else groups.add(entry.toLowerCase());
    }
    return { all, handles, groups };
};
