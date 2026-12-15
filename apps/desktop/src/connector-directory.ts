import {
    OFFICIAL_KINDS,
    connectorStatus,
    officialKind,
    searchConnectors,
    type OfficialKind,
} from './official-kinds';
import { kindMark } from './brand';
import type { ConnectionInfo, KindInfo } from './store';

export type Directory = 'All' | 'Channels' | 'Signals' | 'Accounts';
export type Item = {
    id: string;
    name: string;
    logo: string;
    line: string;
    publisher: string;
    section: 'By sedge' | 'Community' | 'Configured' | 'Installed' | 'Accounts';
    kind: 'channel' | 'signal' | 'mcp' | 'account' | 'package';
    state?:
        | 'Connected'
        | 'Installed'
        | 'Failed'
        | 'Sign in again'
        | 'Off'
        | 'Needs attention'
        | 'Starting'
        | 'Finish pairing';
    /** Set only for a connector. A single package can contain many. */
    connector?: string;
    pkg?: string;
    detail?: string;
    icon?: string;
};
export const categories = [
    ...new Set(OFFICIAL_KINDS.filter((k) => k.type === 'signal').map((k) => k.category)),
];
export type Category = OfficialKind['category'] | 'All';
export const filterOptions = ['All states', 'Set up', 'Available', 'Installed'] as const;
export type Status = (typeof filterOptions)[number];
export type Section = { label: string; items: Item[]; more?: { title: string; tab: Directory } };

export function connectorCards(
    installed: readonly KindInfo[],
    connections: readonly ConnectionInfo[],
    icons: Record<string, string>,
) {
    function stateFor(name: string, here: boolean): Item['state'] {
        if (!here) return;
        const active = connections.filter((c) => c.kind === name);
        if (!active.length) return 'Installed';
        const states = active.map(connectorStatus);
        return (
            ['Needs attention', 'Finish pairing', 'Starting', 'Connected', 'Off'] as const
        ).find((label) => states.includes(label));
    }
    const seen = new Set<KindInfo>();
    const cards = OFFICIAL_KINDS.map((k): Item => {
        const pkg = '@sedge-hq/' + k.package;
        const here = installed.find(
            (old) => old.name === k.name && old.type === k.type && old.origin === pkg,
        );
        if (here) seen.add(here);
        return {
            id: k.name,
            name: k.title,
            connector: k.name,
            kind: k.type,
            line: k.line,
            logo: kindMark(k.name),
            publisher: 'sedge',
            section: 'By sedge',
            pkg,
            state: stateFor(k.name, !!here),
            icon: icons['kind:' + k.name],
        };
    });
    // Keep a local or a community connector separate, even when it reuses a familiar name.
    for (const k of installed) {
        if (seen.has(k) || (k.type !== 'channel' && k.type !== 'signal')) continue;
        cards.push({
            id: 'installed:' + k.origin + ':' + k.name,
            name: k.name,
            connector: k.name,
            logo: 'package',
            line: k.summary,
            publisher: k.origin === 'yours' ? 'you' : k.origin,
            pkg: k.origin === 'yours' ? undefined : k.origin,
            section: 'Installed',
            kind: k.type,
            state: stateFor(k.name, true),
            icon: icons['kind:' + k.name],
        });
    }
    return cards;
}

export const isConfigured = (item: Item) => !!item.state && item.state !== 'Installed';
export function sectionsFor(
    list: Item[],
    tab: Directory,
    text: string,
    category: Category,
    status: Status,
): Section[] {
    const query = text.trim().toLowerCase();
    const matches = new Map(searchConnectors(query).map((k, index) => [k.name, index]));
    const visible = list.filter((i) => {
        if (i.section === 'Community') return tab !== 'Accounts';
        if (
            (tab === 'Channels' && i.kind !== 'channel') ||
            (tab === 'Signals' && i.kind !== 'signal') ||
            (tab === 'Accounts' && i.kind !== 'account')
        )
            return false;
        if (
            tab === 'Signals' &&
            category !== 'All' &&
            (i.section !== 'By sedge' || officialKind(i.id)?.category !== category)
        )
            return false;
        if (tab === 'Signals' || tab === 'Channels') {
            if (
                (status === 'Installed' && !i.state) ||
                (status === 'Set up' && !isConfigured(i)) ||
                (status === 'Available' && !!i.state)
            )
                return false;
        }
        if (i.section === 'By sedge') return matches.has(i.id);
        return (
            !query ||
            [i.name, i.line, i.pkg, i.detail].some((s) => s?.toLowerCase().includes(query))
        );
    });
    const sections: Section[] = [];
    function add(label: string, items: Item[], more?: Section['more']) {
        if (items.length) sections.push({ label, items, more });
    }
    const own = visible
        .filter((i) => i.section === 'By sedge')
        .sort((a, b) => (matches.get(a.id) ?? Infinity) - (matches.get(b.id) ?? Infinity));
    const byKind = (type: Item['kind']) => own.filter((i) => i.kind === type);
    const bySection = (section: Item['section']) => visible.filter((i) => i.section === section);
    const installed = bySection('Installed');
    if (tab === 'All' && !query) {
        add(
            'Your connections',
            [...own, ...installed].filter(isConfigured).concat(bySection('Configured')),
        );
        const preview = (type: 'channel' | 'signal', max: number, first: string[]) => {
            const group = byKind(type);
            const rank = (i: Item) => (first.includes(i.id) ? first.indexOf(i.id) : first.length);
            const available = group
                .filter((i) => !isConfigured(i))
                .sort((a, b) => rank(a) - rank(b));
            const channels = type === 'channel';
            add(channels ? 'Talk to sedge' : 'Watch for changes', available.slice(0, max), {
                title: 'All ' + group.length + (channels ? ' channels' : ' signals'),
                tab: channels ? 'Channels' : 'Signals',
            });
        };
        preview('channel', 3, ['telegram', 'whatsapp', 'email']);
        preview('signal', 6, [
            'weather',
            'web-value',
            'calendar-changes',
            'files',
            'mailbox',
            'github-release',
        ]);
        add(
            'Installed',
            installed.filter((i) => !isConfigured(i)),
        );
    } else {
        add('Configured', bySection('Configured'));
        if (tab === 'Signals' && !query && category === 'All' && status === 'All states') {
            for (const group of categories)
                add(
                    group,
                    own.filter((i) => officialKind(i.id)?.category === group),
                );
        } else {
            for (const kind of new Set(own.map((i) => i.kind))) {
                add(kind === 'signal' ? 'Signals' : 'Channels', byKind(kind));
            }
        }
        add('Installed', installed);
    }
    add(tab === 'Accounts' ? 'Available services' : 'Accounts', bySection('Accounts'));
    add('Community packages', bySection('Community'));
    return sections;
}
