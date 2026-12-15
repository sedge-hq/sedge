// What sedge connects to, as a directory: a segmented control (All, Channels, Signals, MCP
// servers, Extensions, Accounts), cards in a grid with a logo, a line and their state, one quiet
// button each, and a sheet with the details, the settings form and the actions. sedge's own
// packages under "By sedge"; npm search results (sedge-kit and pi packages) under "Community".
// Daemon RPCs where it has them (Kinds, Connections, Connect, Disconnect, ReloadKinds, Accounts,
// SignOut); the `sedge` CLI where it doesn't (install / uninstall, `pi mcp`, `pi install`). The
// CLI runs with the build's environment: a dev build's throwaway folders, or yours in a release.
import type { McpServerSpec } from '../../../../packages/core/src/mcp-spec';
import { messageOf } from '../daemon';
import { serverStatus } from '../mcp-words';
import { mcpServersChanged } from '../pi';
import { effect, Image, Scroll, signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import { config } from '../config';
import { sedgeRun } from '../run';
import { Icon } from '../glyphs';
import {
    accounts,
    connections,
    daemon,
    icons,
    kinds,
    refresh,
    refreshSettings,
    type KindInfo,
} from '../store';
import { whyFailed } from '../plain';
import { Popup } from '../popup';
import { showToast } from '../chatmeta';
import { C, R, S, SEDGE, T, z, DANGER } from '../theme';
import { Button, Header, Muted, tip } from '../ui';
import { addAccount, addServiceAccount } from '../accounts';
import { accountFor } from '../connect-words';
import { kindMark, markSource } from '../brand';
import { Working } from '../sprout';
import { Extensions } from './extensions';
import { Skills } from './skills';
import {
    AddServerSheet,
    EditServerSheet,
    editingMcp,
    McpCard,
    mcpChecking,
    mcpList,
    parseMcpList,
    type McpServer,
} from './mcp';

type Tab = 'All' | 'Channels' | 'Signals' | 'MCP servers' | 'Extensions' | 'Skills' | 'Accounts';
/** What each tab is, in a sentence: the ⓘ beside the tabs says it on hover. */
const INTRO: Partial<Record<Tab, string>> = {
    Channels:
        'Channels are where you and sedge talk: it answers you there, asks for approvals and tells you what happened while you were away.',
    Signals:
        'Signals wake sedge when something happens: a CI run fails, a page changes, mail arrives, a sensor reports. It decides what to do and tells you on a channel.',
    'MCP servers': "MCP servers give sedge more tools: your files, a database, a service's API.",
    Extensions:
        "Extensions add to sedge's chats: commands like /review, tools like web search, a status line, how it compacts long chats. They're pi packages, shared by the app and the sedge command.",
    Skills: "Skills are instructions sedge follows when a task calls for one: filling PDFs, a team's way of writing, a deploy checklist. Every chat and run has them.",
    Accounts: 'Sign in once, then choose this account when you set up a channel or signal.',
};
const TABS: Tab[] = [
    'All',
    'Channels',
    'Signals',
    'MCP servers',
    'Extensions',
    'Skills',
    'Accounts',
];
export const connectorsTab = signal<Tab>('All');

/** A card's mark: the brand from Simple Icons, Microsoft's squares, or a neutral icon (brand.ts). */
const logo = (name: string) => markSource(name, C().fg);

/** A card's mark at `size`: the emoji sedge gave it, else its brand or plain icon. */
function Mark(props: { item: () => Item; size: number }) {
    return (
        <If
            when={props.item().icon}
            else={
                <Image
                    src={logo(props.item().logo)}
                    style={{ width: z(props.size), height: z(props.size) }}
                />
            }
        >
            <Text style={{ fontSize: z(props.size - 2), lineHeight: z(props.size + 2) }}>
                {props.item().icon ?? ''}
            </Text>
        </If>
    );
}

type Item = {
    id: string;
    name: string;
    logo: string;
    line: string;
    publisher: string;
    section: 'By sedge' | 'Community' | 'Configured' | 'Installed' | 'Accounts';
    kind: 'channel' | 'signal' | 'mcp' | 'account';
    state?: 'Connected' | 'Installed' | 'Failed' | 'Sign in again';
    /** npm package or CLI target. */
    pkg?: string;
    detail?: string;
    /** The emoji sedge gave it (`set_icon`), shown instead of its mark. */
    icon?: string;
};

const FIRST_PARTY: Array<[string, Item['kind'], string]> = [
    ['telegram', 'channel', 'Chat with sedge on Telegram, with approve and deny buttons.'],
    ['slack', 'channel', 'Chat with sedge in Slack.'],
    ['discord', 'channel', 'Chat with sedge in a DM with your Discord bot.'],
    ['ntfy', 'channel', 'Push notifications on your phone, with replies and approve buttons.'],
    ['mail', 'channel', 'Mail: new messages wake sedge; it can send.'],
    ['github', 'signal', 'CI runs, pull requests and issues.'],
    ['web', 'signal', 'Pages and feeds that change.'],
    ['local', 'signal', 'Webhooks, files and commands on this machine.'],
    ['mqtt', 'signal', 'MQTT topics: sensors and home automation.'],
    ['calendar', 'signal', 'Event reminders and a daily agenda from an iCal link.'],
];

/**
 * The agent folder every CLI child uses. pi reads it from `<APP>_CODING_AGENT_DIR`, where APP is
 * the name in the package.json it was branded with: sedge's load-pi.ts brands it "sedge", so the
 * variable that counts is SEDGE_CODING_AGENT_DIR (PI_CODING_AGENT_DIR is set too, for plain pi).
 */
export const AGENT_DIR = config.agentDir;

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
const mcpProblem = signal('');
const busy = signal<string | null>(null);
const sheet = signal<Item | null>(null);
const addingMcp = signal(false);

async function addPackageServer(name: string, server: McpServerSpec) {
    if (busy()) return;
    busy.set('Connecting ' + name);
    try {
        const state = await daemon.call<string>('AddMcpServer', { name, server, secrets: {} });
        addingMcp.set(false);
        if (!state.startsWith('ready')) showToast(`Saved ${name}. ${state}`);
        else showToast(`${name} is connected. Open a new chat or type /reload to use it.`);
        void loadCli(true);
    } catch (e) {
        showToast('Couldn’t add ' + name + '. ' + messageOf(e));
    } finally {
        busy.set(null);
    }
}

async function removeServer(server: McpServer) {
    if (busy()) return;
    const name = server.name;
    const label = 'Removing ' + name;
    // Sedge's daemon owns global entries and their keychain items. Pi owns project config.
    if (server.scope === 'project') {
        const why = await run(label, ['pi', 'mcp', 'remove', name, '--local']);
        if (why) showToast(why);
        return;
    }
    busy.set(label);
    try {
        await daemon.call('RemoveMcpServer', { name });
        showToast('Removed ' + name + '. Reload open chats to stop using it.');
        await loadCli(true);
    } catch (e) {
        showToast('Couldn’t remove ' + name + '. ' + messageOf(e));
    } finally {
        busy.set(null);
    }
}

// A chat added or removed an MCP server: read the list again (the first change, not at start).
let seenMcpChange = 0;
effect(() => {
    const now = mcpServersChanged();
    if (now === seenMcpChange) return;
    seenMcpChange = now;
    void loadCli(true);
});

// The overview and the MCP tab share the same slow check. A change invalidates
// any check started before it, even if the old process finishes last.
let listing: Promise<void> | undefined;
let revision = 0;
export function loadCli(changed = false): Promise<void> {
    if (listing && !changed) return listing;
    const mine = ++revision;
    mcpChecking.set(true);
    mcpProblem.set('');
    listing = sedge(['pi', 'mcp', 'list', '--json'], 60_000)
        .then(({ code, stdout, stderr }) => {
            if (mine !== revision) return;
            if (code !== 0 && !stdout.trim())
                throw new Error(whyFailed(stderr) || 'Check the server settings and try again.');
            const { servers, errors } = parseMcpList(stdout);
            mcpList.set(servers);
            if (errors.length) mcpProblem.set(errors.join('\n'));
        })
        .catch((e) => {
            if (mine === revision) mcpProblem.set('Couldn’t check MCP servers. ' + messageOf(e));
        })
        .finally(() => {
            if (mine !== revision) return;
            listing = undefined;
            mcpChecking.set(false);
        });
    return listing;
}

let request = 0;
let delayed: ReturnType<typeof setTimeout> | undefined;
function queueSearch(text: string, delay = 0) {
    clearTimeout(delayed);
    const mine = ++request;
    query.set(text);
    community.set([]);
    if (['Skills', 'Extensions', 'MCP servers', 'Accounts'].includes(connectorsTab())) return;
    delayed = setTimeout(() => {
        void searchNpm('sedge-kit', text)
            .then((found) => {
                if (request === mine)
                    community.set(found.filter((h) => !h.name.startsWith('@sedge-hq/')));
            })
            .catch(() => undefined);
    }, delay);
}

/** Runs a `sedge` command and shows its progress as `label`; says why it failed, if it did. */
export async function run(label: string, args: string[]): Promise<string | null> {
    busy.set(label);
    try {
        const { code, stdout, stderr } = await sedge(args, 300_000);
        if (code !== 0) console.warn(`${label}: ${stderr}`);
        await daemon.call('ReloadKinds').catch(() => undefined);
        await Promise.all([refreshSettings(), refresh(), loadCli(true)]);
        return code === 0 ? null : whyFailed(stderr || stdout) || "It didn't work.";
    } catch (e) {
        console.warn(`${label}: ${String(e)}`);
        return "It didn't work.";
    } finally {
        busy.set(null);
    }
}

function items(): Item[] {
    const kindNamed = (n: string) =>
        kinds().find((k) => k.name === n || k.origin === `@sedge-hq/${n}`);
    // A package's kinds can have other names (github's github-ci, local's files): by its origin.
    const connected = (n: string) =>
        connections().some(
            (c) =>
                c.running &&
                (c.kind === n ||
                    kinds().find((k) => k.name === c.kind)?.origin === `@sedge-hq/${n}`),
        );
    const own: Item[] = FIRST_PARTY.map(([n, kind, line]) => ({
        id: n,
        name:
            ({ github: 'GitHub', mqtt: 'MQTT', ntfy: 'ntfy' } as Record<string, string>)[n] ??
            n[0]!.toUpperCase() + n.slice(1),
        logo: kindMark(n),
        line,
        publisher: 'sedge',
        section: 'By sedge',
        kind,
        pkg: n,
        state: connected(n) ? 'Connected' : kindNamed(n) ? 'Installed' : undefined,
        icon: icons()[`kind:${kindNamed(n)?.name ?? n}`],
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
            icon: icons()[`kind:${k.name}`],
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
    const mcp: Item[] = mcpList().map((m) => ({
        id: `mcp:${m.name}`,
        name: m.name,
        logo: 'mcp',
        line:
            m.state === 'connected'
                ? `MCP server · ${m.tools} tool${m.tools === 1 ? '' : 's'}`
                : serverStatus(m),
        publisher: '',
        section: 'Configured',
        kind: 'mcp',
        state:
            m.state === 'failed' ? 'Failed' : m.state === 'connected' ? 'Connected' : 'Installed',
        icon: icons()[`mcp:${m.name}`],
    }));
    const acc: Item[] = [
        ...accounts().map((a) => ({
            id: `acc:${a.name}`,
            name: a.title,
            logo: /google|microsoft|outlook|github|slack/i.test(a.provider)
                ? kindMark(a.provider)
                : 'key',
            // Who it is, and what it's for: two X accounts read apart.
            line: [a.address ?? a.provider, accountFor(a, kinds()).join(', ')]
                .filter(Boolean)
                .join(' · for '),
            icon: icons()[`account:${a.name}`],
            publisher: '',
            section: 'Configured' as const,
            kind: 'account' as const,
            state: a.problem ? ('Sign in again' as const) : ('Connected' as const),
            detail: a.name,
        })),
        ...(['Google', 'Microsoft', 'GitHub', 'Slack'] as const)
            // Slack's OAuth app needs the user scopes provided by the installed channel.
            .filter(
                (p) =>
                    p !== 'Slack' ||
                    (connectorsTab() === 'Accounts' &&
                        kinds().some((k) =>
                            k.fields.some((f) =>
                                f.account?.some((a) => a.name === 'slack' && a.scopes.length > 0),
                            ),
                        )),
            )
            .filter((p) => !accounts().some((a) => a.provider.toLowerCase() === p.toLowerCase()))
            .map((p) => ({
                id: `acc-new:${p}`,
                name: p,
                logo: kindMark(p),
                detail: p.toLowerCase(),
                line: {
                    Google: 'Gmail and Google Workspace mail',
                    Microsoft: 'Outlook and Microsoft 365 mail',
                    GitHub: 'Issues, pull requests and Actions',
                    Slack: 'Messages and files in your workspace',
                }[p],
                publisher: '',
                section: 'Accounts' as const,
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
                        borderRadius: R.round(z(6)),
                        backgroundColor:
                            props.state === 'Connected'
                                ? SEDGE
                                : props.state === 'Failed'
                                  ? DANGER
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
    const open = () =>
        i().kind === 'account' && !i().state ? addServiceAccount(i().detail!) : sheet.set(i());
    const action = () =>
        i().kind === 'mcp'
            ? 'Manage'
            : i().kind === 'account'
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
            onPress={open}
            onMouseEnter={() => hover.set(true)}
            onMouseLeave={() => hover.set(false)}
            style={{
                width: z(268),
                minHeight: z(112),
                padding: S.md + 2,
                gap: S.sm,
                borderRadius: R.lg,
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
                        borderRadius: R.md,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: C().sunken,
                        borderWidth: 1,
                        borderColor: C().border,
                    }}
                >
                    <Mark item={i} size={18} />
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
                <Button label={action()} onPress={open} />
            </View>
        </View>
    );
}

/** The detail sheet: what it is and does, its settings (secrets hidden), and its actions. */
function Sheet() {
    // As it is now, not as it was when pressed: an install changes it while it's open.
    const i = () => items().find((item) => item.id === sheet()!.id) ?? sheet()!;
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
    /** A package from someone else: pressed Install, not confirmed yet. */
    const confirming = signal(false);
    const act = async (label: string, args: string[], closes = false) => {
        confirming.set(false);
        error.set('');
        const why = await run(label, args);
        if (why) error.set(why);
        else if (closes) sheet.set(null);
    };
    const install = () => void act(`Installing ${i().name}`, ['install', i().pkg!]);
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
        <Popup
            label={i().name}
            onClose={() => sheet.set(null)}
            width={520}
            style={{ padding: S.xl, gap: S.md }}
        >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.md }}>
                <View
                    style={{
                        width: z(44),
                        height: z(44),
                        borderRadius: R.md,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: C().sunken,
                        borderWidth: 1,
                        borderColor: C().border,
                    }}
                >
                    <Mark item={i} size={24} />
                </View>
                <View style={{ flex: 1, gap: z(2) }}>
                    <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
                        {i().name}
                    </Text>
                    <Text
                        style={{ fontSize: T.meta, color: C().fg3 }}
                    >{`${i().kind === 'mcp' ? 'MCP server' : i().kind === 'account' ? 'Account' : i().kind === 'channel' ? 'Channel' : 'Signal'}${i().publisher ? ` · by ${i().publisher}` : ''}`}</Text>
                </View>
                <StateDot state={i().state} />
            </View>
            <Text style={{ fontSize: T.ui, color: C().fg2, lineHeight: z(19) }}>{i().line}</Text>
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
                    <If when={confirming()}>
                        <Text style={{ fontSize: T.ui, color: C().fg, lineHeight: z(19) }}>
                            {`${i().pkg} is published on npm by ${i().publisher}, not by sedge. Its code runs on this machine as you. Install it only if you trust them.`}
                        </Text>
                    </If>
                    <If when={invite()}>
                        <Text
                            style={{ fontSize: T.ui, color: SEDGE, userSelect: 'text' }}
                        >{`Open this link to pair: ${invite()}`}</Text>
                    </If>
                    <If when={error()}>
                        <Text style={{ fontSize: T.meta, color: DANGER }}>{error()}</Text>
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
                            disabled={!!busy()}
                            onPress={() =>
                                void act(`Uninstalling ${i().name}`, ['uninstall', i().pkg!], true)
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
                            label={
                                busy() ? `${busy()}…` : confirming() ? 'Install anyway' : 'Install'
                            }
                            tone="primary"
                            disabled={!!busy()}
                            onPress={() =>
                                i().section === 'By sedge' || confirming()
                                    ? install()
                                    : confirming.set(true)
                            }
                        />
                    </If>
                    <If when={kind() && !connection()}>
                        <Button label="Connect" tone="primary" onPress={() => void connect()} />
                    </If>
                </If>
                <If when={i().kind === 'mcp'}>
                    <Button
                        label="Manage server"
                        disabled={!!busy()}
                        onPress={() => {
                            sheet.set(null);
                            connectorsTab.set('MCP servers');
                            void loadCli();
                        }}
                    />
                </If>
                <If when={i().kind === 'account' && i().state}>
                    <Button
                        label="Sign in again"
                        onPress={() => {
                            const account = accounts().find((a) => a.name === i().detail);
                            if (account) {
                                sheet.set(null);
                                addAccount(account);
                            }
                        }}
                    />
                    <Button
                        label="Sign out"
                        onPress={() =>
                            void daemon
                                .call('SignOut', { name: i().detail! })
                                .then(refreshSettings)
                                .then(() => sheet.set(null))
                                .catch((e) => showToast('Couldn’t sign out. ' + messageOf(e)))
                        }
                    />
                </If>
                <Button label="Close" onPress={() => sheet.set(null)} />
            </View>
        </Popup>
    );
}

export function Connectors() {
    effect(() => {
        if (daemon.status() === 'connected') void refreshSettings();
    });
    queueSearch(query());
    if (['All', 'MCP servers'].includes(connectorsTab())) void loadCli();
    const sections = () => {
        const list = items();
        const order: Item['section'][] = [
            'Configured',
            'Installed',
            'By sedge',
            'Accounts',
            'Community',
        ];
        return order
            .map((s) => ({ label: s, items: list.filter((i) => i.section === s) }))
            .filter((s) => s.items.length > 0);
    };
    return (
        <View style={{ flex: 1 }}>
            <Header title="Connectors">
                <If when={busy()}>
                    <Working label={`${busy()}…`} />
                </If>
                <If when={connectorsTab() === 'Accounts'}>
                    <Button label="Add account" tone="primary" onPress={() => addAccount()} />
                </If>
                <If when={connectorsTab() === 'MCP servers'}>
                    <Button
                        label={mcpChecking() ? 'Checking' : 'Check again'}
                        icon="retry"
                        disabled={mcpChecking()}
                        onPress={() => void loadCli()}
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
                        borderRadius: R.md,
                        backgroundColor: C().sunken,
                        gap: z(2),
                    }}
                >
                    {TABS.map((t) => (
                        <View
                            role="tab"
                            onPress={() => {
                                connectorsTab.set(t);
                                queueSearch('');
                                if (t === 'MCP servers' || t === 'All') void loadCli();
                            }}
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
                <If when={INTRO[connectorsTab()]}>
                    <View
                        tooltip={tip(INTRO[connectorsTab()] ?? '')}
                        accessibilityLabel={INTRO[connectorsTab()] ?? ''}
                        style={{ padding: z(4) }}
                    >
                        <Icon name="info" size={15} />
                    </View>
                </If>
                <View
                    style={{
                        display: ['MCP servers', 'Extensions', 'Skills'].includes(connectorsTab())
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
                    <Icon name="search" size={13} />
                    <Input
                        value={query()}
                        onChange={({ value }) => queueSearch(value, 300)}
                        onSubmit={() => queueSearch(query())}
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
            <If
                when={connectorsTab() === 'Extensions'}
                else={
                    <Scroll style={{ flex: 1 }}>
                        <View style={{ padding: S.xl, gap: S.xl }}>
                            <If when={connectorsTab() === 'Skills'}>
                                <Skills />
                            </If>

                            <If
                                when={
                                    connectorsTab() === 'Accounts' &&
                                    accounts().length === 0 &&
                                    !query().trim()
                                }
                            >
                                <Muted>
                                    Sign in once, then choose the account when you set up a channel
                                    or signal.
                                </Muted>
                            </If>
                            <If when={connectorsTab() === 'MCP servers'}>
                                <If when={mcpChecking() && mcpList().length === 0}>
                                    <Working label="Checking MCP servers…" />
                                </If>
                                <If when={!!mcpProblem()}>
                                    <Muted>{mcpProblem()}</Muted>
                                </If>
                                <If
                                    when={!mcpChecking() && !mcpProblem() && mcpList().length === 0}
                                >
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
                                            Add a package, a web address or a program you already
                                            use. Packages run with sedge’s built-in runtime.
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
                                                onChanged={() => void loadCli(true)}
                                                onRemove={() => void removeServer(s())}
                                            />
                                        )}
                                    </Each>
                                </View>
                            </If>
                            <If
                                when={
                                    !['MCP servers', 'Extensions', 'Skills'].includes(
                                        connectorsTab(),
                                    ) && sections().length === 0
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
                                    ['MCP servers', 'Extensions', 'Skills'].includes(
                                        connectorsTab(),
                                    )
                                        ? []
                                        : sections()
                                }
                                key={(s: { label: string; items: Item[] }) => s.label}
                            >
                                {(s) => (
                                    <View style={{ gap: S.md }}>
                                        <Text
                                            style={{
                                                fontSize: T.ui,
                                                fontWeight: '600',
                                                color: C().fg2,
                                            }}
                                        >
                                            {s().label === 'Accounts' &&
                                            connectorsTab() === 'Accounts'
                                                ? 'Available services'
                                                : s().label}
                                        </Text>
                                        <View
                                            style={{
                                                flexDirection: 'row',
                                                flexWrap: 'wrap',
                                                gap: S.md,
                                            }}
                                        >
                                            <Each of={s().items} key={(i: Item) => i.id}>
                                                {(i) => <CardView item={i} />}
                                            </Each>
                                        </View>
                                    </View>
                                )}
                            </Each>
                        </View>
                    </Scroll>
                }
            >
                <Extensions />
            </If>
            <If when={sheet()}>
                <Sheet />
            </If>
            <If when={editingMcp()}>
                <EditServerSheet onChanged={() => void loadCli(true)} />
            </If>
            <If when={addingMcp()}>
                <AddServerSheet
                    busy={() => !!busy()}
                    onClose={() => addingMcp.set(false)}
                    onPackage={(name, spec) => void addPackageServer(name, spec)}
                    onAdd={(args, name) =>
                        void run(`Adding ${name}`, args).then((why) =>
                            why ? showToast(why) : addingMcp.set(false),
                        )
                    }
                />
            </If>
        </View>
    );
}
