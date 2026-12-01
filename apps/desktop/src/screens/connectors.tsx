// What sedge connects to, as a directory: a segmented control (All, Channels, Signals, MCP
// servers, Extensions, Accounts), cards in a grid with a logo, a line and their state, one quiet
// button each, and a sheet with the details, the settings form and the actions. sedge's own
// packages under "By sedge"; npm search results (sedge-kit and pi packages) under "Community".
// Daemon RPCs where it has them (Kinds, Connections, Connect, Disconnect, ReloadKinds, Accounts,
// SignOut); the `sedge` CLI where it doesn't (install / uninstall, `pi mcp`, `pi install`). The
// CLI runs with the build's environment: a dev build's throwaway folders, or yours in a release.
import { effect, Image, Scroll, signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import { config } from '../config';
import { sedgeRun } from '../run';
import { Icon } from '../glyphs';
import {
    accounts,
    connections,
    daemon,
    kinds,
    refresh,
    refreshSettings,
    type KindInfo,
} from '../store';
import { C, R, S, SEDGE, T, z } from '../theme';
import { Button, Header, Muted } from '../ui';
import { addAccount } from '../accounts';
import { Extensions } from './extensions';
import { AddServerSheet, McpCard, mcpChecking, mcpList, parseMcpList, type McpServer } from './mcp';

type Tab = 'All' | 'Channels' | 'Signals' | 'MCP servers' | 'Extensions' | 'Accounts';
/** What each tab is, in a sentence, above its list. */
const INTRO: Partial<Record<Tab, string>> = {
    Channels:
        'Channels are where you and sedge talk: it answers you there, asks for approvals and tells you what happened while you were away.',
    Signals:
        'Signals wake sedge when something happens: a CI run fails, a page changes, mail arrives, a sensor reports. It decides what to do and tells you on a channel.',
    'MCP servers': "MCP servers give sedge more tools: your files, a database, a service's API.",
    Accounts:
        'Accounts are the Google, Microsoft and other sign-ins your channels and signals share. Sign in once; everything that names the account uses it.',
};
const TABS: Tab[] = ['All', 'Channels', 'Signals', 'MCP servers', 'Extensions', 'Accounts'];
export const connectorsTab = signal<Tab>('All');

/** Simple monochrome logos, drawn like the app's other icons. */
const LOGOS: Record<string, string> = {
    telegram: '<path d="M21 4 3 11l6 2 2 6 3-4 5 4 2-15Z"/><path d="m9 13 8-6"/>',
    slack: '<rect x="3" y="10" width="8" height="4" rx="2"/><rect x="13" y="10" width="8" height="4" rx="2"/><rect x="10" y="3" width="4" height="8" rx="2"/><rect x="10" y="13" width="4" height="8" rx="2"/>',
    github: '<path d="M9 19c-4 1.5-4-2-6-2m12 4v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1-.3-3.4 1.3a11.6 11.6 0 0 0-6.2 0C6.6 2.8 5.6 3.1 5.6 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4.2 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/>',
    web: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    local: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>',
    mqtt: '<path d="M4 20a16 16 0 0 1 16-16"/><path d="M4 14a10 10 0 0 1 10-10"/><path d="M4 8a4 4 0 0 1 4-4"/><circle cx="5" cy="19" r="1"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    google: '<path d="M20 12.2c0-.6 0-1.2-.2-1.7H12v3.3h4.5a3.9 3.9 0 0 1-1.7 2.5v2h2.7c1.6-1.4 2.5-3.6 2.5-6.1Z"/><path d="M12 20a8 8 0 0 1-7.1-4.4M4.9 8.4A8 8 0 0 1 17.5 6"/>',
    microsoft:
        '<rect x="4" y="4" width="7" height="7"/><rect x="13" y="4" width="7" height="7"/><rect x="4" y="13" width="7" height="7"/><rect x="13" y="13" width="7" height="7"/>',
    mcp: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 5l-4 14"/>',
    package:
        '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9Z"/><path d="m12 12 8-4.5M12 12v9M12 12 4 7.5"/>',
};
const logo = (name: string) =>
    `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${C().fg}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${LOGOS[name] ?? LOGOS.package}</svg>`)}`;

type Item = {
    id: string;
    name: string;
    logo: string;
    line: string;
    publisher: string;
    section: 'By sedge' | 'Community' | 'Configured' | 'Installed';
    kind: 'channel' | 'signal' | 'mcp' | 'extension' | 'account';
    state?: 'Connected' | 'Installed' | 'Failed';
    /** npm package or CLI target. */
    pkg?: string;
    detail?: string;
};

const FIRST_PARTY: Array<[string, Item['kind'], string]> = [
    ['telegram', 'channel', 'Chat with sedge on Telegram, with approve and deny buttons.'],
    ['slack', 'channel', 'Chat with sedge in Slack.'],
    ['mail', 'channel', 'Mail: new messages wake sedge; it can send.'],
    ['github', 'signal', 'CI runs, pull requests and issues.'],
    ['web', 'signal', 'Pages and feeds that change.'],
    ['local', 'signal', 'Webhooks, files and commands on this machine.'],
    ['mqtt', 'signal', 'MQTT topics: sensors and home automation.'],
    ['calendar', 'signal', 'Events coming up.'],
];

/**
 * The agent folder every CLI child uses. pi reads it from `<APP>_CODING_AGENT_DIR`, where APP is
 * the name in the package.json it was branded with: sedge's load-pi.ts brands it "sedge", so the
 * variable that counts is SEDGE_CODING_AGENT_DIR (PI_CODING_AGENT_DIR is set too, for plain pi).
 */
export const AGENT_DIR = config.agentDir;

/**
 * What the CLI may change from this page. MCP add/remove write only mcp.json in AGENT_DIR
 * (verified); installing packages downloads and runs npm code, so it stays off for now.
 */
const WRITES = { mcp: true, extensions: false, packages: false };
const OFF = "Installing from the app isn't ready yet: run sedge install in Terminal";

/** Runs the `sedge` CLI on the throwaway home and agent folder. */
export function sedge(args: string[], timeoutMs = 120_000) {
    return sedgeRun(args, timeoutMs);
}

type NpmHit = { name: string; description?: string; publisher?: { username?: string } };
async function searchNpm(keyword: string, text: string): Promise<NpmHit[]> {
    const q = encodeURIComponent(`keywords:${keyword} ${text}`.trim());
    const res = await fetch(`https://registry.npmjs.org/-/v1/search?text=${q}&size=12`);
    return ((await res.json()) as { objects: Array<{ package: NpmHit }> }).objects.map(
        (o) => o.package,
    );
}

const query = signal('');
const community = signal<NpmHit[]>([]);
const piHits = signal<NpmHit[]>([]);
const mcpServers = signal<Array<{ name: string; status: string; detail: string }>>([]);
const piInstalled = signal<string[]>([]);
const busy = signal<string | null>(null);
const sheet = signal<Item | null>(null);
const addingMcp = signal(false);

export async function loadCli() {
    const m = await sedge(['pi', 'mcp', 'list'], 60_000).catch(() => null);
    console.log(
        `connectors: pi mcp list → ${(m ? m.stdout + m.stderr : '').trim().split('\n')[0]}`,
    );
    mcpList.set(parseMcpList(m ? m.stdout + m.stderr : ''));
    mcpChecking.set(false);
    const lines = (m ? m.stdout + m.stderr : '')
        .split('\n')
        .filter((l) => l.trim() && !l.startsWith(' '))
        .map((l) => l.trim());
    mcpServers.set(
        lines
            .filter((l) => !l.startsWith('No MCP servers'))
            .map((l) => {
                const [name = l, ...rest] = l.split(/\s+/);
                return {
                    name: name.replace(/:$/, ''),
                    status: /fail|error/i.test(l)
                        ? 'Failed'
                        : /connected|ok|tools?/i.test(l)
                          ? 'Connected'
                          : 'Configured',
                    detail: rest.join(' '),
                };
            }),
    );
    const p = await sedge(['pi', 'list'], 60_000).catch(() => null);
    console.log(
        `connectors: pi list → ${(p ? p.stdout + p.stderr : '').trim().split('\n').slice(0, 3).join(' | ')}`,
    );
    piInstalled.set(
        ((p?.stdout ?? '').match(/npm:[^\s]+|@[\w-]+\/[\w-]+|[\w-]+@[\d.]+/g) ?? []).map((s) =>
            s.replace(/^npm:/, ''),
        ),
    );
}

async function search() {
    community.set(
        (await searchNpm('sedge-kit', query()).catch(() => [])).filter(
            (h) => !h.name.startsWith('@sedge-hq/'),
        ),
    );
    piHits.set(await searchNpm('pi-package', query()).catch(() => []));
}

export async function run(label: string, args: string[]) {
    busy.set(label);
    try {
        const { code, stderr } = await sedge(args);
        if (code !== 0) console.warn(`${label}: ${stderr}`);
        await daemon.call('ReloadKinds').catch(() => undefined);
        await Promise.all([refreshSettings(), refresh(), loadCli()]);
    } finally {
        busy.set(null);
    }
}

function items(): Item[] {
    const kindNamed = (n: string) =>
        kinds().find((k) => k.name === n || k.origin === `@sedge-hq/${n}`);
    const connected = (n: string) => connections().some((c) => c.kind === n && c.running);
    const own: Item[] = FIRST_PARTY.map(([n, kind, line]) => ({
        id: n,
        name: n[0]!.toUpperCase() + n.slice(1),
        logo: n,
        line,
        publisher: 'sedge',
        section: 'By sedge',
        kind,
        pkg: n,
        state: connected(n) ? 'Connected' : kindNamed(n) ? 'Installed' : undefined,
    }));
    const yours: Item[] = kinds()
        .filter((k) => k.origin === 'yours')
        .map((k) => ({
            id: k.name,
            name: k.name,
            logo: 'package',
            line: k.summary,
            publisher: 'you',
            section: 'Installed',
            kind: k.type as Item['kind'],
            state: connected(k.name) ? 'Connected' : 'Installed',
        }));
    const comm: Item[] = community().map((h) => ({
        id: h.name,
        name: h.name,
        logo: 'package',
        line: h.description ?? '',
        publisher: h.publisher?.username ?? 'npm',
        section: 'Community',
        kind: 'signal',
        pkg: h.name,
        state: kinds().some((k) => k.origin === h.name) ? 'Installed' : undefined,
    }));
    const mcp: Item[] = mcpServers().map((m) => ({
        id: `mcp:${m.name}`,
        name: m.name,
        logo: 'mcp',
        line: m.detail || 'MCP server',
        publisher: '',
        section: 'Configured',
        kind: 'mcp',
        state:
            m.status === 'Failed' ? 'Failed' : m.status === 'Connected' ? 'Connected' : 'Installed',
    }));
    const ext: Item[] = [
        ...piInstalled().map((n) => ({
            id: `ext:${n}`,
            name: n,
            logo: 'package',
            line: 'Installed extension',
            publisher: '',
            section: 'Installed' as const,
            kind: 'extension' as const,
            pkg: n,
            state: 'Installed' as const,
        })),
        ...piHits()
            .filter((h) => !piInstalled().includes(h.name))
            .map((h) => ({
                id: `ext:${h.name}`,
                name: h.name,
                logo: 'package',
                line: h.description ?? '',
                publisher: h.publisher?.username ?? 'npm',
                section: 'Community' as const,
                kind: 'extension' as const,
                pkg: h.name,
            })),
    ];
    const acc: Item[] = [
        ...accounts().map((a) => ({
            id: `acc:${a.name}`,
            name: a.title,
            logo: a.provider.toLowerCase().includes('google') ? 'google' : 'microsoft',
            line: a.address ?? a.provider,
            publisher: '',
            section: 'Configured' as const,
            kind: 'account' as const,
            state: 'Connected' as const,
            detail: a.name,
        })),
        ...(['Google', 'Microsoft'] as const)
            .filter(
                (p) => !accounts().some((a) => a.provider.toLowerCase().includes(p.toLowerCase())),
            )
            .map((p) => ({
                id: `acc-new:${p}`,
                name: p,
                logo: p.toLowerCase(),
                line: `Gmail, Calendar and Drive for channels and signals`.replace(
                    'Gmail, Calendar and Drive',
                    p === 'Google' ? 'Gmail, Calendar and Drive' : 'Outlook, Calendar and OneDrive',
                ),
                publisher: '',
                section: 'By sedge' as const,
                kind: 'account' as const,
            })),
    ];
    const tab = connectorsTab();
    const all =
        tab === 'Channels'
            ? [...own, ...yours, ...comm].filter((i) => i.kind === 'channel')
            : tab === 'Signals'
              ? [...own, ...yours, ...comm].filter((i) => i.kind === 'signal')
              : tab === 'MCP servers'
                ? mcp
                : tab === 'Extensions'
                  ? ext
                  : tab === 'Accounts'
                    ? acc
                    : [...own, ...yours, ...mcp, ...acc, ...comm];
    const q = query().toLowerCase();
    return all.filter(
        (i) => !q || `${i.name} ${i.line}`.toLowerCase().includes(q) || i.section === 'Community',
    );
}

function StateDot(props: { state?: Item['state'] }) {
    return (
        <If when={props.state}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: z(5) }}>
                <View
                    style={{
                        width: z(6),
                        height: z(6),
                        borderRadius: z(3),
                        backgroundColor:
                            props.state === 'Connected'
                                ? SEDGE
                                : props.state === 'Failed'
                                  ? '#e5534b'
                                  : C().fg3,
                    }}
                />
                <Text style={{ fontSize: T.meta, color: C().fg2 }}>{props.state!}</Text>
            </View>
        </If>
    );
}

function CardView(props: { item: () => Item }) {
    const hover = signal(false);
    const i = props.item;
    const action = () =>
        i().kind === 'account'
            ? i().state
                ? 'Manage'
                : 'Sign in'
            : i().state === 'Connected'
              ? 'Manage'
              : i().state
                ? 'Connect'
                : 'Add';
    return (
        <View
            role="button"
            onPress={() => sheet.set(i())}
            onMouseEnter={() => hover.set(true)}
            onMouseLeave={() => hover.set(false)}
            style={{
                width: z(268),
                minHeight: z(112),
                padding: S.md + 2,
                gap: S.sm,
                borderRadius: R.md + 2,
                borderWidth: 1,
                borderColor: hover() ? C().fg3 : C().border,
                backgroundColor: C().raised,
            }}
        >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm + 2 }}>
                <View
                    style={{
                        width: z(32),
                        height: z(32),
                        borderRadius: z(8),
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: C().sunken,
                        borderWidth: 1,
                        borderColor: C().border,
                    }}
                >
                    <Image src={logo(i().logo)} style={{ width: z(18), height: z(18) }} />
                </View>
                <View style={{ flex: 1, gap: z(1) }}>
                    <Text
                        style={{
                            fontSize: T.ui,
                            fontWeight: '600',
                            color: C().fg,
                            numberOfLines: 1,
                            textOverflow: 'ellipsis',
                        }}
                    >
                        {i().name}
                    </Text>
                    <If when={i().section === 'Community' && i().publisher}>
                        <Text
                            style={{
                                fontSize: T.meta,
                                color: C().fg3,
                                numberOfLines: 1,
                                textOverflow: 'ellipsis',
                            }}
                        >{`by ${i().publisher}`}</Text>
                    </If>
                </View>
            </View>
            <Text
                style={{
                    fontSize: T.meta,
                    color: C().fg2,
                    lineHeight: z(16),
                    numberOfLines: 2,
                    textOverflow: 'ellipsis',
                    flex: 1,
                }}
            >
                {i().line}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                    <StateDot state={i().state} />
                </View>
                <Button label={action()} onPress={() => sheet.set(i())} />
            </View>
        </View>
    );
}

/** The detail sheet: what it is and does, its settings (secrets hidden), and its actions. */
function Sheet() {
    const i = () => sheet()!;
    const kind = (): KindInfo | undefined =>
        kinds().find(
            (k) => k.name === i().id || k.origin === `@sedge-hq/${i().id}` || k.origin === i().pkg,
        );
    const values = signal<Record<string, string>>({});
    const name = signal(
        i()
            .id.replace(/[^a-z0-9-]/gi, '-')
            .toLowerCase(),
    );
    const error = signal('');
    const invite = signal('');
    const connection = () => connections().find((c) => c.kind === kind()?.name);
    const connect = async () => {
        const k = kind()!;
        const settings: Record<string, unknown> = {};
        const secrets: Record<string, string> = {};
        for (const f of k.fields) {
            const v = values()[f.name];
            if (!v) continue;
            if (f.secret) secrets[f.name] = v;
            else settings[f.name] = Number.isFinite(Number(v)) && v.trim() !== '' ? Number(v) : v;
        }
        try {
            const { invite: link } = await daemon.call<{ invite: string | null }>('Connect', {
                name: name(),
                kind: k.name,
                settings,
                secrets,
                instruction: null,
            });
            invite.set(link ?? '');
            await refresh();
        } catch (e) {
            error.set(/"message":"([^"]+)"/.exec(String(e))?.[1] ?? "Couldn't connect.");
        }
    };
    return (
        <View
            style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: 'rgba(0,0,0,0.3)',
            }}
            onPress={() => sheet.set(null)}
        >
            <View
                onPress={() => {}}
                style={{
                    width: z(520),
                    maxHeight: '86%',
                    borderRadius: z(14),
                    borderWidth: 1,
                    borderColor: C().border,
                    backgroundColor: C().raised,
                    padding: S.xl,
                    gap: S.md,
                    boxShadow: '0 24px 64px rgba(0,0,0,0.35)',
                }}
            >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
                    <View
                        style={{
                            width: z(44),
                            height: z(44),
                            borderRadius: z(10),
                            alignItems: 'center',
                            justifyContent: 'center',
                            backgroundColor: C().sunken,
                            borderWidth: 1,
                            borderColor: C().border,
                        }}
                    >
                        <Image src={logo(i().logo)} style={{ width: z(24), height: z(24) }} />
                    </View>
                    <View style={{ flex: 1, gap: z(2) }}>
                        <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                            {i().name}
                        </Text>
                        <Text
                            style={{ fontSize: T.meta, color: C().fg3 }}
                        >{`${i().kind === 'mcp' ? 'MCP server' : i().kind === 'extension' ? 'Extension' : i().kind === 'account' ? 'Account' : i().kind === 'channel' ? 'Channel' : 'Signal'}${i().publisher ? ` · by ${i().publisher}` : ''}`}</Text>
                    </View>
                    <StateDot state={i().state} />
                </View>
                <Text style={{ fontSize: T.ui, color: C().fg2, lineHeight: z(19) }}>
                    {i().line}
                </Text>
                <Scroll style={{ flexShrink: 1 }}>
                    <View style={{ gap: S.sm }}>
                        <If when={kind()?.actions?.length}>
                            <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg3 }}>
                                What it can do
                            </Text>
                            <Each of={kind()?.actions ?? []}>
                                {(a) => (
                                    <Text
                                        style={{ fontSize: T.ui, color: C().fg2 }}
                                    >{`${a().name}: ${a().description}`}</Text>
                                )}
                            </Each>
                        </If>
                        <If
                            when={
                                kind() &&
                                !connection() &&
                                (i().kind === 'channel' || i().kind === 'signal')
                            }
                        >
                            <Text
                                style={{
                                    fontSize: T.meta,
                                    fontWeight: '600',
                                    color: C().fg3,
                                    marginTop: S.sm,
                                }}
                            >
                                Settings
                            </Text>
                            <Input
                                value={name()}
                                onChange={({ value }) => name.set(value)}
                                placeholder="Name"
                                style={{
                                    fontSize: T.ui,
                                    paddingHorizontal: S.sm,
                                    height: z(30),
                                    borderWidth: 1,
                                    borderColor: C().border,
                                    borderRadius: R.sm,
                                    color: C().fg,
                                    backgroundColor: C().sunken,
                                    placeholderColor: C().fg3,
                                }}
                            />
                            <Each of={kind()?.fields ?? []}>
                                {(f) => (
                                    <View style={{ gap: z(3) }}>
                                        <Text
                                            style={{ fontSize: T.meta, color: C().fg2 }}
                                        >{`${f().name}${f().secret ? ' (kept in the keychain)' : ''}`}</Text>
                                        <Input
                                            masked={f().secret}
                                            value={values()[f().name] ?? ''}
                                            onChange={({ value }) =>
                                                values.set({ ...values(), [f().name]: value })
                                            }
                                            placeholder={f().description}
                                            style={{
                                                fontSize: T.ui,
                                                paddingHorizontal: S.sm,
                                                height: z(30),
                                                borderWidth: 1,
                                                borderColor: C().border,
                                                borderRadius: R.sm,
                                                color: C().fg,
                                                backgroundColor: C().sunken,
                                                placeholderColor: C().fg3,
                                            }}
                                        />
                                    </View>
                                )}
                            </Each>
                        </If>
                        <If when={i().kind === 'account' && !i().state}>
                            <Muted>
                                Signing in opens the provider's page in your browser; sedge keeps
                                the sign-in in your keychain.
                            </Muted>
                            <View style={{ alignSelf: 'flex-start' }}>
                                <Button
                                    label="Add account…"
                                    tone="primary"
                                    onPress={() => (sheet.set(null), addAccount())}
                                />
                            </View>
                        </If>
                        <If
                            when={
                                (i().kind === 'extension' && !WRITES.extensions) ||
                                ((i().kind === 'channel' || i().kind === 'signal') &&
                                    !kind() &&
                                    !WRITES.packages)
                            }
                        >
                            <Muted>{OFF}</Muted>
                        </If>
                        <If when={invite()}>
                            <Text
                                style={{ fontSize: T.ui, color: SEDGE, userSelect: 'text' }}
                            >{`Open this link to pair: ${invite()}`}</Text>
                        </If>
                        <If when={error()}>
                            <Text style={{ fontSize: T.meta, color: '#e5534b' }}>{error()}</Text>
                        </If>
                    </View>
                </Scroll>
                <View
                    style={{
                        flexDirection: 'row',
                        gap: S.sm,
                        justifyContent: 'flex-end',
                        marginTop: S.sm,
                    }}
                >
                    <If when={i().kind === 'channel' || i().kind === 'signal'}>
                        <If when={kind() && i().pkg}>
                            <Button
                                label="Uninstall"
                                tone="danger"
                                disabled={!!busy() || !WRITES.packages}
                                onPress={() =>
                                    void run(`Uninstalling ${i().name}`, [
                                        'uninstall',
                                        i().pkg!,
                                    ]).then(() => sheet.set(null))
                                }
                            />
                        </If>
                        <If when={connection()}>
                            <Button
                                label="Disconnect"
                                disabled={!!busy()}
                                onPress={() =>
                                    void daemon
                                        .call('Disconnect', { name: connection()!.name })
                                        .then(refresh)
                                }
                            />
                        </If>
                        <If when={!kind() && i().pkg}>
                            <Button
                                label={busy() ? `${busy()}…` : 'Install'}
                                tone="primary"
                                disabled={!!busy() || !WRITES.packages}
                                onPress={() =>
                                    void run(`Installing ${i().name}`, ['install', i().pkg!])
                                }
                            />
                        </If>
                        <If when={kind() && !connection()}>
                            <Button label="Connect" tone="primary" onPress={() => void connect()} />
                        </If>
                    </If>
                    <If when={i().kind === 'extension'}>
                        <If
                            when={i().state}
                            else={
                                <Button
                                    label="Install"
                                    tone="primary"
                                    disabled={!!busy() || !WRITES.extensions}
                                    onPress={() =>
                                        void run(`Installing ${i().name}`, [
                                            'pi',
                                            'install',
                                            `npm:${i().pkg}`,
                                        ])
                                    }
                                />
                            }
                        >
                            <Button
                                label="Remove"
                                tone="danger"
                                disabled={!!busy() || !WRITES.extensions}
                                onPress={() =>
                                    void run(`Removing ${i().name}`, [
                                        'pi',
                                        'remove',
                                        `npm:${i().pkg}`,
                                    ]).then(() => sheet.set(null))
                                }
                            />
                        </If>
                    </If>
                    <If when={i().kind === 'mcp'}>
                        <Button
                            label="Remove"
                            tone="danger"
                            disabled={!!busy() || !WRITES.mcp}
                            onPress={() =>
                                void run(`Removing ${i().name}`, [
                                    'pi',
                                    'mcp',
                                    'remove',
                                    i().name,
                                ]).then(() => sheet.set(null))
                            }
                        />
                    </If>
                    <If when={i().kind === 'account' && i().state}>
                        <Button
                            label="Sign out"
                            onPress={() =>
                                void daemon
                                    .call('SignOut', { name: i().detail! })
                                    .then(refreshSettings)
                                    .then(() => sheet.set(null))
                            }
                        />
                    </If>
                    <Button label="Close" onPress={() => sheet.set(null)} />
                </View>
            </View>
        </View>
    );
}

export function Connectors() {
    effect(() => {
        if (daemon.status() === 'connected') void refreshSettings();
    });
    void search();
    void loadCli();
    const sections = () => {
        const list = items();
        const order: Item['section'][] = ['Configured', 'Installed', 'By sedge', 'Community'];
        return order
            .map((s) => ({ label: s, items: list.filter((i) => i.section === s) }))
            .filter((s) => s.items.length > 0);
    };
    return (
        <View style={{ flex: 1 }}>
            <Header title="Connectors">
                <If when={busy()}>
                    <Text style={{ fontSize: T.meta, color: C().fg2 }}>{`${busy()}…`}</Text>
                </If>
                <If when={connectorsTab() === 'Accounts'}>
                    <Button label="Add account…" tone="primary" onPress={() => addAccount()} />
                </If>
                <If when={connectorsTab() === 'MCP servers'}>
                    <Button
                        label={mcpChecking() ? 'Checking…' : 'Check again'}
                        disabled={mcpChecking()}
                        onPress={() => (mcpChecking.set(true), void loadCli())}
                    />
                    <Button label="Add server" tone="primary" onPress={() => addingMcp.set(true)} />
                </If>
            </Header>
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: S.md,
                    paddingHorizontal: S.xl,
                    paddingVertical: S.sm,
                    borderBottomWidth: 1,
                    borderColor: C().border,
                    flexWrap: 'wrap',
                }}
            >
                <View
                    style={{
                        flexDirection: 'row',
                        padding: z(2),
                        borderRadius: R.sm + 2,
                        backgroundColor: C().sunken,
                        gap: z(2),
                    }}
                >
                    {TABS.map((t) => (
                        <View
                            role="tab"
                            onPress={() => connectorsTab.set(t)}
                            style={{
                                paddingHorizontal: S.md - 2,
                                height: z(24),
                                justifyContent: 'center',
                                borderRadius: R.sm,
                                backgroundColor: connectorsTab() === t ? C().raised : 'transparent',
                                boxShadow:
                                    connectorsTab() === t ? '0 1px 2px rgba(0,0,0,0.2)' : 'none',
                            }}
                        >
                            <Text
                                style={{
                                    fontSize: T.ui,
                                    color: connectorsTab() === t ? C().fg : C().fg2,
                                }}
                            >
                                {t}
                            </Text>
                        </View>
                    ))}
                </View>
                <View
                    style={{
                        display: ['MCP servers', 'Extensions'].includes(connectorsTab())
                            ? 'none'
                            : 'flex',
                        flex: 1,
                        minWidth: z(180),
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: S.sm,
                        height: z(28),
                        paddingHorizontal: S.sm + 2,
                        borderRadius: R.sm,
                        borderWidth: 1,
                        borderColor: C().border,
                        backgroundColor: C().raised,
                    }}
                >
                    <Icon name="thread" size={13} />
                    <Input
                        value={query()}
                        onChange={({ value }) => query.set(value)}
                        onSubmit={() => void search()}
                        submitBehavior="submit"
                        placeholder="Search"
                        style={{
                            flex: 1,
                            fontSize: T.ui,
                            borderWidth: 0,
                            backgroundColor: 'transparent',
                            color: C().fg,
                            placeholderColor: C().fg3,
                        }}
                    />
                </View>
            </View>
            <Scroll style={{ flex: 1 }}>
                <View style={{ padding: S.xl, gap: S.xl }}>
                    <If when={INTRO[connectorsTab()]}>
                        <Text style={{ fontSize: T.body, lineHeight: z(21), color: C().fg2 }}>
                            {INTRO[connectorsTab()] ?? ''}
                        </Text>
                    </If>
                    <If when={connectorsTab() === 'Extensions'}>
                        <Extensions />
                    </If>
                    <If when={connectorsTab() === 'Accounts' && accounts().length === 0}>
                        <View
                            style={{
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: S.md,
                                padding: S.lg,
                                borderRadius: R.md,
                                borderWidth: 1,
                                borderColor: C().border,
                                backgroundColor: C().raised,
                            }}
                        >
                            <Text style={{ flex: 1, fontSize: T.ui, color: C().fg }}>
                                No accounts yet. Mail and Calendar sign in with one; so can other
                                channels and signals that need your Google or Microsoft data.
                            </Text>
                            <Button
                                label="Add account…"
                                tone="primary"
                                onPress={() => addAccount()}
                            />
                        </View>
                    </If>
                    <If when={connectorsTab() === 'MCP servers'}>
                        <If when={mcpList().length === 0}>
                            <View
                                style={{
                                    gap: S.md,
                                    padding: S.lg,
                                    borderRadius: R.md,
                                    borderWidth: 1,
                                    borderColor: C().border,
                                    backgroundColor: C().raised,
                                }}
                            >
                                <Text style={{ fontSize: T.ui, color: C().fg }}>
                                    No MCP servers yet.
                                </Text>
                                <Muted>
                                    Common ones: a filesystem server for a folder you choose, a
                                    database you query, your issue tracker's or docs site's own
                                    server. Most have a command to run or an address to paste.
                                </Muted>
                                <View style={{ alignSelf: 'flex-start' }}>
                                    <Button
                                        label="Add server"
                                        tone="primary"
                                        onPress={() => addingMcp.set(true)}
                                    />
                                </View>
                            </View>
                        </If>
                        <View style={{ gap: S.md }}>
                            <Each of={mcpList()} key={(s: McpServer) => s.name}>
                                {(s) => (
                                    <McpCard
                                        s={s}
                                        busy={() => !!busy()}
                                        onRemove={() =>
                                            void run(`Removing ${s().name}`, [
                                                'pi',
                                                'mcp',
                                                'remove',
                                                s().name,
                                            ])
                                        }
                                    />
                                )}
                            </Each>
                        </View>
                    </If>
                    <If
                        when={
                            !['MCP servers', 'Extensions'].includes(connectorsTab()) &&
                            sections().length === 0
                        }
                    >
                        <Muted>
                            {query().trim()
                                ? `Nothing matches “${query().trim()}”.`
                                : 'Nothing here yet.'}
                        </Muted>
                    </If>
                    <Each
                        of={
                            ['MCP servers', 'Extensions'].includes(connectorsTab())
                                ? []
                                : sections()
                        }
                        key={(s: { label: string; items: Item[] }) => s.label}
                    >
                        {(s) => (
                            <View style={{ gap: S.md }}>
                                <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg2 }}>
                                    {s().label}
                                </Text>
                                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S.md }}>
                                    <Each of={s().items} key={(i: Item) => i.id}>
                                        {(i) => <CardView item={i} />}
                                    </Each>
                                </View>
                            </View>
                        )}
                    </Each>
                </View>
            </Scroll>
            <If when={sheet()}>
                <Sheet />
            </If>
            <If when={addingMcp()}>
                <AddServerSheet
                    busy={() => !!busy()}
                    onClose={() => addingMcp.set(false)}
                    onAdd={(args, name) =>
                        void run(`Adding ${name}`, args).then(() => addingMcp.set(false))
                    }
                />
            </If>
        </View>
    );
}
