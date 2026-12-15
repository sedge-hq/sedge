// The add and edit forms of Channels and Signals, as data: which fields a kind asks for, what's
// missing, and the Connect or UpdateSignal request the form makes. No NSH imports, so the tests
// can run it.
import type { Account, ConnectionInfo, FieldInfo, KindInfo } from './store';

/** The screen that shows a connection: one whose kind is missing is on both. */
export const screenOf = (type: ConnectionInfo['type']): 'channels' | 'signals' =>
    type === 'channel' ? 'channels' : 'signals';

/**
 * The screen for a problem with a connection, or with an account: the screen of what uses the
 * account, Channels first (that's how sedge reaches you).
 */
export function problemScreen(
    about: { name: string | null; account: string | null },
    connections: ReadonlyArray<Pick<ConnectionInfo, 'name' | 'type'>>,
    accounts: ReadonlyArray<{ name: string; usedBy: string[] }>,
): 'channels' | 'signals' {
    const names = about.name
        ? [about.name]
        : (accounts.find((a) => a.name === about.account)?.usedBy ?? []);
    return connections.some((c) => names.includes(c.name) && screenOf(c.type) === 'channels')
        ? 'channels'
        : 'signals';
}

/** What the form holds: each setting by name, and the signal's own options. */
export type FormValues = {
    name: string;
    /** The agent that handles it: `main` is sedge itself. */
    agent: string;
    settings: Record<string, string>;
    instruction: string;
    match: string;
    ignore: string;
    when: string;
    throttle: string;
    debounce: string;
    batch: string;
    triage: boolean;
    labels: string;
};

export const emptyForm = (kind: KindInfo, taken: string[] = []): FormValues => {
    let name = kind.name;
    for (let n = 2; taken.includes(name); n++) name = `${kind.name}-${n}`;
    return {
        name,
        agent: 'main',
        settings: {},
        instruction: '',
        match: '',
        ignore: '',
        when: '',
        throttle: '',
        debounce: '',
        batch: '',
        triage: false,
        labels: '',
    };
};

/** Keep the mailbox destination visible when connecting, including for Gmail labels. */
export const mainSetting = (kind: string, field: FieldInfo) =>
    !field.optional ||
    !!field.account ||
    !!field.instead ||
    (kind === 'mcp' && (field.name === 'tool' || field.name === 'arguments')) ||
    (kind === 'mailbox' && field.name === 'folder');

/** A setting that names a folder or file on this computer: it gets a Choose… button. */
export const isPathField = (kind: string, field: FieldInfo) =>
    !field.secret &&
    !(kind === 'mailbox' && field.name === 'folder') &&
    (/^(path|folder|dir|directory|root|cwd)$/i.test(field.name) ||
        /^(the|a) (folder|directory)\b/i.test(field.description));

/** Long descriptions are help text under the field; short ones fit as its placeholder. */
export const isLongHelp = (field: FieldInfo) => field.description.length > 60;

/** A believable test event for a signal of `kind`, or a neutral one. */
export function testExample(kind: string): string {
    const examples: Record<string, string> = {
        files: 'report.pdf was added to the folder',
        webhook: '{"status":"failed","branch":"main"}',
        command: "the command's output changed",
        mcp: 'New from github/list_issues: Crash on save',
        syslog: 'sshd: Failed password for root from 10.0.0.5',
        presence: 'the laptop left the network',
        system: 'disk usage is at 91%',
        github: 'CI failed on main',
        web: 'the page changed: new release 2.4.0',
        mqtt: 'home/door/front: open',
        mail: 'New mail from billing@example.com: Invoice 1042',
        calendar: 'Standup starts in 10 minutes',
        clock: 'It is 12:00',
    };
    return examples[kind] ?? 'Text for a test event';
}

const list = (text: string) =>
    text
        .split(',')
        .map((l) => l.trim())
        .filter(Boolean);

/** The message that asks sedge to write a channel or signal of your own, with what you searched for. */
export const customRequest = (type: 'channel' | 'signal', query: string) =>
    `Make a ${type} for ${query.trim()}`;

/** What the form still needs before it can connect, in words; empty when nothing is missing. */
export function missing(kind: KindInfo, values: FormValues): string[] {
    const out: string[] = [];
    if (!/^[a-z0-9][a-z0-9-]*$/i.test(values.name)) out.push('A name: letters, digits and dashes.');
    const has = (f: string) => !!values.settings[f]?.trim();
    for (const field of kind.fields) {
        if (field.optional || has(field.name)) continue;
        // A sign-in given instead of a token, or the token instead of the sign-in, will do.
        if (field.instead && has(field.instead)) continue;
        if (kind.fields.some((g) => g.instead === field.name && has(g.name))) continue;
        out.push(`${field.name}: ${field.description}`);
    }
    return out;
}

/** The Connect request: settings and secrets apart (secrets go to the keychain), and the options set. */
export function connectRequest(kind: KindInfo, values: FormValues) {
    const settings: Record<string, string> = {};
    const secrets: Record<string, string> = {};
    for (const field of kind.fields) {
        const value = values.settings[field.name]?.trim();
        if (!value) continue;
        (field.secret ? secrets : settings)[field.name] = value;
    }
    const signal = kind.type === 'signal';
    const opt = (v: string) => (signal && v.trim() ? v.trim() : undefined);
    return {
        name: values.name.trim(),
        kind: kind.name,
        // Left out for sedge itself, as the daemon reads it.
        ...(values.agent && values.agent !== 'main' ? { agent: values.agent } : {}),
        settings,
        secrets,
        instruction: values.instruction.trim() || null,
        match: opt(values.match),
        ignore: opt(values.ignore),
        when: opt(values.when),
        throttle: opt(values.throttle),
        debounce: opt(values.debounce),
        batch: opt(values.batch),
        triage: signal && values.triage ? true : undefined,
        labels: signal && list(values.labels).length ? list(values.labels) : undefined,
    };
}

/** The form for an existing signal, filled from what it does now. */
export const formFrom = (c: ConnectionInfo): FormValues => ({
    name: c.name,
    agent: c.agent ?? 'main',
    settings: {},
    instruction: c.instruction ?? '',
    match: c.match ?? '',
    ignore: c.ignore ?? '',
    when: c.when ?? '',
    throttle: c.throttle ?? '',
    debounce: c.debounce ?? '',
    batch: c.batch ?? '',
    triage: !!c.triage,
    labels: (c.labels ?? []).join(', '),
});

/** The UpdateSignal request: only what changed, `null` for what was cleared. */
export function updateRequest(before: ConnectionInfo, values: FormValues) {
    const change: Record<string, unknown> = { name: before.name };
    const text = (key: keyof FormValues & keyof ConnectionInfo) => {
        const now = String(values[key] ?? '').trim();
        const was = String(before[key] ?? '').trim();
        if (now !== was) change[key] = now || null;
    };
    for (const key of [
        'instruction',
        'match',
        'ignore',
        'when',
        'throttle',
        'debounce',
        'batch',
    ] as const)
        text(key);
    if (values.triage !== !!before.triage) change.triage = values.triage;
    // null gives it back to sedge itself.
    if (values.agent !== (before.agent ?? 'main'))
        change.agent = values.agent === 'main' ? null : values.agent;
    const labels = list(values.labels);
    if (labels.join(',') !== (before.labels ?? []).join(','))
        change.labels = labels.length ? labels : null;
    return change;
}

/** A named value's name, as the daemon takes it. */
export const validValueName = (name: string) => /^[a-z][a-z0-9_-]{0,63}$/i.test(name);

/** What a named value field holds, as the value to set: JSON when it reads as JSON, else the text. */
export function parseValue(text: string): unknown {
    const t = text.trim();
    try {
        return JSON.parse(t);
    } catch {
        return t;
    }
}

/** A named value as its field shows it: a string as itself, anything else as JSON. */
export const valueText = (value: unknown) =>
    typeof value === 'string' ? value : JSON.stringify(value);

/**
 * What an account is for, on its card: the kinds it was signed in for, or else the kinds that sign
 * in with its provider, or else the connections that use it. Empty when nothing says.
 */
export const accountFor = (
    account: Pick<Account, 'provider' | 'usedBy' | 'for'> & Partial<Pick<Account, 'scopes'>>,
    kinds: ReadonlyArray<Pick<KindInfo, 'name' | 'fields'>>,
): string[] => {
    if (account.for?.length) return [...account.for];
    const byProvider = kinds
        .filter((k) =>
            k.fields.some((f) =>
                (f.account ?? []).some(
                    (p) =>
                        p.name === account.provider &&
                        (!account.scopes ||
                            (p.scopes ?? []).every((s) => account.scopes!.includes(s))),
                ),
            ),
        )
        .map((k) => k.name);
    return byProvider.length ? byProvider : [...account.usedBy];
};
