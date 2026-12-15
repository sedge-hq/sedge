// A directory of individual connectors. The setup form is shared with Channels and Signals.
// Daemon RPCs where it has them (Kinds, Connections, Connect, Disconnect, ReloadKinds, Accounts,
// SignOut); the `sedge` CLI where it doesn't (install / uninstall, `pi mcp`, `pi install`). The
// CLI runs with the build's environment: a dev build's throwaway folders, or yours in a release.
import type { McpServerSpec } from '../../../../packages/core/src/mcp-spec';
import { messageOf } from '../daemon';
import { serverStatus } from '../mcp-words';
import { mcpServersChanged } from '../pi';
import { computed, effect, Image, Scroll, signal, Text, View, type ScrollRef } from 'nsh';
import { AlertDialog, Input } from 'nsh/base';
import {
    connectorCards,
    isConfigured,
    categories,
    filterOptions,
    sectionsFor,
    type Directory,
    type Section,
    type Item,
    type Status,
    type Category,
} from '../connector-directory';
import { officialKind } from '../official-kinds';
import { Choice } from '../browse-controls';
import { screen } from '../shell';
import { isMac } from '../prefs';
import { openAdd, openEdit, remove } from './connect-form';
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
async function searchNpm(keyword: string, text: string, signal: AbortSignal): Promise<NpmHit[]> {
    const q = encodeURIComponent(`keywords:${keyword} ${text}`.trim());
    const res = await fetch(`https://registry.npmjs.org/-/v1/search?text=${q}&size=40`, { signal });
    if (!res.ok) throw new Error('The community directory is unavailable.');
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

const category = signal<Category>('All');
const status = signal<Status>('All states');
const searchState = signal<'idle' | 'searching' | 'done' | 'failed'>('idle');
let request: AbortController | undefined;
let content: ScrollRef | undefined;
function top() {
    content?.scrollTo({ y: 0, animated: false });
}

function newSearch(value: string) {
    request?.abort();
    request = undefined;
    community.set([]);
    searchState.set('idle');
    query.set(value);
    top();
}
function switchTab(t: Tab, text = '') {
    category.set('All');
    status.set('All states');
    connectorsTab.set(t);
    newSearch(text);
    if (t === 'MCP servers' || t === 'All') void loadCli();
}
export function findConnector(text = '') {
    screen.set('connectors');
    switchTab('All', text);
}

async function searchCommunity() {
    if (searchState() === 'searching') return;
    const controller = new AbortController();
    request = controller;
    searchState.set('searching');
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
        const found = await searchNpm('sedge-kit', query().trim(), controller.signal);
        if (request === controller) {
            community.set(found.filter((h) => !h.name.startsWith('@sedge-hq/')));
            searchState.set('done');
        }
    } catch {
        if (request === controller) searchState.set('failed');
    } finally {
        clearTimeout(timeout);
    }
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
    const own = connectorCards(kinds(), connections(), icons());
    const comm: Item[] = community()
        .filter((h) => !kinds().some((k) => k.origin === h.name))
        .map((h) => ({
            id: 'npm:' + h.name,
            name: h.name,
            logo: 'package',
            line: h.description ?? '',
            publisher: h.publisher?.username ?? 'npm',
            section: 'Community',
            kind: 'package',
            pkg: h.name,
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
    return [...own, ...mcp, ...acc, ...comm];
}

const installedKind = (item: Item): KindInfo | undefined =>
    kinds().find(
        (k) =>
            k.name === item.connector && k.type === item.kind && k.origin === (item.pkg ?? 'yours'),
    );
const macOnly = (item: Item) => item.id === 'imessage' && !isMac;

/** Installing the package never activates its other connectors. Only open the kind the user chose. */
async function setup(item: Item) {
    if (busy() || macOnly(item)) return;
    const search = query();
    let kind = installedKind(item);
    if (!kind && item.section === 'By sedge') {
        const previous = sheet();
        const error = await run('Installing ' + item.name, ['install', item.pkg!]);
        if (error) return showToast(error);
        if (sheet() !== previous || screen() !== 'connectors') return;
        kind = installedKind(item);
    }
    if (!kind)
        return showToast(
            'Couldn’t find ' +
                item.name +
                ' in ' +
                item.pkg +
                '. Check for an update or a local connector with the same name.',
        );
    sheet.set(null);
    openAdd(kind, search);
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
                                : props.state === 'Failed' || props.state === 'Needs attention'
                                  ? DANGER
                                  : C().fg3,
                    }}
                />
                <Text style={{ fontSize: T.meta, color: C().fg2 }}>{props.state!}</Text>
            </View>
        </If>
    );
}

function CardView(props: { item: () => Item; width: number }) {
    const hover = signal(false);
    const i = props.item;
    const open = () =>
        i().kind === 'account' && !i().state ? addServiceAccount(i().detail!) : sheet.set(i());
    const configure = () => !!i().connector && !isConfigured(i());
    const action = () =>
        macOnly(i())
            ? 'Mac only'
            : i().kind === 'package'
              ? 'Review'
              : i().kind === 'account' && !i().state
                ? 'Sign in'
                : configure()
                  ? 'Set up'
                  : 'Manage';
    const act = () => (configure() ? void setup(i()) : open());
    return (
        <View
            role="button"
            accessibilityLabel={'Details for ' + i().name}
            onPress={open}
            onMouseEnter={() => hover.set(true)}
            onMouseLeave={() => hover.set(false)}
            style={{
                width: props.width,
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
                <Button
                    label={action()}
                    onPress={act}
                    disabled={macOnly(i()) || (!!busy() && configure())}
                    tooltip={
                        macOnly(i())
                            ? 'iMessage requires a Mac.'
                            : configure() && !i().state
                              ? 'Install ' + i().pkg + ' and show settings for ' + i().name
                              : undefined
                    }
                />
            </View>
        </View>
    );
}

/** All instances of a connector are manageable here. Uninstall applies to the entire package. */
function Sheet() {
    const original = sheet()!;
    const i = () => items().find((item) => item.id === original.id) ?? original;
    const kind = () => installedKind(i());
    const instances = () => (kind() ? connections().filter((c) => c.kind === i().connector) : []);
    const official = () => (i().section === 'By sedge' ? officialKind(i().id) : undefined);
    const siblings = () => kinds().filter((k) => k.origin === i().pkg);
    const used = () => connections().filter((c) => siblings().some((k) => k.name === c.kind));
    const confirming = signal(false);
    const error = signal('');
    const uninstall = async () => {
        const item = i();
        const result = await AlertDialog.show({
            title: 'Uninstall ' + item.pkg + '?',
            description:
                'This removes the following connectors from this computer. ' +
                siblings()
                    .map((k) => officialKind(k.name)?.title ?? k.name)
                    .join(', ') +
                '.',
            actions: [
                { id: 'cancel', label: 'Cancel', role: 'cancel' },
                { id: 'remove', label: 'Uninstall', role: 'destructive' },
            ],
        });
        if (result.action !== 'remove') return;
        const why = await run('Uninstalling ' + item.pkg, ['uninstall', item.pkg!]);
        if (why) error.set(why);
        else sheet.set(null);
    };
    const install = async () => {
        if (!confirming()) return confirming.set(true);
        const item = i();
        error.set('');
        const why = await run('Installing ' + item.name, ['install', item.pkg!]);
        if (why) return error.set(why);
        sheet.set(null);
        newSearch(item.pkg!);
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
                    <If when={official()?.example}>
                        <Text style={{ fontSize: T.meta, color: C().fg3, fontWeight: '600' }}>
                            Try this instruction
                        </Text>
                        <Text style={{ fontSize: T.ui, color: C().fg, userSelect: 'text' }}>
                            {official()?.example ?? ''}
                        </Text>
                    </If>
                    <If when={!!i().pkg && !!i().connector}>
                        <Muted>
                            {i().pkg! +
                                (official() && !kind()
                                    ? ' · Set up installs this package. You choose which connectors to turn on.'
                                    : '')}
                        </Muted>
                    </If>
                    <Each of={instances()} key={(c) => c.name}>
                        {(c) => (
                            <View
                                style={{
                                    gap: S.sm,
                                    borderTopWidth: 1,
                                    borderColor: C().border,
                                    paddingVertical: S.md,
                                }}
                            >
                                <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                                    {c().name}
                                </Text>
                                <Muted>{c().status}</Muted>
                                <View style={{ flexDirection: 'row', gap: S.sm, flexWrap: 'wrap' }}>
                                    <If when={c().type === 'signal'}>
                                        <Button
                                            label="Edit"
                                            onPress={() => {
                                                const selected = c();
                                                sheet.set(null);
                                                openEdit(selected);
                                            }}
                                        />
                                    </If>
                                    <Button
                                        label={
                                            c().type === 'channel'
                                                ? 'View channels'
                                                : 'View signals'
                                        }
                                        onPress={() => {
                                            const target = c().type;
                                            sheet.set(null);
                                            screen.set(
                                                target === 'channel' ? 'channels' : 'signals',
                                            );
                                        }}
                                    />
                                    <Button
                                        label="Remove"
                                        tone="danger"
                                        onPress={() => void remove(c())}
                                    />
                                </View>
                            </View>
                        )}
                    </Each>
                    <If when={confirming()}>
                        <Text style={{ fontSize: T.ui, color: C().fg, lineHeight: z(19) }}>
                            {`${i().pkg} is published on npm by ${i().publisher}, not by sedge. Its code runs on this machine as you. Install it only if you trust them.`}
                        </Text>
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
                    flexWrap: 'wrap',
                }}
            >
                <If when={kind() && !!i().pkg}>
                    <Button
                        label="Uninstall package"
                        tone="danger"
                        disabled={!!busy() || !!used().length}
                        tooltip={
                            used().length
                                ? 'Remove connections using this package first. ' +
                                  used()
                                      .map((c) => c.name)
                                      .join(', ')
                                : undefined
                        }
                        onPress={() => void uninstall()}
                    />
                </If>
                <If when={!!i().connector}>
                    <Button
                        label={
                            macOnly(i())
                                ? 'Mac only'
                                : instances().length
                                  ? 'Add another'
                                  : 'Set up'
                        }
                        tone="primary"
                        disabled={!!busy() || macOnly(i())}
                        onPress={() => void setup(i())}
                    />
                </If>
                <If when={i().kind === 'package'}>
                    <Button
                        label={confirming() ? 'Install anyway' : 'Install'}
                        disabled={!!busy()}
                        tone="primary"
                        onPress={() => void install()}
                    />
                </If>
                <If when={i().kind === 'mcp'}>
                    <Button
                        label="Manage server"
                        disabled={!!busy()}
                        onPress={() => {
                            sheet.set(null);
                            switchTab('MCP servers');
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
    const catalog = () => ['All', 'Channels', 'Signals'].includes(connectorsTab());
    const directory = () => catalog() || connectorsTab() === 'Accounts';
    const width = signal(0);
    const cardWidth = () => {
        const columns = Math.max(1, Math.min(3, Math.floor((width() + S.md) / (z(235) + S.md))));
        return Math.floor((width() - S.md * (columns - 1)) / columns);
    };
    const sections = computed(() =>
        directory()
            ? sectionsFor(items(), connectorsTab() as Directory, query(), category(), status())
            : [],
    );
    const count = () => sections().reduce((n, s) => n + s.items.length, 0);
    if (['All', 'MCP servers'].includes(connectorsTab())) void loadCli();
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
                        maxWidth: '100%',
                        flexWrap: 'wrap',
                        gap: z(2),
                    }}
                >
                    {TABS.map((t) => (
                        <View
                            role="tab"
                            onPress={() => switchTab(t)}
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
                        onChange={({ value }) => newSearch(value)}
                        accessibilityLabel="Find a connector"
                        submitBehavior="submit"
                        placeholder={
                            connectorsTab() === 'Accounts'
                                ? 'Find an account'
                                : connectorsTab() === 'Channels'
                                  ? 'Search channels'
                                  : 'Search by task or service'
                        }
                        style={{
                            flex: 1,
                            fontSize: T.ui,
                            borderWidth: 0,
                            backgroundColor: 'transparent',
                            color: C().fg,
                            placeholderColor: C().fg3,
                        }}
                    />
                    <If when={query()}>
                        <View
                            role="button"
                            accessibilityLabel="Clear search"
                            onPress={() => newSearch('')}
                            style={{ padding: S.xs }}
                        >
                            <Icon name="x" size={13} />
                        </View>
                    </If>
                </View>
            </View>
            <If when={connectorsTab() === 'Channels' || connectorsTab() === 'Signals'}>
                <View
                    style={{
                        paddingHorizontal: S.xl,
                        paddingTop: S.md,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: S.sm,
                        flexWrap: 'wrap',
                    }}
                >
                    <If when={connectorsTab() === 'Signals'}>
                        {(['All', ...categories] as Category[]).map((group) => (
                            <View
                                role="button"
                                onPress={() => {
                                    category.set(group);
                                    top();
                                }}
                                style={{
                                    paddingHorizontal: S.md,
                                    height: z(28),
                                    justifyContent: 'center',
                                    borderRadius: R.sm,
                                    backgroundColor:
                                        group === category() ? C().selected : 'transparent',
                                }}
                            >
                                <Text
                                    style={{
                                        fontSize: T.ui,
                                        fontWeight: group === category() ? '600' : '400',
                                        color: group === category() ? C().fg : C().fg2,
                                    }}
                                >
                                    {group}
                                </Text>
                            </View>
                        ))}
                    </If>
                    <View style={{ flex: 1 }} />
                    <Muted>{count() + (count() === 1 ? ' result' : ' results')}</Muted>
                    <Choice
                        title="Filter by setup"
                        options={filterOptions}
                        value={status()}
                        choose={(s: Status) => {
                            status.set(s);
                            top();
                        }}
                    />
                </View>
            </If>
            <If
                when={connectorsTab() === 'Extensions'}
                else={
                    <Scroll
                        ref={(ref) => {
                            content = ref;
                        }}
                        style={{ flex: 1, minHeight: 0 }}
                    >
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
                            <If when={directory() && !sections().length}>
                                <View style={{ gap: S.sm, alignItems: 'flex-start' }}>
                                    <Muted>
                                        {query().trim()
                                            ? 'No results for “' + query().trim() + '”.'
                                            : 'No connectors match those filters.'}
                                    </Muted>
                                    <Button
                                        label="Show all"
                                        onPress={() => switchTab(connectorsTab())}
                                    />
                                </View>
                            </If>
                            <Each of={sections()} key={(s: Section) => s.label}>
                                {(s) => (
                                    <View style={{ gap: S.md }}>
                                        <View
                                            style={{
                                                flexDirection: 'row',
                                                gap: S.sm,
                                                alignItems: 'center',
                                                justifyContent: 'space-between',
                                                flexWrap: 'wrap',
                                            }}
                                        >
                                            <Text
                                                style={{
                                                    fontSize: T.body,
                                                    fontWeight: '600',
                                                    color: C().fg,
                                                }}
                                            >
                                                {s().label}
                                            </Text>
                                            <If when={s().more}>
                                                <Button
                                                    label={s().more?.title ?? ''}
                                                    onPress={() => switchTab(s().more!.tab)}
                                                />
                                            </If>
                                        </View>
                                        <View
                                            onLayout={(e) => width.set(e.bounds.size.width)}
                                            style={{
                                                flexDirection: 'row',
                                                flexWrap: 'wrap',
                                                gap: S.md,
                                            }}
                                        >
                                            <If when={width() > 0}>
                                                <Each of={s().items} key={(i: Item) => i.id}>
                                                    {(i) => (
                                                        <CardView item={i} width={cardWidth()} />
                                                    )}
                                                </Each>
                                            </If>
                                        </View>
                                    </View>
                                )}
                            </Each>
                            <If when={catalog()}>
                                <View
                                    style={{
                                        gap: S.md,
                                        borderTopWidth: 1,
                                        borderColor: C().border,
                                        paddingVertical: S.lg,
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        flexWrap: 'wrap',
                                    }}
                                >
                                    <View style={{ flex: 1, minWidth: z(220) }}>
                                        <If
                                            when={searchState() === 'searching'}
                                            else={
                                                <Muted>
                                                    {searchState() === 'failed'
                                                        ? 'Couldn’t reach npm. Check your connection and try again.'
                                                        : searchState() === 'done'
                                                          ? sections().some(
                                                                (s) =>
                                                                    s.label ===
                                                                    'Community packages',
                                                            )
                                                              ? 'Community packages run code on your computer. Only install packages you trust.'
                                                              : 'No other matching packages found on npm.'
                                                          : 'Looking for more? Community search sends your search terms to npm.'}
                                                </Muted>
                                            }
                                        >
                                            <Working label="Searching community packages…" />
                                        </If>
                                    </View>
                                    <Button
                                        label={
                                            searchState() === 'failed'
                                                ? 'Retry'
                                                : 'Search community'
                                        }
                                        disabled={searchState() === 'searching'}
                                        onPress={() => void searchCommunity()}
                                    />
                                </View>
                            </If>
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
