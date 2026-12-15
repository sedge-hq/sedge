import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { type KindInfo, type FieldInfo, officialKind } from '@sedge-hq/protocol';
import { Effect } from 'effect';
import { expect, it } from 'vitest';
import type { Daemon } from './client';
import type { WithDaemon } from './connection-tools';
import { configure } from './connectors';

const field = (name: string, extra: Partial<FieldInfo> = {}): FieldInfo => ({
    name,
    optional: false,
    secret: false,
    description: 'Set ' + name,
    ...extra,
});

async function walk(name: string, fields: FieldInfo[], answers: string[], query = '') {
    const pick = officialKind(name)!;
    const kind: KindInfo = {
        name,
        fields,
        type: pick.type,
        summary: pick.summary,
        origin: '@sedge-hq/' + pick.package,
    };
    const sent: unknown[] = [],
        log: string[] = [];
    const accounts: unknown[] = [];
    const run: WithDaemon = (use) =>
        Effect.runPromise(
            use({
                client: {
                    Connections: () => Effect.succeed([{ name }]),
                    Accounts: () => Effect.succeed(accounts),
                    Connect: (request: unknown) => {
                        sent.push(request);
                        return Effect.succeed({ invite: null });
                    },
                },
            } as unknown as Daemon['Service']),
        );
    const ctx = {
        ui: {
            notify: (text: string) => log.push(text),
            select: (title: string, rows: string[]) => {
                log.push(title, ...rows);
                const answer = answers.shift();
                if (!answer) return;
                const row = rows.find((label) => label.startsWith(answer));
                if (!row) throw new Error('Missing option ' + answer + ' in ' + rows.join(', '));
                return row;
            },
            input: () => answers.shift(),
            custom: () => answers.shift(),
        },
    } as unknown as ExtensionContext;
    await configure(
        ctx,
        kind,
        pick,
        run,
        async (_ctx, name, provider) => {
            accounts.push({ name, provider, scopes: ['repo'] });
        },
        query,
    );
    expect(answers).toHaveLength(0);
    return { sent, log };
}

it('starts a mentions-only draft from a Slack search and leaves out unrelated commands', async () => {
    const { sent, log } = await walk(
        'slack-activity',
        [
            field('channel'),
            field('events', {
                optional: true,
                choices: ['All activity', 'App mentions', 'Slash command'],
            }),
            field('command', { optional: true }),
        ],
        ['Channel', 'C123', 'Start watching'],
        'mentions in Slack',
    );
    expect(log).toContain('Events  ·  App mentions');
    expect(log.some((line) => line.startsWith('Command  ·'))).toBe(false);
    expect(sent).toMatchObject([{ settings: { channel: 'C123', events: 'App mentions' } }]);
});

it('keeps a fixed low battery alert from firing on unrelated computer events', async () => {
    const { sent } = await walk(
        'system',
        [
            field('events', { optional: true, choices: ['App changes', 'Low battery'] }),
            field('battery', { optional: true, input: 'number' }),
            field('apps', { optional: true, input: 'list' }),
            field('disk', { optional: true, input: 'number' }),
        ],
        [
            'Events',
            'App changes',
            'Apps',
            'Zoom',
            'Events',
            'Low battery',
            'Battery',
            '15',
            'When it happens',
            'Send a fixed alert',
            'Find a charger.',
            'Start watching',
        ],
    );
    expect(sent).toMatchObject([
        { settings: { events: 'Low battery', battery: 15 }, reaction: { send: 'Find a charger.' } },
    ]);
    expect(sent[0]).not.toHaveProperty('settings.apps');
});

it('lets someone create another rain alert, fix an invalid value and explain what to do', async () => {
    const { sent, log } = await walk(
        'weather',
        [
            field('location'),
            field('hours', { input: 'number', optional: true }),
            field('condition', { choices: ['Rain or snow', 'Temperature below'], optional: true }),
        ],
        [
            'Location',
            '51.51, -0.13',
            'Hours',
            'bad number',
            'Hours',
            '2',
            'Condition',
            'Temperature below',
            'When it happens',
            'Ask sedge',
            'Cover the plants',
            'Start watching',
        ],
    );
    expect(log.join(' ')).toContain('Enter a number for hours');
    expect(sent).toEqual([
        {
            name: 'weather-2',
            kind: 'weather',
            settings: { location: '51.51, -0.13', condition: 'Temperature below', hours: 2 },
            secrets: {},
            instruction: 'Cover the plants',
        },
    ]);
});
it('can switch from a draft instruction to a fixed alert without sending the draft to a model', async () => {
    const { sent } = await walk(
        'weather',
        [field('location')],
        [
            'Location',
            '51,0',
            'When it happens',
            'Ask sedge',
            'Decide if I should go out',
            'When it happens',
            'Send a fixed',
            '  Pack an umbrella.  ',
            'Watch  ·',
            'Stop after',
            'Start watching',
        ],
    );
    expect(sent).toEqual([
        {
            name: 'weather-2',
            kind: 'weather',
            settings: { location: '51,0' },
            secrets: {},
            instruction: null,
            once: true,
            reaction: { send: 'Pack an umbrella.' },
        },
    ]);
});
it('drops a pasted token when the user switches to browser sign-in', async () => {
    const provider = {
        name: 'github',
        title: 'GitHub',
        authorize: 'https://example.test/auth',
        token: 'https://example.test/token',
        scopes: ['repo'],
    };
    const { sent, log } = await walk(
        'github',
        [
            field('token', { optional: true, secret: true }),
            field('account', { optional: true, instead: 'token', account: [provider] }),
        ],
        ['Token', 'private-test-value', 'Account', 'Sign in to GitHub', 'Start watching'],
    );
    expect(log.join(' ')).not.toContain('private-test-value');
    expect(log.indexOf('Start watching')).toBeGreaterThan(log.indexOf('Cancel'));
    expect(sent).toEqual([
        expect.objectContaining({ settings: { account: 'github' }, secrets: {} }),
    ]);
});
it('does not create a connection when setup is canceled, even with all fields filled', async () => {
    const { sent } = await walk('weather', [field('location')], ['Location', '48,10', 'Cancel']);
    expect(sent).toEqual([]);
});
