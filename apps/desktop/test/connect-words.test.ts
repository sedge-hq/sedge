import { describe, expect, it } from 'vitest';
import {
    accountFor,
    connectRequest,
    emptyForm,
    formFrom,
    isPathField,
    mainSetting,
    missing,
    setSetting,
    problemScreen,
    screenOf,
    testExample,
    updateRequest,
} from '../src/connect-words';
import type { ConnectionInfo, KindInfo } from '../src/store';

const files: KindInfo = {
    name: 'files',
    type: 'signal',
    summary: 'Files added, changed or removed in a folder',
    origin: '@sedge-hq/local',
    fields: [
        { name: 'path', description: 'The folder to watch', secret: false, optional: false },
        { name: 'glob', description: 'Only files matching this', secret: false, optional: true },
    ],
};
it('shows the device field up front, and keeps the hardware address out of a named service watch', () => {
    const device: KindInfo = {
        ...files,
        name: 'presence',
        fields: [
            {
                name: 'events',
                description: 'Choose',
                secret: false,
                optional: true,
                choices: ['Network device', 'AirPlay device'],
            },
            { name: 'device', description: 'Address or name', secret: false, optional: true },
            { name: 'mac', description: 'Hardware address', secret: false, optional: true },
        ],
    };
    const form = emptyForm(device);
    expect(device.fields.every((f) => mainSetting(device.name, f))).toBe(true);
    expect(missing(device, form)[0]).toContain('address');
    form.settings.mac = '00:11:22:33:44:55';
    expect(missing(device, form)).toEqual([]);
    form.settings.events = 'AirPlay device';
    expect(missing(device, form)[0]).toContain('Bonjour');
    form.settings.device = 'Kitchen';
    expect(connectRequest(device, form).settings).toEqual({
        events: 'AirPlay device',
        device: 'Kitchen',
    });
    expect(emptyForm(device, [], 'AirPlay speaker').settings).toEqual({ events: 'AirPlay device' });
});
it('does not connect to all Slack activity after a mention search or send a hidden command', () => {
    const slack: KindInfo = {
        name: 'slack-activity',
        origin: '@sedge-hq/slack',
        type: 'signal',
        summary: 'Slack activity',
        fields: [
            {
                name: 'events',
                description: 'Choose events',
                secret: false,
                optional: true,
                choices: ['All activity', 'App mentions', 'Slash command'],
            },
            { name: 'command', description: 'Which command?', secret: false, optional: true },
        ],
    };
    const form = emptyForm(slack, [], 'Slack slash command');
    expect(missing(slack, form)).toEqual(['command: Which command?']);
    form.settings.command = '/triage';
    expect(missing(slack, form)).toEqual([]);
    form.settings.events = 'App mentions';
    expect(connectRequest(slack, form).settings).toEqual({ events: 'App mentions' });
    expect(emptyForm(slack, [], 'Slack mentions').settings).toEqual({ events: 'App mentions' });
    expect(emptyForm(slack).settings).toEqual({});
});

const telegram: KindInfo = {
    name: 'telegram',
    type: 'channel',
    summary: 'Chat on Telegram',
    origin: '@sedge-hq/telegram',
    fields: [
        {
            name: 'token',
            description: 'The bot token from BotFather',
            secret: true,
            optional: false,
        },
    ],
};

describe('the add form', () => {
    it('switches between computer alerts without requiring or saving unrelated settings', () => {
        const kind: KindInfo = {
            ...files,
            name: 'system',
            fields: [
                {
                    name: 'events',
                    optional: true,
                    choices: ['Low battery', 'App changes'],
                    secret: false,
                    description: 'Choose events',
                },
                {
                    name: 'apps',
                    optional: true,
                    input: 'list',
                    secret: false,
                    description: 'Select apps',
                },
                {
                    name: 'battery',
                    optional: true,
                    input: 'number',
                    secret: false,
                    description: 'Percent',
                },
            ],
        };
        const form = emptyForm(kind, []);
        form.settings = { events: 'App changes', battery: 'bad number' };
        expect(missing(kind, form)).toEqual(['apps: Select apps']);
        form.settings.apps = 'Zoom';
        expect(missing(kind, form)).toEqual([]);
        expect(connectRequest(kind, form).settings).toEqual({
            events: 'App changes',
            apps: ['Zoom'],
        });
        form.settings.events = 'Low battery';
        form.settings.battery = '15';
        expect(connectRequest(kind, form).settings).toEqual({ events: 'Low battery', battery: 15 });
    });

    it('asks for what a kind needs, and a usable name', () => {
        const form = emptyForm(files, ['files']);
        expect(form.name).toBe('files-2');
        expect(missing(files, form)).toEqual(['path: The folder to watch']);
        expect(missing(files, { ...form, name: 'bad name' })).toContain(
            'Start with a lowercase letter. Use up to 32 lowercase letters, numbers and dashes.',
        );
    });

    it('offers a folder chooser for a path, not for a secret', () => {
        expect(isPathField(files.name, files.fields[0]!)).toBe(true);
        expect(isPathField(telegram.name, telegram.fields[0]!)).toBe(false);
    });

    it('keeps the mail folder visible and never offers a local folder chooser for a Gmail label', () => {
        const field = {
            name: 'folder',
            description: 'The folder to watch. Default: INBOX.',
            optional: true,
            secret: false,
        };
        expect(mainSetting('mailbox', field)).toBe(true);
        expect(isPathField('mailbox', field)).toBe(false);
        expect(isPathField('files', field)).toBe(true);
        expect(mainSetting('mailbox', { ...field, name: 'attachments' })).toBe(false);
    });

    it('sends secrets apart from settings, so they go to the keychain', () => {
        const request = connectRequest(telegram, {
            ...emptyForm(telegram),
            settings: { token: ' 123:abc ' },
        });
        expect(request.secrets).toEqual({ token: '123:abc' });
        expect(request.settings).toEqual({});
        expect(request.throttle).toBeUndefined();
    });

    it("sends a signal's filters and the agent's instruction", () => {
        const request = connectRequest(files, {
            ...emptyForm(files),
            name: 'legendnet',
            settings: { path: 'X:\\LegendNetProd' },
            instruction: 'Tell me what changed',
            debounce: '2m',
            labels: 'deploy, report ',
        });
        expect(request).toMatchObject({
            name: 'legendnet',
            kind: 'files',
            settings: { path: 'X:\\LegendNetProd' },
            instruction: 'Tell me what changed',
            debounce: '2m',
            labels: ['deploy', 'report'],
        });
    });

    it('takes a sign-in instead of a token', () => {
        const github: KindInfo = {
            ...files,
            name: 'github',
            fields: [
                { name: 'token', description: 'A token', secret: true, optional: false },
                {
                    name: 'account',
                    description: 'A GitHub account',
                    secret: false,
                    optional: false,
                    instead: 'token',
                },
            ],
        };
        expect(missing(github, { ...emptyForm(github), settings: { account: 'me' } })).toEqual([]);
    });
});

describe('the edit form', () => {
    const before: ConnectionInfo = {
        name: 'legendnet',
        kind: 'files',
        type: 'signal',
        status: 'watching',
        running: true,
        instruction: 'Tell me what changed',
        throttle: '5m',
        labels: ['deploy'],
    };

    it('sends only a fixed message, keeps the filters and can switch back to the agent', () => {
        const ask = { ...before, labels: [] };
        const values = {
            ...formFrom(ask),
            response: 'alert' as const,
            alert: '  Check the folder.  ',
            debounce: '1h',
            triage: true,
        };
        const request = connectRequest(files, values);
        expect(request.reaction).toEqual({ send: 'Check the folder.' });
        expect(request.instruction).toBeNull();
        expect(request.throttle).toBe('5m');
        expect(request.triage).toBeUndefined();
        expect(request.debounce).toBeUndefined();
        expect(missing(files, { ...values, alert: '    ', settings: { path: '/tmp' } })).toEqual([
            'Enter a message to send.',
        ]);
        expect(updateRequest(ask, values)).toEqual({
            name: before.name,
            reaction: request.reaction,
        });
        const alerted = { ...ask, reaction: { send: 'Check the folder.' } };
        expect(formFrom(alerted).response).toBe('alert');
        expect(updateRequest(alerted, formFrom(alerted))).toEqual({ name: before.name });
        expect(updateRequest(alerted, { ...formFrom(alerted), response: 'ask' })).toEqual({
            name: before.name,
            reaction: null,
        });
    });
    it('can keep or clear one-time mode without touching the alert or changing its filters', () => {
        const alert = {
            ...before,
            labels: [],
            reaction: { send: 'Check the folder.' },
            once: true,
        };
        const form = formFrom(alert);
        expect(connectRequest(files, form).once).toBe(true);
        expect(updateRequest(alert, form)).toEqual({ name: alert.name });
        expect(updateRequest(alert, { ...form, once: false })).toEqual({
            name: alert.name,
            once: false,
        });
    });
    it('leaves a custom reaction intact when changing a filter', () => {
        const advanced = {
            ...before,
            labels: [],
            reaction: { send: 'Ready', set: { done: true }, wake: true },
        };
        expect(formFrom(advanced).response).toBe('ask');
        expect(updateRequest(advanced, { ...formFrom(advanced), throttle: '1m' })).toEqual({
            name: before.name,
            throttle: '1m',
        });
    });
    it('changes only what was edited, and clears what was emptied', () => {
        const values = { ...formFrom(before), throttle: '', instruction: 'Summarise the changes' };
        expect(updateRequest(before, values)).toEqual({
            name: 'legendnet',
            instruction: 'Summarise the changes',
            throttle: null,
        });
    });
});

describe('test events', () => {
    it('suggests one that fits the kind, else a neutral one', () => {
        expect(testExample('files')).toMatch(/added to the folder/);
        expect(testExample('mssql-table')).toBe('Text for a test event');
    });
});

describe('where a connection is shown', () => {
    const connections = [
        { name: 'telegram', type: 'channel' },
        { name: 'ci', type: 'signal' },
        { name: 'mailbox', type: 'signal' },
        { name: 'email', type: 'channel' },
    ] as const;
    const accounts = [
        { name: 'github', usedBy: ['ci'] },
        { name: 'google', usedBy: ['mailbox', 'email'] },
        { name: 'spare', usedBy: [] },
    ];
    const opens = (name: string | null, account: string | null = null) =>
        problemScreen({ name, account }, connections, accounts);

    it('opens Channels for a channel and Signals for a signal', () => {
        expect(screenOf('channel')).toBe('channels');
        expect(screenOf('signal')).toBe('signals');
        expect(opens('telegram')).toBe('channels');
        expect(opens('ci')).toBe('signals');
    });

    it("opens the screen of what uses an account that's signed out", () => {
        expect(opens(null, 'github')).toBe('signals');
        expect(opens(null, 'google')).toBe('channels');
        expect(opens(null, 'spare')).toBe('signals');
    });
});

describe('what an account is for, on its card', () => {
    const kinds = [
        { name: 'x-publisher', fields: [] },
        {
            name: 'mail',
            fields: [{ name: 'login', account: [{ name: 'google', title: 'Google' }] }],
        },
    ] as unknown as KindInfo[];

    it('names the kinds it was signed in for, so two X accounts read apart', () => {
        expect(accountFor({ provider: 'x', usedBy: [], for: ['x-publisher'] }, kinds)).toEqual([
            'x-publisher',
        ]);
    });

    it('else the kinds that sign in with its provider, else what uses it', () => {
        expect(accountFor({ provider: 'google', usedBy: ['inbox'] }, kinds)).toEqual(['mail']);
        expect(accountFor({ provider: 'x', usedBy: ['my-x'] }, kinds)).toEqual(['my-x']);
        expect(accountFor({ provider: 'x', usedBy: [] }, kinds)).toEqual([]);
    });
});

it('keeps long channel IDs intact and uses the plugin’s actual types for flags, lists and numbers', () => {
    const field = { optional: true, secret: false, description: '' };
    const kind: KindInfo = {
        ...files,
        fields: [
            { ...field, name: 'id' },
            { ...field, name: 'network', input: 'flag' },
            { ...field, name: 'senders', input: 'list' },
            { ...field, name: 'seconds', input: 'number' },
            { ...field, name: 'mode', choices: ['brief', 'full'] },
        ],
    };
    const settings = {
        id: '0042226785676345799',
        network: 'false',
        senders: ' 10.0.0.12, 10.0.0.31, ',
        seconds: '0',
        mode: 'brief',
    };
    const form = { ...emptyForm(kind), settings };
    expect(missing(kind, form)).toEqual([]);
    expect(connectRequest(kind, form).settings).toEqual({
        id: settings.id,
        network: false,
        senders: ['10.0.0.12', '10.0.0.31'],
        seconds: 0,
        mode: 'brief',
    });
    expect(missing(kind, { ...form, settings: { seconds: 'twenty' } }).join()).toContain('number');
    expect(connectRequest(kind, emptyForm(kind)).settings).toEqual({});
});

it('offers an actionable alternative when neither mail sign-in nor password is set', () => {
    const mail: KindInfo = {
        ...telegram,
        name: 'email',
        fields: ['account', 'address', 'password'].map((name) => ({
            name,
            description: name,
            secret: name === 'password',
            optional: true,
        })),
    };
    const form = emptyForm(mail);
    expect(missing(mail, form)).toHaveLength(2);
    const signedIn = setSetting(
        mail,
        { address: 'a@example.org', password: 'changed-my-mind' },
        'account',
        'work',
    );
    expect(missing(mail, { ...form, settings: signedIn })).toEqual([]);
    expect(connectRequest(mail, { ...form, settings: signedIn }).secrets).toEqual({});
    const byPassword = setSetting(mail, signedIn, 'password', 'local');
    expect(connectRequest(mail, { ...form, settings: byPassword }).settings).toEqual({
        address: 'a@example.org',
    });
});
it('keeps public release watches account-free and requires one way to sign in for private watches', () => {
    const github: KindInfo = {
        ...files,
        name: 'github',
        fields: [
            { name: 'token', description: 'token', optional: true, secret: true },
            {
                name: 'account',
                description: 'sign-in',
                instead: 'token',
                optional: true,
                secret: false,
            },
        ],
    };
    const form = emptyForm(github);
    expect(missing(github, form)).toEqual(['Sign in or enter token.']);
    expect(missing(github, { ...form, settings: { account: 'my-login' } })).toEqual([]);
    expect(missing(github, { ...form, settings: { token: 'abc' } })).toEqual([]);
    const releases = {
        ...github,
        name: 'github-release',
        fields: github.fields.map(({ instead: _instead, ...rest }) => rest),
    };
    expect(missing(releases, form)).toEqual([]);
});
