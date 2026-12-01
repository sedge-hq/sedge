import { type Account, account, field, secret } from '@sedge-hq/kit';
import { google, microsoft, SCOPES } from '@sedge-hq/oauth';
import { ImapFlow } from 'imapflow';
import { simpleParser, type AddressObject, type ParsedMail } from 'mailparser';
import nodemailer from 'nodemailer';

/** The settings every kind in this package shares: which account, and how to reach it. */
export const ACCOUNT = {
    account: field.optional(
        account(
            'A Google (Gmail, Google Workspace) or Microsoft (Outlook.com, Microsoft 365) account to sign in with, instead of a password.',
            [google([SCOPES.gmail]), microsoft([SCOPES.outlookImap, SCOPES.outlookSmtp])],
        ),
    ),
    address: field.optional(
        field.text('The email address sedge logs in as. Default: the signed-in account’s.'),
    ),
    password: field.optional(
        secret(
            'Its password, when not signing in with an account. Gmail, iCloud, Yahoo and Fastmail want an app password, made in the account’s security settings, not your usual one.',
        ),
    ),
    imap: field.optional(
        field.text(
            'The IMAP server as host:port, when sedge doesn’t know your provider. Default: from the address (Gmail, iCloud, Fastmail, Yahoo, AOL, Zoho, GMX).',
        ),
    ),
    smtp: field.optional(
        field.text('The SMTP server as host:port, for sending. Default: from the address.'),
    ),
    username: field.optional(field.text('The login name, when it isn’t the address.')),
};

export interface AccountSettings {
    readonly account?: Account | undefined;
    readonly address?: string | undefined;
    readonly password?: string | undefined;
    readonly imap?: string | undefined;
    readonly smtp?: string | undefined;
    readonly username?: string | undefined;
}

const GMAIL = { imap: 'imap.gmail.com:993', smtp: 'smtp.gmail.com:465' };
const ICLOUD = { imap: 'imap.mail.me.com:993', smtp: 'smtp.mail.me.com:587' };
const FASTMAIL = { imap: 'imap.fastmail.com:993', smtp: 'smtp.fastmail.com:465' };

const OUTLOOK = { imap: 'outlook.office365.com:993', smtp: 'smtp.office365.com:587' };
/** The servers for an account signed in to with each provider. */
const SIGNED_IN: Record<string, { readonly imap: string; readonly smtp: string }> = {
    google: { imap: 'imap.gmail.com:993', smtp: 'smtp.gmail.com:465' },
    microsoft: OUTLOOK,
};

/** Servers of providers that let a mail client log in with an (app) password. */
const PROVIDERS: Record<string, { readonly imap: string; readonly smtp: string }> = {
    'gmail.com': GMAIL,
    'googlemail.com': GMAIL,
    'icloud.com': ICLOUD,
    'me.com': ICLOUD,
    'mac.com': ICLOUD,
    'fastmail.com': FASTMAIL,
    'fastmail.fm': FASTMAIL,
    'yahoo.com': { imap: 'imap.mail.yahoo.com:993', smtp: 'smtp.mail.yahoo.com:465' },
    'aol.com': { imap: 'imap.aol.com:993', smtp: 'smtp.aol.com:465' },
    'zoho.com': { imap: 'imap.zoho.com:993', smtp: 'smtp.zoho.com:465' },
    'gmx.com': { imap: 'imap.gmx.com:993', smtp: 'mail.gmx.com:465' },
    'gmx.net': { imap: 'imap.gmx.net:993', smtp: 'mail.gmx.net:465' },
};

export interface Server {
    readonly host: string;
    readonly port: number;
}

const domainOf = (address: string) => address.slice(address.lastIndexOf('@') + 1).toLowerCase();

/** The address it logs in and sends as: the one set, or the signed-in account's. */
export const addressOf = (settings: AccountSettings) => {
    const address = settings.address ?? settings.account?.address;
    if (!address)
        throw new Error(
            settings.account
                ? `The account "${settings.account.name}" didn't say its address: set address.`
                : 'Set address, the email address to log in as.',
        );
    return address;
};

/** How it logs in: with the signed-in account's current token, or the password. */
const login = async (settings: AccountSettings) => {
    const user = settings.username ?? addressOf(settings);
    if (settings.account) return { user, accessToken: await settings.account.token() };
    if (settings.password) return { user, pass: settings.password };
    throw new Error('Give a password, or sign in with a Google or Microsoft account (account).');
};

const parseServer = (text: string, port: number): Server => {
    const match = /^\[?([^\]]+?)\]?(?::(\d+))?$/.exec(text.trim());
    if (!match) throw new Error(`"${text}" isn't a server: give it as host or host:port.`);
    return { host: match[1]!, port: match[2] ? Number(match[2]) : port };
};

/** The server to use: the one set, or the provider's for the address. */
export const serverFor = (settings: AccountSettings, protocol: 'imap' | 'smtp'): Server => {
    const set = settings[protocol];
    const fallback = protocol === 'imap' ? 993 : 465;
    if (set) return parseServer(set, fallback);
    const domain = domainOf(addressOf(settings));
    const known = SIGNED_IN[settings.account?.provider ?? ''] ?? PROVIDERS[domain];
    if (!known)
        throw new Error(
            `sedge doesn't know the mail servers for ${domain}: set ${protocol} as host:port.`,
        );
    return parseServer(known[protocol], fallback);
};

/** A server on this machine (a bridge like Proton's, or a test server) may use its own certificate. */
const isLocal = (host: string) => host === 'localhost' || host === '::1' || host.startsWith('127.');

/** An IMAP client. TLS on 993; elsewhere it must upgrade with STARTTLS, unless it's on this machine. */
export const imapClient = async (settings: AccountSettings) => {
    const { host, port } = serverFor(settings, 'imap');
    const auth = await login(settings);
    const local = isLocal(host);
    return new ImapFlow({
        host,
        port,
        secure: port === 993,
        ...(port !== 993 && !local ? { doSTARTTLS: true } : {}),
        ...(local ? { tls: { rejectUnauthorized: false } } : {}),
        auth,
        logger: false,
        // Starts listening for new mail (IDLE) after a second of quiet, not imapflow's 15.
        autoIdleDelay: 1000,
    });
};

/** A connection for sending. TLS on 465; elsewhere STARTTLS is required, unless it's on this machine. */
export const smtpTransport = async (settings: AccountSettings) => {
    const { host, port } = serverFor(settings, 'smtp');
    const auth = await login(settings);
    const local = isLocal(host);
    return nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        requireTLS: port !== 465 && !local,
        ...(local ? { tls: { rejectUnauthorized: false } } : {}),
        auth:
            'accessToken' in auth
                ? { type: 'OAuth2' as const, user: auth.user, accessToken: auth.accessToken }
                : auth,
    });
};

// ── Reading mail ───────────────────────────────────────────────────────────────────────────────

export const parse = (source: Buffer | Uint8Array) => simpleParser(Buffer.from(source));

const addresses = (field: AddressObject | ReadonlyArray<AddressObject> | undefined) =>
    (field === undefined ? [] : Array.isArray(field) ? field : [field as AddressObject])
        .flatMap((object) => object.value)
        .flatMap((entry) => (entry.address ? [entry.address.toLowerCase()] : []));

/** Who it's from, lowercase. */
export const senderOf = (mail: ParsedMail) => addresses(mail.from)[0];

/** Everyone it was sent to (To, Cc and the envelope's Delivered-To), lowercase. */
export const recipientsOf = (mail: ParsedMail) => {
    const delivered = mail.headerLines
        .filter((line) => ['delivered-to', 'x-original-to'].includes(line.key))
        .map((line) =>
            line.line
                .slice(line.line.indexOf(':') + 1)
                .trim()
                .toLowerCase(),
        );
    return [...addresses(mail.to), ...addresses(mail.cc), ...delivered];
};

/** `"Name" <address>` as people read it. */
export const display = (field: AddressObject | ReadonlyArray<AddressObject> | undefined) =>
    (field === undefined ? [] : Array.isArray(field) ? field : [field as AddressObject])
        .flatMap((object) => object.value)
        .map((entry) =>
            entry.name ? `${entry.name} <${entry.address ?? ''}>` : (entry.address ?? ''),
        )
        .join(', ');

/**
 * Sent by a program rather than a person (an auto-reply, a bounce, sedge itself): answering it
 * could loop. RFC 3834's `Auto-Submitted`, and the older `Precedence` and `X-Autoreply`.
 */
export const isAutomatic = (mail: ParsedMail) => {
    const header = (name: string) => {
        const value = mail.headers.get(name);
        return typeof value === 'string' ? value.trim().toLowerCase() : '';
    };
    const submitted = header('auto-submitted');
    return (
        (submitted !== '' && submitted !== 'no') ||
        ['bulk', 'junk', 'auto_reply'].includes(header('precedence')) ||
        mail.headers.has('x-autoreply')
    );
};

/** What the sender wrote themselves: the reply without the earlier message quoted below it. */
export const ownWords = (text: string) => {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    const quoteFrom = (i: number) =>
        lines.slice(i).every((line) => line.startsWith('>') || line.trim() === '');
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!.trim();
        // "On Mon, 1 Dec 2026 at 09:00, sedge <…> wrote:", which clients sometimes wrap in two.
        const attribution = /^On\b.*\bwrote:$/.test(line)
            ? 1
            : /^On\b/.test(line) && /\bwrote:$/.test(lines[i + 1]?.trim() ?? '')
              ? 2
              : 0;
        if (attribution > 0 && quoteFrom(i + attribution))
            return lines.slice(0, i).join('\n').trim();
        if (line.startsWith('>') && quoteFrom(i)) return lines.slice(0, i).join('\n').trim();
    }
    return text.trim();
};

// ── Is it really from them? ────────────────────────────────────────────────────────────────────

interface Results {
    readonly authserv: string;
    readonly methods: ReadonlyArray<{
        readonly method: string;
        readonly result: string;
        readonly props: Readonly<Record<string, string>>;
    }>;
}

/** One `Authentication-Results` header (RFC 8601), with its comments taken out. */
export const parseResults = (value: string): Results | undefined => {
    let text = value.replace(/\r?\n[ \t]+/g, ' ');
    // Comments can nest: (google.com: domain of … (more)).
    for (let before = ''; before !== text;) {
        before = text;
        text = text.replace(/\([^()]*\)/g, ' ');
    }
    const [id, ...rest] = text.split(';').map((part) => part.trim());
    const authserv = id?.split(/\s+/)[0]?.toLowerCase();
    if (!authserv) return undefined;
    const methods = rest.flatMap((part) => {
        const [head, ...props] = part.split(/\s+/);
        const match = /^([\w.-]+)(?:\/[\d]+)?=([\w-]+)$/.exec(head ?? '');
        if (!match) return [];
        return [
            {
                method: match[1]!.toLowerCase(),
                result: match[2]!.toLowerCase(),
                props: Object.fromEntries(
                    props.flatMap((prop) => {
                        const eq = prop.indexOf('=');
                        return eq > 0
                            ? [
                                  [
                                      prop.slice(0, eq).toLowerCase(),
                                      prop.slice(eq + 1).replace(/^"|"$/g, ''),
                                  ],
                              ]
                            : [];
                    }),
                ),
            },
        ];
    });
    return { authserv, methods };
};

/** `Authentication-Results` headers, top first: the receiving server adds its own on top. */
export const resultsOf = (mail: ParsedMail) =>
    mail.headerLines
        .filter((line) => line.key === 'authentication-results')
        .flatMap((line) => {
            const parsed = parseResults(line.line.slice(line.line.indexOf(':') + 1));
            return parsed ? [parsed] : [];
        });

/** Relaxed alignment (DMARC's): one domain is the other or under it. */
const aligned = (a: string | undefined, b: string) => {
    const x = (a ?? '').replace(/^@/, '').replace(/^.*@/, '').toLowerCase();
    return x !== '' && (x === b || x.endsWith(`.${b}`) || b.endsWith(`.${x}`));
};

export type Verdict =
    | { readonly genuine: true; readonly authservs: ReadonlyArray<string> }
    | { readonly genuine: false; readonly why: string };

/**
 * Whether the sender's own domain vouched for this mail, going by what the user's mail server
 * found when it arrived. `From` alone can be forged by anyone, so a channel only believes mail
 * its server says passed DMARC, or DKIM signed by the sender's domain.
 *
 * `trusted` are the servers (authserv-ids) seen on the pairing mail. Their topmost results are
 * read, and anything below (a sender can add headers of their own) is ignored. Without `trusted`
 * (pairing itself), every result on the mail is read; it carries the code only the user has.
 */
export const verify = (mail: ParsedMail, trusted?: ReadonlyArray<string>): Verdict => {
    const all = resultsOf(mail);
    const sender = senderOf(mail);
    if (!sender) return { genuine: false, why: 'it has no sender' };
    if (all.length === 0)
        return {
            genuine: false,
            why: "the mail server didn't say whether it is genuine (no Authentication-Results)",
        };
    const domain = domainOf(sender);
    let results: ReadonlyArray<Results>;
    if (trusted) {
        if (!trusted.includes(all[0]!.authserv))
            return { genuine: false, why: `it wasn't checked by ${trusted.join(' or ')}` };
        const seen = new Set<string>();
        results = all.filter(
            (r) => trusted.includes(r.authserv) && !seen.has(r.authserv) && seen.add(r.authserv),
        );
    } else {
        results = all;
    }
    const methods = results.flatMap((r) => r.methods);
    const failed = methods.find(
        (m) =>
            (m.method === 'dmarc' && ['fail', 'quarantine', 'reject'].includes(m.result)) ||
            (m.method === 'dkim' &&
                m.result === 'fail' &&
                aligned(m.props['header.d'] ?? m.props['header.i'], domain)) ||
            (m.method === 'spf' && m.result === 'fail'),
    );
    if (failed) return { genuine: false, why: `${failed.method}=${failed.result}` };
    const passed = methods.some(
        (m) =>
            m.result === 'pass' &&
            ((m.method === 'dmarc' &&
                (m.props['header.from'] === undefined ||
                    aligned(m.props['header.from'], domain))) ||
                (m.method === 'dkim' &&
                    aligned(m.props['header.d'] ?? m.props['header.i'], domain))),
    );
    return passed
        ? { genuine: true, authservs: [...new Set(results.map((r) => r.authserv))] }
        : { genuine: false, why: `${domain} didn't vouch for it (no DMARC or DKIM pass)` };
};

/** A subject line from a reply's first line, without Markdown. */
export const subjectFrom = (text: string) => {
    const first =
        text
            .split('\n')
            .map((line) =>
                line
                    .replace(/^[#>*\-\s]+/, '')
                    .replace(/[*_`~]/g, '')
                    .trim(),
            )
            .find((line) => line !== '') ?? '';
    return first.length > 70 ? `${first.slice(0, 69).trimEnd()}…` : first || 'From sedge';
};

/** `Re: …`, once. */
export const reSubject = (subject: string | undefined) =>
    /^re:/i.test(subject ?? '') ? subject! : `Re: ${subject ?? ''}`.trimEnd();

/** Cuts text to `max` characters, saying so. */
export const clip = (text: string, max: number) =>
    text.length > max ? `${text.slice(0, max)}\n… (${text.length - max} more characters)` : text;
