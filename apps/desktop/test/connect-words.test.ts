import { describe, expect, it } from 'vitest';
import {
    accountFor,
    connectRequest,
    emptyForm,
    formFrom,
    isPathField,
    mainSetting,
    missing,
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
    it('asks for what a kind needs, and a usable name', () => {
        const form = emptyForm(files, ['files']);
        expect(form.name).toBe('files-2');
        expect(missing(files, form)).toEqual(['path: The folder to watch']);
        expect(missing(files, { ...form, name: 'bad name' })).toContain(
            'A name: letters, digits and dashes.',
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
