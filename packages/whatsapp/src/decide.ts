/** A message as the channel sees it, before it decides who it's from. */
export interface Incoming {
    /** The chat: a person's (`<number>@s.whatsapp.net`, or `<id>@lid`) or a group's (`@g.us`). */
    readonly chat: string;
    /** The chat's other address, when WhatsApp gives both (a number for a `@lid` chat). */
    readonly chatAlt?: string | undefined;
    /** Sent from this account: by you on another device, or by sedge. */
    readonly fromMe: boolean;
    /** Sent by sedge itself (its id is one sedge sent). */
    readonly bySedge: boolean;
    /** For a group: who in it wrote, and their other address. */
    readonly sender?: string | undefined;
    readonly senderAlt?: string | undefined;
}

/** Who may do what on the channel, from its settings and the contacts paired since. */
export interface Rules {
    /** Your own addresses (number and `@lid`): "Message yourself" is your chat with sedge. */
    readonly self: ReadonlyArray<string>;
    /** Numbers that may talk to sedge, digits only. */
    readonly allow: ReadonlySet<string>;
    /** Chats paired through an invite (`pair <code>`), as their addresses. */
    readonly paired: ReadonlySet<string>;
    /** Anyone else who writes may talk to sedge, untrusted. */
    readonly everyone: boolean;
    /** Chats whose messages wake sedge for you without answering them. */
    readonly watch: Watch;
}

export interface Watch {
    readonly all: boolean;
    readonly numbers: ReadonlySet<string>;
    /** Group names, lowercased. */
    readonly groups: ReadonlySet<string>;
}

export type Decision =
    /** You, in "Message yourself". */
    | { readonly kind: 'user' }
    /** Someone you let talk to sedge: answered in a conversation of their own. */
    | { readonly kind: 'contact'; readonly trusted: boolean }
    /** A chat sedge only watches: it wakes sedge for you, and nobody is answered. */
    | { readonly kind: 'watch' }
    | { readonly kind: 'ignore' };

const GROUP = /@g\.us$/;

/** The number in an address (`447700900123:4@s.whatsapp.net` → `447700900123`); not for `@lid`. */
export const numberOf = (address: string | undefined): string | undefined => {
    if (!address?.endsWith('@s.whatsapp.net')) return undefined;
    return address.split('@')[0]!.split(':')[0]!.replace(/\D/g, '') || undefined;
};

/** A number as people write it (`+44 7700 900123`, `07700…` won't do: give the country code). */
export const digits = (number: string) => number.replace(/\D/g, '');

/** The same person, whichever form their address takes (`…:4@…` is one of their devices). */
const same = (a: string | undefined, b: string) =>
    !!a && a.replace(/:\d+@/, '@') === b.replace(/:\d+@/, '@');

/** Your own chat: "Message yourself", under either of your addresses. */
export const isSelf = (rules: Pick<Rules, 'self'>, message: Pick<Incoming, 'chat' | 'chatAlt'>) =>
    rules.self.some((me) => same(message.chat, me) || same(message.chatAlt, me));

/**
 * What a message is: you talking to sedge, a contact who may, a chat sedge watches, or nothing
 * for sedge. Group chats are only ever watched; your own messages to others are never read.
 */
export const decide = (rules: Rules, message: Incoming, groupName?: string): Decision => {
    if (message.bySedge) return { kind: 'ignore' };
    if (isSelf(rules, message)) return message.fromMe ? { kind: 'user' } : { kind: 'ignore' };
    if (message.fromMe) return { kind: 'ignore' };
    if (GROUP.test(message.chat)) {
        const watched =
            rules.watch.all ||
            (groupName !== undefined && rules.watch.groups.has(groupName.trim().toLowerCase()));
        return watched ? { kind: 'watch' } : { kind: 'ignore' };
    }
    const numbers = [numberOf(message.chat), numberOf(message.chatAlt)].filter(
        (n): n is string => n !== undefined,
    );
    const paired = [message.chat, message.chatAlt].some(
        (address) => address !== undefined && rules.paired.has(address),
    );
    if (paired || numbers.some((n) => rules.allow.has(n)))
        return { kind: 'contact', trusted: true };
    if (rules.everyone) return { kind: 'contact', trusted: false };
    if (rules.watch.all || numbers.some((n) => rules.watch.numbers.has(n)))
        return { kind: 'watch' };
    return { kind: 'ignore' };
};

/** The watch setting, as people write it: numbers, group names, or `*` for every chat. */
export const watchOf = (entries: ReadonlyArray<string>): Watch => {
    const numbers = new Set<string>();
    const groups = new Set<string>();
    let all = false;
    for (const entry of entries.map((e) => e.trim()).filter(Boolean)) {
        if (entry === '*') all = true;
        else if (/^\+?[\d\s().-]{6,}$/.test(entry)) numbers.add(digits(entry));
        else groups.add(entry.toLowerCase());
    }
    return { all, numbers, groups };
};
