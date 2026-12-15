import { describe, expect, it, vi } from 'vitest';
import {
    OFFICIAL_KINDS,
    connectorList,
    connectorTopic,
    connectorValue,
    mainSetting,
    searchConnectors,
    setupFields,
    suggestedSettings,
} from './connector-catalog';
import { findPackages, packageSpec } from './setup-words';

describe('connector discovery', () => {
    it('offers recent replies on Slack channels and hides the option for a specific thread', () => {
        const reply = { name: 'includeReplies', optional: true, secret: false };
        const watch = { name: 'slack-channel', origin: '@sedge-hq/slack', fields: [reply] };
        expect(connectorTopic('missed Slack replies')?.name).toBe(watch.name);
        expect(mainSetting(watch.name, reply)).toBe(true);
        const channel = 'https://example.slack.com/archives/C123';
        expect(setupFields(watch, { channel })).toEqual([reply]);
        expect(setupFields(watch, { channel: channel + '/p1746538383000004' })).toEqual([]);
        expect(
            setupFields(watch, {
                channel: channel + '/p1746538383000004?thread_ts=1746538383.000002&cid=C123',
            }),
        ).toEqual([]);
    });

    it('keeps general help searches out of the connector directory', () => {
        for (const q of [
            'apps',
            'charge',
            'terminal',
            'daily',
            'price',
            'git',
            'test',
            'telegr',
            'models',
        ]) {
            expect(connectorTopic(q), q).toBeUndefined();
        }
        expect(connectorTopic('watch a folder')?.name).toBe('files');
        expect(connectorTopic('watch Slack')?.name).toBe('slack-channel');
        expect(connectorTopic('chat on Slack')?.name).toBe('slack');
        expect(connectorTopic('low battery')?.name).toBe('system');
    });

    it('gives each recipe exactly one unambiguous install target', () => {
        expect(new Set(OFFICIAL_KINDS.map((k) => k.name)).size).toEqual(OFFICIAL_KINDS.length);
        for (const k of OFFICIAL_KINDS) {
            expect(packageSpec(k.name)).toBe('@sedge-hq/' + k.package);
            expect(searchConnectors(k.name)[0]).toEqual(k);
            expect(connectorList(k.name).split('\n')[1]?.trim().split(' ')[0]).toBe(k.name);
            if (k.type === 'signal') expect(k.example?.length).toBeGreaterThan(10);
        }
        expect(packageSpec('local')).toBe('@sedge-hq/local');
        expect(packageSpec('@company/team-chat')).toBe('@company/team-chat');
        expect(packageSpec('./telegram')).toBe('./telegram');
    });
    it('distinguishes following a conversation from chatting with sedge', () => {
        const first = (query: string) => searchConnectors(query)[0]?.name;
        expect(first('watch Slack')).toBe('slack-channel');
        expect(first('chat on Slack')).toBe('slack');
        expect(first('monitor Matrix')).toBe('matrix-room');
        expect(first('listen to a room on Matrix')).toBe('matrix-room');
        expect(first('follow Telegram posts')).toBe('telegram-posts');
        expect(first('Telegram channel')).toBe('telegram-posts');
        expect(first('new messages in Discord')).toBe('discord-channel');
        expect(first('new posts on Discord')).toBe('discord-channel');
        expect(first('send me a message on Discord')).toBe('discord');
        expect(first('watch email')).toBe('mailbox');
        expect(first('read my emails')).toBe('mailbox');
        expect(first('talk via Telegram')).toBe('telegram');
        expect(first('email')).toBe('email');
        expect(first('follow Slack mentions')).toBe('slack-activity');
        expect(searchConnectors('watch Slack', 'channel')[0]?.name).toBe('slack');
        expect(connectorList('watch Slack')).toMatch(/^Signals\n  slack-channel\s/);
        expect(connectorList('watch Slack')).toContain('\n\nChannels\n  slack ');
        expect(connectorList()).toMatch(/^Channels\n  telegram\s/);
    });
    it('finds the right task even when someone does not know the package', () => {
        expect(connectorList('notify me when the price drops')).toContain('web-value');
        expect(connectorList('rain')).toContain('weather');
        expect(connectorList('onvif')).toContain('onvif');
        expect(searchConnectors('discord', 'signal').map((s) => s.name)).toEqual([
            'discord-channel',
        ]);
        expect(searchConnectors('discord', 'channel').map((s) => s.name)).toEqual(['discord']);
        expect(connectorList('nothingshouldmatchthis')).toBe('');
    });
    it('finds tasks in everyday language and keeps partial words at word boundaries', () => {
        const names = (query: string) => searchConnectors(query).map((k) => k.name);
        expect(names('notify me when my battery is low')).toEqual(['system']);
        expect(names('screen locks')).toEqual(['system']);
        expect(names('when my laptop wakes up')).toEqual(['system']);
        expect(names('my Wi-Fi disconnects')).toEqual(['system']);
        expect(names('when an app starts')[0]).toBe('system');
        expect(names('rain tomorrow')[0]).toBe('weather');
        expect(names('when my website goes down')).toEqual(['uptime']);
        expect(names('site down')).toEqual(['uptime']);
        expect(names('website going down')).toEqual(['uptime']);
        expect(names('is my site offline')).toEqual(['uptime']);
        expect(names('server down')[0]).toBe('uptime');
        expect(names('Slack app mentions')).toEqual(['slack-activity']);
        expect(names('mentions in slack')).toEqual(['slack-activity']);
        expect(names('let me know if it rains')).toEqual(['weather']);
        expect(names('watch a folder')[0]).toBe('files');
        expect(names('new files')).not.toContain('bluesky');
        expect(names('new files')[0]).toBe('files');
        expect(names('any new posts')).toContain('feed');
        expect(names('telegr')).toContain('telegram-posts');
        expect(names('a meeting moves')[0]).toBe('calendar-changes');
        expect(names('@sedge-hq/slack')).toContain('slack-activity');
        expect(names('@sedge-hq/slack')).not.toContain('telegram');
    });
    it('offers a matching event only for exact tasks supported by this installed connector', () => {
        const field = {
            name: 'events',
            optional: true,
            secret: false,
            choices: ['Low battery', 'Screen lock'],
        };
        const kind = { name: 'system', origin: '@sedge-hq/local', fields: [field] };
        expect(suggestedSettings(kind, 'Notify me when my battery is low')).toEqual({
            events: 'Low battery',
        });
        expect(suggestedSettings(kind, 'screen locks')).toEqual({ events: 'Screen lock' });
        for (const query of ['', 'low', 'battery and screen lock', 'low disk space', 'system']) {
            expect(suggestedSettings(kind, query)).toEqual({});
        }
        expect(suggestedSettings({ ...kind, origin: 'yours' }, 'low battery')).toEqual({});
        expect(suggestedSettings({ ...kind, fields: [] }, 'low battery')).toEqual({});
    });
    it('keeps searches local unless a community query is requested', async () => {
        const query = vi
            .spyOn(globalThis, 'fetch')
            .mockImplementation(async () => Response.json({ objects: [] }));
        try {
            expect(await findPackages('matrix')).toContain('matrix-room (signal, @sedge-hq/web)');
            expect(await findPackages('my own private topic')).toContain('npm:');
            expect(query).not.toHaveBeenCalled();
            await findPackages('npm:public');
            expect(query).toHaveBeenCalledOnce();
            expect((query.mock.calls[0]![0] as URL).searchParams.get('text')).toContain('public');
        } finally {
            query.mockRestore();
        }
    });
    it('extracts the place rather than the map viewport, without storing the full map URL', () => {
        const field = { name: 'location', secret: false, optional: false };
        const read = (value: string) => connectorValue(field, value, 'weather');
        expect(
            read(
                'https://www.google.com/maps/place/Example/@50.11,0.23,18z/data=!3d51.5067!4d-0.1234?tracking=yes',
            ),
        ).toBe('51.51, -0.12');
        expect(read('https://maps.apple.com/?ll=11.2222%2C-33.4444')).toBe('11.22, -33.44');
        expect(read('https://www.openstreetmap.org/#map=14/40.7128/-74.0060')).toBe(
            '40.71, -74.01',
        );
        expect(() => read('https://maps.app.goo.gl/example')).toThrow('full map link');
        expect(() => read('https://maps.apple.com/?ll=95,197')).toThrow();
        expect(connectorValue(field, 'https://example.com/?ll=1,2', 'other')).toBe(
            'https://example.com/?ll=1,2',
        );
    });
    it('preserves identifiers and parses only the types declared in setup', () => {
        const field = { name: 'channel', secret: false, optional: false };
        expect(connectorValue(field, '001234567890123456789')).toBe('001234567890123456789');
        expect(connectorValue({ ...field, input: 'flag' }, 'false')).toBe(false);
        expect(connectorValue({ ...field, input: 'list' }, 'A, B,01')).toEqual(['A', 'B', '01']);
        expect(() => connectorValue({ ...field, input: 'number' }, 'Infinity')).toThrow();
        expect(() => connectorValue({ ...field, choices: ['high', 'low'] }, 'ok')).toThrow();
    });
});
