// The add and edit forms of Channels and Signals, as data: which fields a kind asks for, what's
// missing, and the Connect or UpdateSignal request the form makes. No NSH imports, so the tests
// can run it.
import {
    connectorValue,
    CONNECTOR_NAME,
    NAME_HINT,
    settingRequired,
    setupFields,
    suggestedSettings,
    alternateSetting,
} from '../../../packages/protocol/src/connector-catalog';
export { mainSetting, setupFields } from '../../../packages/protocol/src/connector-catalog';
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
    response: 'ask' | 'alert';
    alert: string;
    match: string;
    ignore: string;
    when: string;
    throttle: string;
    debounce: string;
    batch: string;
    once: boolean;
    triage: boolean;
    labels: string;
};

export const emptyForm = (kind: KindInfo, taken: string[] = [], search = ''): FormValues => {
    let name = kind.name;
    for (let n = 2; taken.includes(name); n++) name = `${kind.name}-${n}`;
    return {
        name,
        agent: 'main',
        settings: suggestedSettings(kind, search),
        instruction: '',
        response: 'ask',
        alert: '',
        match: '',
        ignore: '',
        when: '',
        throttle: '',
        debounce: '',
        batch: '',
        once: false,
        triage: false,
        labels: '',
    };
};

/** A setting that names a folder or file on this computer: it gets a Choose… button. */
export const isPathField = (kind: string, field: FieldInfo) =>
    !field.secret &&
    !(kind === 'mailbox' && field.name === 'folder') &&
    !(kind === 'onvif' && field.name === 'path') &&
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
        syslog: 'Storage is 90% full on the office printer',
        weather: 'Rain forecast for 6 pm today',
        bluesky: 'A new post about the spring book fair',
        uptime: 'example.org is back online',
        statuspage: 'Video calls recovered after a short interruption',
        feed: 'New article about growing herbs indoors',
        'home-assistant': 'binary_sensor.front_door changed from off to on',
        'npm-version': 'example-package changed from 1.0.0 to 1.1.0',
        'github-release': 'A new version is available for the garden app',
        'github-ci': 'Tests failed on the main branch',
        'web-page': 'The careers page has a new opening',
        'web-value': 'Price dropped from $65 to $49',
        stream: 'The greenhouse monitor has come back online',
        'calendar-changes': 'The weekly meeting moved to 3 pm',
        mailbox: 'New mail from the school about a field trip',
        'telegram-posts': 'A new class was announced in the group',
        'slack-channel': 'The team posted the launch date',
        'slack-activity': 'Someone pinned the new schedule',
        'discord-channel': 'A community event is starting soon',
        'matrix-room': 'The group picked a meeting time',
        'zulip-topic': 'The design review has a new comment',
        'rocketchat-channel': 'The community posted the meetup time',
        'mattermost-channel': 'The team shared this week’s goals',
        ftp: 'A scan arrived from the office printer',
        smtp: 'The printer is low on paper',
        onvif: 'Motion at the front door',
        modbus: 'Tank level changed from 45% to 50%',
        serial: 'Temperature sensor reading is 23°C',
        presence: 'the laptop left the network',
        system: 'The backup drive was connected',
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
    if (!CONNECTOR_NAME.test(values.name)) out.push(NAME_HINT);
    if (kind.type === 'signal' && values.response === 'alert' && !values.alert.trim())
        out.push('Enter a message to send.');
    const has = (f: string) => !!values.settings[f]?.trim();
    for (const field of setupFields(kind, values.settings)) {
        if (has(field.name)) {
            try {
                connectorValue(field, values.settings[field.name]!, kind.name);
            } catch (error) {
                out.push((error as Error).message);
            }
            continue;
        }
        if (!settingRequired(kind.name, kind.fields, field, has)) continue;
        if (field.instead) {
            out.push('Sign in or enter ' + field.instead + '.');
            continue;
        }
        if (kind.fields.some((g) => g.instead === field.name)) continue;
        out.push(`${field.name}: ${field.description}`);
    }
    return out;
}

export function setSetting(
    kind: KindInfo,
    previous: Record<string, string>,
    name: string,
    value: string,
) {
    const next = { ...previous, [name]: value };
    const other = alternateSetting(kind.name, kind.fields, name);
    if (value.trim() && other) delete next[other];
    return next;
}

/** The Connect request: settings and secrets apart (secrets go to the keychain), and the options set. */
export function connectRequest(kind: KindInfo, values: FormValues) {
    const settings: Record<string, unknown> = {};
    const secrets: Record<string, string> = {};
    for (const field of setupFields(kind, values.settings)) {
        const value = values.settings[field.name]?.trim();
        if (!value) continue;
        if (field.secret) secrets[field.name] = value;
        else settings[field.name] = connectorValue(field, value, kind.name);
    }
    const signal = kind.type === 'signal';
    const alert = signal && values.response === 'alert';
    const opt = (v: string) => (signal && v.trim() ? v.trim() : undefined);
    return {
        name: values.name.trim(),
        kind: kind.name,
        // Left out for sedge itself, as the daemon reads it.
        ...(values.agent && values.agent !== 'main' ? { agent: values.agent } : {}),
        settings,
        secrets,
        instruction: alert ? null : values.instruction.trim() || null,
        ...(alert ? { reaction: { send: values.alert.trim() } } : {}),
        match: opt(values.match),
        ignore: opt(values.ignore),
        when: opt(values.when),
        throttle: opt(values.throttle),
        debounce: alert ? undefined : opt(values.debounce),
        batch: alert ? undefined : opt(values.batch),
        ...(signal && values.once ? { once: true } : {}),
        triage: signal && !alert && values.triage ? true : undefined,
        labels: signal && !alert && list(values.labels).length ? list(values.labels) : undefined,
    };
}

// A simple alert must never overwrite a workflow's command, stored value or model options.
export function simpleResponse(c?: ConnectionInfo) {
    if (!c) return true;
    if (c.remember || c.debounce || c.batch || c.triage || c.labels?.length) return false;
    const reaction = c.reaction;
    return !reaction || !!(reaction.send && !reaction.run && !reaction.set && !reaction.wake);
}

/** The form for an existing signal, filled from what it does now. */
export const formFrom = (c: ConnectionInfo): FormValues => ({
    name: c.name,
    agent: c.agent ?? 'main',
    settings: {},
    instruction: c.instruction ?? '',
    response: simpleResponse(c) && c.reaction?.send ? 'alert' : 'ask',
    alert: c.reaction?.send ?? '',
    match: c.match ?? '',
    ignore: c.ignore ?? '',
    when: c.when ?? '',
    throttle: c.throttle ?? '',
    debounce: c.debounce ?? '',
    batch: c.batch ?? '',
    once: !!c.once,
    triage: !!c.triage,
    labels: (c.labels ?? []).join(', '),
});

/** The UpdateSignal request: only what changed, `null` for what was cleared. */
export function updateRequest(before: ConnectionInfo, values: FormValues) {
    const change: Record<string, unknown> = { name: before.name };
    if (values.once !== !!before.once) change.once = values.once;
    const simple = simpleResponse(before);
    if (simple && values.response === 'alert') {
        const send = values.alert.trim();
        if (send !== before.reaction?.send) change.reaction = { send };
    } else if (simple && before.reaction?.send) change.reaction = null;
    const text = (key: keyof FormValues & keyof ConnectionInfo) => {
        const now = String(values[key] ?? '').trim();
        const was = String(before[key] ?? '').trim();
        if (now !== was) change[key] = now || null;
    };
    for (const key of ['match', 'ignore', 'when', 'throttle'] as const) text(key);
    if (values.agent !== (before.agent ?? 'main'))
        change.agent = values.agent === 'main' ? null : values.agent;
    if (simple && values.response === 'alert') return change;
    for (const key of ['instruction', 'debounce', 'batch'] as const) text(key);
    if (values.triage !== !!before.triage) change.triage = values.triage;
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
