import { expect, it } from 'vitest';
import { connectorCards, sectionsFor, categories } from '../src/connector-directory';
import { OFFICIAL_KINDS } from '../src/official-kinds';
import type { KindInfo, ConnectionInfo } from '../src/store';

const all: KindInfo[] = OFFICIAL_KINDS.map((k) => ({
    ...k,
    fields: [],
    origin: '@sedge-hq/' + k.package,
}));
const listed = connectorCards([], [], {});
const get = (name: string, running = true, enabled = true): ConnectionInfo => ({
    kind: name,
    name,
    type: 'signal',
    running,
    enabled,
    status: '',
    instruction: null,
});

it('matches each signal and channel individually, even inside one shared package', () => {
    const items = connectorCards(
        all,
        [get('weather'), get('feed', false, false), get('matrix-room', false)],
        {},
    );
    const state = (id: string) => items.find((i) => i.id === id)?.state;
    expect(state('weather')).toBe('Connected');
    expect(state('feed')).toBe('Off');
    expect(state('matrix-room')).toBe('Needs attention');
    expect(state('matrix')).toBe('Installed');
    expect(state('web-page')).toBe('Installed');
    expect(
        sectionsFor(items, 'Signals', '', 'All', 'Set up')
            .flatMap((s) => s.items)
            .map((i) => i.id),
    ).toEqual(['weather', 'feed', 'matrix-room']);
    expect(sectionsFor(items, 'Channels', '', 'All', 'Set up')).toHaveLength(0);
});
it('puts the best matching connector first across channels and signals', () => {
    const results = (query: string) =>
        sectionsFor(listed, 'All', query, 'All', 'All states').flatMap((s) =>
            s.items.map((item) => item.id),
        );
    for (const kind of OFFICIAL_KINDS) expect(results(kind.name)[0]).toBe(kind.name);
    expect(results('watch a Discord channel')[0]).toBe('discord-channel');
    expect(results('Discord')[0]).toBe('discord');
    expect(results('Discord')).toContain('discord-channel');
    expect(results('watch Slack')[0]).toBe('slack-channel');
    expect(results('chat on Slack')[0]).toBe('slack');
});
it('keeps partial matches in a word like profile out of file searches', () => {
    const signals = (query: string) =>
        sectionsFor(listed, 'Signals', query, 'All', 'All states').flatMap((s) =>
            s.items.map((i) => i.id),
        );
    expect(signals('files')).not.toContain('bluesky');
    expect(signals('a new file')[0]).toBe('files');
    expect(signals('low battery')).toEqual(['system']);
    expect(signals('slack mentions')).toEqual(['slack-activity']);
    expect(signals('@sedge-hq/telegram')).toEqual(['telegram-posts']);
});
it('finds a task outside the preview and keeps every connector reachable from Browse all', () => {
    const home = sectionsFor(listed, 'All', '', 'All', 'All states');
    const names = home.flatMap((s) => s.items).map((i) => i.id);
    expect(names).toHaveLength(9);
    expect(names).not.toContain('onvif');
    expect(
        sectionsFor(listed, 'All', 'onvif', 'All', 'All states')
            .flatMap((s) => s.items)
            .map((i) => i.id),
    ).toEqual(['onvif']);
    const browsed = home.flatMap((section) =>
        sectionsFor(listed, section.more!.tab, '', 'All', 'All states').flatMap((s) => s.items),
    );
    expect(browsed.map((i) => i.id).sort()).toEqual(OFFICIAL_KINDS.map((k) => k.name).sort());
    const devices = sectionsFor(listed, 'Signals', '', 'Devices', 'All states').flatMap(
        (s) => s.items,
    );
    expect(devices.map((i) => i.id)).toContain('modbus');
    expect(devices.map((i) => i.id)).not.toContain('weather');
    expect(categories).toContain('Team chat');
});
it('does not give a local replacement the official package identity', () => {
    const local: KindInfo = {
        name: 'weather',
        type: 'signal',
        summary: 'My weather station',
        origin: 'yours',
        fields: [],
    };
    const items = connectorCards([local], [get('weather')], {});
    expect(items.find((i) => i.id === 'weather')?.state).toBeUndefined();
    expect(items.filter((i) => i.state === 'Connected').map((i) => i.publisher)).toEqual(['you']);
});
it('keeps your existing connectors visible once and fills the rest with other suggestions', () => {
    const items = connectorCards(all, [get('weather'), get('calendar')], {});
    const sections = sectionsFor(items, 'All', '', 'All', 'All states');
    expect(sections[0]?.items.map((i) => i.id)).toEqual(['weather', 'calendar']);
    const names = sections.flatMap((s) => s.items).map((i) => i.id);
    expect(names).toHaveLength(new Set(names).size);
});

it('distinguishes a retrying or unpaired connector from a working one even when the process is running', () => {
    const rows = [
        {
            ...get('telegram'),
            type: 'channel' as const,
            status: '@bot · open the invite link to pair',
        },
        { ...get('feed'), status: 'starting' },
        { ...get('mattermost-channel'), status: 'Watching #deploy-errors' },
        { ...get('weather'), status: 'Watching forecasts' },
        { ...get('weather'), name: 'coast', status: 'failed, retrying in 4s: HTTP 403' },
    ];
    const cards = connectorCards(all, rows, {});
    const state = (id: string) => cards.find((i) => i.id === id)?.state;
    expect(state('weather')).toBe('Needs attention');
    expect(state('telegram')).toBe('Finish pairing');
    expect(state('feed')).toBe('Starting');
    expect(state('mattermost-channel')).toBe('Connected');
});
