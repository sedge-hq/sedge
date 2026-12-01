// Services sedge signs in to with OAuth (Google, Microsoft, any OAuth 2.0 service), as the TUI's
// sign_in tool does (apps/cli/src/account-tools.ts): the browser does the signing in (StartSignIn
// gives the page, FinishSignIn waits for it) and the daemon keeps the tokens in the keychain. The
// providers come from the daemon: the ones installed kinds sign in with (Kinds: every setting with
// `account`), each with what uses it. A client ID and secret the user types go only into the RPC.
import { Clipboard, Scroll, signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import { Icon } from './glyphs';
import { openExternal } from './run';
import { Keys } from './rewind';
import { accounts, connections, daemon, kinds, refreshSettings, type Account } from './store';
import { connectorsTab } from './screens/connectors';
import { screen } from './shell';
import { C, R, S, SEDGE, T, z } from './theme';
import { Button, Muted } from './ui';
import { BUILT_IN } from './builtin-providers';
import {
    customProvider,
    NO_ADVANCED,
    notUsedYet,
    type CustomAdvanced,
    featureOf,
    listWords,
    permissionPoints,
    redirectFor,
    type Provider,
} from './oauth-words';

export { featureOf, permissionPoints } from './oauth-words';

/** A provider, and what uses it: the installed features that sign in with it (none: not used yet). */
type Found = { provider: Provider; usedBy: string[] };

/** Every provider sedge can sign in to here: the installed kinds', scopes merged, with what uses each. */
export function providers(): Found[] {
    const by = new Map<string, Found>();
    for (const p of BUILT_IN)
        by.set(p.name, { provider: { ...p, scopes: [...p.scopes] }, usedBy: [] });
    for (const kind of kinds())
        for (const field of kind.fields as Array<{ account?: Provider[] }>)
            for (const p of field.account ?? []) {
                const found = by.get(p.name) ?? { provider: { ...p, scopes: [] }, usedBy: [] };
                // What installed kinds say wins over the built-in description.
                if (found.usedBy.length === 0)
                    found.provider = { ...p, scopes: found.provider.scopes };
                found.provider.scopes = [...new Set([...found.provider.scopes, ...p.scopes])];
                const feature = featureOf(kind.name, kind.summary);
                if (!found.usedBy.includes(feature)) found.usedBy.push(feature);
                by.set(p.name, found);
            }
    return [...by.values()].sort(
        (a, b) => Number(b.usedBy.length > 0) - Number(a.usedBy.length > 0),
    );
}

/** What uses an account, in plain words: its connections' features. */
export function accountUses(a: Account): string[] {
    const features = a.usedBy.map((name) => {
        const c = connections().find((x) => x.name === name);
        const kind = kinds().find((k) => k.name === c?.kind);
        return c ? featureOf(c.kind, kind?.summary) : name;
    });
    return [...new Set(features)];
}

/** The page where the user makes their own app, by provider. */
const CONSOLE: Record<string, string> = {
    google: 'https://console.cloud.google.com/apis/credentials',
    microsoft: 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps',
    github: 'https://github.com/settings/developers',
    slack: 'https://api.slack.com/apps',
};

const messageOf = (e: unknown) =>
    (
        /"message":"((?:[^"\\]|\\.)*)"/.exec(String(e))?.[1] ?? String(e).replace(/^Error: /, '')
    ).replace(/\\"/g, '"');

/** Dev builds' UI checks look at the URL instead of opening the browser. */
export const openBrowser = signal(true);

type Step =
    | { at: 'choose' }
    | { at: 'details'; found: Found; again: boolean; message?: string }
    | { at: 'custom'; message?: string }
    | { at: 'waiting'; found: Found; url: string; name: string }
    | { at: 'done'; account: Account };

export const accountSheet = signal<Step | null>(null);
const name = signal('');
const clientId = signal('');
const clientSecret = signal('');
const advanced = signal(false);
/** The Custom… form. */
const custom = {
    name: signal(''),
    title: signal(''),
    authorize: signal(''),
    token: signal(''),
    scopes: signal(''),
    pkce: signal(true),
    loopback: signal<'127.0.0.1' | 'localhost'>('127.0.0.1'),
    params: signal<Array<{ id: number; key: string; value: string }>>([]),
    advanced: signal<CustomAdvanced>(NO_ADVANCED),
    showAdvanced: signal(false),
};
const setAdvanced = (change: Partial<CustomAdvanced>) =>
    custom.advanced.set({ ...custom.advanced(), ...change });
let attempt = 0;
let rowId = 0;

/** Opens the sheet: at the provider list, or straight at a provider (Sign in again). */
export function addAccount(again?: { name: string; provider: string }) {
    name.set(again?.name ?? '');
    clientId.set('');
    clientSecret.set('');
    advanced.set(false);
    const found = again && providers().find((f) => f.provider.name === again.provider);
    accountSheet.set(found ? { at: 'details', found, again: true } : { at: 'choose' });
}

function openCustom() {
    for (const s of [custom.name, custom.title, custom.authorize, custom.token, custom.scopes])
        s.set('');
    custom.pkce.set(true);
    custom.loopback.set('127.0.0.1');
    custom.params.set([]);
    custom.advanced.set(NO_ADVANCED);
    custom.showAdvanced.set(false);
    name.set('');
    clientId.set('');
    clientSecret.set('');
    accountSheet.set({ at: 'custom' });
}

async function start(found: Found, accountName: string, isCustom = false) {
    const mine = ++attempt;
    const client = clientId().trim()
        ? {
              clientId: clientId().trim(),
              ...(clientSecret().trim() ? { clientSecret: clientSecret().trim() } : {}),
          }
        : {};
    try {
        const { id, url } = await daemon.call<{ id: string; url: string }>('StartSignIn', {
            name: accountName,
            provider: found.provider,
            ...client,
        });
        clientSecret.set('');
        accountSheet.set({ at: 'waiting', found, url, name: accountName });
        if (openBrowser()) void openExternal(url);
        const account = await daemon.call<Account>('FinishSignIn', { id });
        if (mine !== attempt) return;
        accountSheet.set({ at: 'done', account });
        void refreshSettings();
    } catch (e) {
        if (mine !== attempt) return;
        const message = messageOf(e);
        accountSheet.set(
            isCustom ? { at: 'custom', message } : { at: 'details', found, again: false, message },
        );
    }
}

const field = () =>
    ({
        fontSize: T.ui,
        paddingHorizontal: S.sm + 2,
        height: z(32),
        borderWidth: 1,
        borderColor: C().border,
        borderRadius: R.sm,
        color: C().fg,
        backgroundColor: C().sunken,
        placeholderColor: C().fg3,
    }) as const;

function Label(props: { children: string }) {
    return (
        <Text style={{ fontSize: T.meta, fontWeight: '600', color: C().fg2, marginTop: S.xs }}>
            {props.children}
        </Text>
    );
}

function Problem(props: { message: string }) {
    return (
        <View
            style={{
                padding: S.sm + 2,
                borderRadius: R.sm,
                borderWidth: 1,
                borderColor: 'rgba(229,83,75,0.5)',
                backgroundColor: 'rgba(229,83,75,0.08)',
            }}
        >
            <Text style={{ fontSize: T.meta, color: '#e5534b', userSelect: 'text' }}>
                {props.message}
            </Text>
        </View>
    );
}

/** The redirect to register, with Copy. */
function Redirect(props: {
    host: () => '127.0.0.1' | 'localhost';
    port?: () => number | undefined;
}) {
    const uri = () => redirectFor(props.host(), props.port?.());
    const copied = signal(false);
    return (
        <View style={{ gap: z(4) }}>
            <Label>Redirect URI to register</Label>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S.sm }}>
                <View
                    style={{
                        flex: 1,
                        height: z(30),
                        justifyContent: 'center',
                        paddingHorizontal: S.sm + 2,
                        borderRadius: R.sm,
                        backgroundColor: C().sunken,
                    }}
                >
                    <Text
                        style={{
                            fontSize: z(12),
                            fontFamily: 'monospace',
                            color: C().fg,
                            userSelect: 'text',
                        }}
                    >
                        {uri()}
                    </Text>
                </View>
                <Button
                    label={copied() ? 'Copied' : 'Copy'}
                    icon="copy"
                    onPress={() => {
                        void Clipboard.writeText(uri());
                        copied.set(true);
                        setTimeout(() => copied.set(false), 1500);
                    }}
                />
            </View>
            <Muted>
                {props.port?.()
                    ? 'Exactly this address: sedge comes back on this port.'
                    : 'Any port: sedge picks a free one each time it signs in.'}
            </Muted>
        </View>
    );
}

/** A row of choices, one picked (the redirect host). */
function Pick<V extends string>(props: {
    options: Array<[V, string]>;
    value: () => V;
    onChange: (v: V) => void;
}) {
    return (
        <View style={{ flexDirection: 'row', gap: S.sm }}>
            {props.options.map(([v, label]) => (
                <Button
                    label={label}
                    tone={props.value() === v ? 'primary' : 'plain'}
                    onPress={() => props.onChange(v)}
                />
            ))}
        </View>
    );
}

/** "Use your own app": the client ID and secret of an app the user registered, and how. */
function OwnApp(props: { provider: () => Provider; intro: string }) {
    const p = props.provider;
    return (
        <View style={{ gap: S.sm }}>
            <Muted>{props.intro}</Muted>
            <If when={p().help}>
                <Muted>{p().help!}</Muted>
            </If>
            <If when={CONSOLE[p().name]}>
                <View style={{ alignSelf: 'flex-start' }}>
                    <Button
                        label={`Create it at ${new URL(CONSOLE[p().name]!).hostname}`}
                        onPress={() => void openExternal(CONSOLE[p().name]!)}
                    />
                </View>
            </If>
            <Redirect host={() => p().loopback ?? '127.0.0.1'} port={() => p().port} />
            <Label>Client ID</Label>
            <Input
                value={clientId()}
                onChange={({ value }) => clientId.set(value)}
                placeholder="Client ID"
                style={field()}
            />
            <Label>Client secret (optional)</Label>
            <Input
                masked
                value={clientSecret()}
                onChange={({ value }) => clientSecret.set(value)}
                placeholder="Only if the service gave you one"
                style={field()}
            />
        </View>
    );
}

function ProviderChoice(props: { f: () => Found }) {
    const f = props.f;
    const used = () => f().usedBy.length > 0;
    return (
        <View
            role="button"
            onPress={() => {
                clientId.set('');
                clientSecret.set('');
                advanced.set(false);
                accountSheet.set({ at: 'details', found: f(), again: false });
            }}
            style={{
                flexDirection: 'row',
                gap: S.md,
                alignItems: 'center',
                padding: S.md,
                borderRadius: R.md,
                borderWidth: 1,
                borderColor: C().border,
                backgroundColor: C().sunken,
                opacity: used() ? 1 : 0.8,
            }}
        >
            <View
                style={{
                    width: z(32),
                    height: z(32),
                    borderRadius: z(16),
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: C().raised,
                }}
            >
                <Text style={{ fontSize: T.ui, fontWeight: '700', color: C().fg2 }}>
                    {f().provider.title.slice(0, 1)}
                </Text>
            </View>
            <View style={{ flex: 1, gap: z(2) }}>
                <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                    {f().provider.title}
                </Text>
                <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                    {used() ? `Used by ${listWords(f().usedBy)}` : notUsedYet(f().provider.name)}
                </Text>
            </View>
            <Icon name="chevronRight" size={12} color={C().fg3} />
        </View>
    );
}

function Title(props: { children: string }) {
    return (
        <Text style={{ fontSize: T.title, fontWeight: '600', color: C().fg }}>
            {props.children}
        </Text>
    );
}

function Actions(props: { children: any }) {
    return (
        <View
            style={{ flexDirection: 'row', gap: S.sm, justifyContent: 'flex-end', marginTop: S.sm }}
        >
            {props.children}
        </View>
    );
}

const validName = () => /^[a-z0-9][a-z0-9-]*$/.test(name());

export function AccountSheet() {
    const close = () => (attempt++, accountSheet.set(null), clientSecret.set(''));
    const step = () => accountSheet()!;
    // A provider with no client ID of its own, and none an account already uses: the user's own app.
    const ownApp = (f: Found) =>
        !f.provider.clientId && !accounts().some((a) => a.provider === f.provider.name);
    const form = () =>
        customProvider({
            name: custom.name(),
            title: custom.title(),
            authorize: custom.authorize(),
            token: custom.token(),
            scopes: custom.scopes(),
            pkce: custom.pkce(),
            loopback: custom.loopback(),
            params: custom.params(),
            advanced: custom.advanced(),
        });
    return (
        <View
            style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                alignItems: 'center',
                paddingTop: z(50),
                paddingBottom: z(30),
                backgroundColor: 'rgba(0,0,0,0.3)',
            }}
        >
            <Keys bindings={{ escape: close }} />
            <View
                style={{
                    width: z(560),
                    maxHeight: '100%',
                    borderRadius: z(14),
                    borderWidth: 1,
                    borderColor: C().border,
                    backgroundColor: C().raised,
                    boxShadow: '0 24px 64px rgba(0,0,0,0.35)',
                    overflow: 'hidden',
                }}
            >
                <Scroll style={{ flexShrink: 1 }}>
                    <View style={{ padding: S.xl, gap: S.md }}>
                        {() => {
                            const s = step();
                            switch (s.at) {
                                case 'choose': {
                                    const list = providers();
                                    return (
                                        <>
                                            <Title>Add a service account</Title>
                                            <Muted>
                                                Sign in once; everything that uses the service
                                                shares the account. Your browser does the signing
                                                in, and sedge keeps it in your keychain.
                                            </Muted>
                                            {list.map((f) => (
                                                <ProviderChoice f={() => f} />
                                            ))}
                                            <If when={list.length === 0}>
                                                <View
                                                    style={{
                                                        gap: S.sm,
                                                        padding: S.md,
                                                        borderRadius: R.md,
                                                        backgroundColor: C().sunken,
                                                    }}
                                                >
                                                    <Muted>
                                                        Nothing installed signs in yet. Mail and
                                                        Calendar do (Google or Microsoft).
                                                    </Muted>
                                                    <View style={{ alignSelf: 'flex-start' }}>
                                                        <Button
                                                            label="Open Connectors"
                                                            onPress={() => (
                                                                close(),
                                                                connectorsTab.set('Signals'),
                                                                screen.set('connectors')
                                                            )}
                                                        />
                                                    </View>
                                                </View>
                                            </If>
                                            <View
                                                role="button"
                                                onPress={openCustom}
                                                style={{
                                                    flexDirection: 'row',
                                                    gap: S.md,
                                                    alignItems: 'center',
                                                    padding: S.md,
                                                    borderRadius: R.md,
                                                    borderWidth: 1,
                                                    borderColor: C().border,
                                                    borderStyle: 'dashed',
                                                }}
                                            >
                                                <View
                                                    style={{
                                                        width: z(32),
                                                        height: z(32),
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                    }}
                                                >
                                                    <Icon name="plus" size={14} color={C().fg2} />
                                                </View>
                                                <View style={{ flex: 1, gap: z(2) }}>
                                                    <Text
                                                        style={{
                                                            fontSize: T.ui,
                                                            fontWeight: '600',
                                                            color: C().fg,
                                                        }}
                                                    >
                                                        Custom…
                                                    </Text>
                                                    <Text
                                                        style={{ fontSize: T.meta, color: C().fg2 }}
                                                    >
                                                        Any OAuth 2.0 service, with your own app.
                                                    </Text>
                                                </View>
                                                <Icon
                                                    name="chevronRight"
                                                    size={12}
                                                    color={C().fg3}
                                                />
                                            </View>
                                            <Actions>
                                                <Button label="Cancel" onPress={close} />
                                            </Actions>
                                        </>
                                    );
                                }
                                case 'details': {
                                    const f = s.found;
                                    const own = ownApp(f);
                                    return (
                                        <>
                                            <Title>
                                                {s.again
                                                    ? `Sign in to ${f.provider.title} again`
                                                    : `Sign in to ${f.provider.title}`}
                                            </Title>
                                            <Muted>
                                                {f.usedBy.length
                                                    ? `Used by ${listWords(f.usedBy)}.`
                                                    : notUsedYet(f.provider.name)}
                                            </Muted>
                                            <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                                                {permissionPoints(f.provider.scopes)}
                                            </Text>
                                            <If when={f.provider.name === 'slack'}>
                                                <Muted>
                                                    It signs in as you: sedge reads and posts in
                                                    Slack under your name, not as a bot. The Slack
                                                    channel still needs its xapp- token (for Socket
                                                    Mode), pasted in Connectors.
                                                </Muted>
                                            </If>
                                            <If when={s.message}>
                                                <Problem message={s.message ?? ''} />
                                            </If>
                                            <Label>Account name</Label>
                                            <Input
                                                value={name()}
                                                onChange={({ value }) =>
                                                    name.set(
                                                        value.toLowerCase().replace(/\s+/g, '-'),
                                                    )
                                                }
                                                placeholder={`work, personal, ${f.provider.name}`}
                                                style={field()}
                                            />
                                            <If
                                                when={own}
                                                else={
                                                    <View style={{ gap: S.sm }}>
                                                        <View
                                                            role="button"
                                                            onPress={() =>
                                                                advanced.set(!advanced())
                                                            }
                                                            style={{
                                                                flexDirection: 'row',
                                                                alignItems: 'center',
                                                                gap: z(6),
                                                                marginTop: S.xs,
                                                            }}
                                                        >
                                                            <Icon
                                                                name={
                                                                    advanced()
                                                                        ? 'chevronDown'
                                                                        : 'chevronRight'
                                                                }
                                                                size={11}
                                                                color={C().fg2}
                                                            />
                                                            <Text
                                                                style={{
                                                                    fontSize: T.meta,
                                                                    fontWeight: '600',
                                                                    color: C().fg2,
                                                                }}
                                                            >
                                                                Advanced
                                                            </Text>
                                                        </View>
                                                        <If when={advanced()}>
                                                            <OwnApp
                                                                provider={() => f.provider}
                                                                intro={`sedge signs in to ${f.provider.title} with its own app. To use yours instead, give its client ID.`}
                                                            />
                                                        </If>
                                                    </View>
                                                }
                                            >
                                                <Label>Use your own app</Label>
                                                <OwnApp
                                                    provider={() => f.provider}
                                                    intro={`sedge has no ${f.provider.title} app of its own yet: make one (it's free) and give sedge its client ID.`}
                                                />
                                            </If>
                                            <Actions>
                                                <Button label="Cancel" onPress={close} />
                                                <Button
                                                    label="Back"
                                                    onPress={() =>
                                                        accountSheet.set({ at: 'choose' })
                                                    }
                                                />
                                                <Button
                                                    label="Sign in…"
                                                    tone="primary"
                                                    disabled={
                                                        !validName() || (own && !clientId().trim())
                                                    }
                                                    onPress={() => void start(f, name())}
                                                />
                                            </Actions>
                                        </>
                                    );
                                }
                                case 'custom': {
                                    const result = form();
                                    const problem = 'problem' in result ? result.problem : null;
                                    return (
                                        <>
                                            <Title>A custom service</Title>
                                            <Muted>
                                                Any service that signs in with OAuth 2.0
                                                (authorization code). Register an app with it, then
                                                fill in what it gives you.
                                            </Muted>
                                            <If when={s.message}>
                                                <Problem message={s.message ?? ''} />
                                            </If>
                                            <View style={{ flexDirection: 'row', gap: S.sm }}>
                                                <View style={{ flex: 1, gap: z(4) }}>
                                                    <Label>Name</Label>
                                                    <Input
                                                        value={custom.name()}
                                                        onChange={({ value }) =>
                                                            custom.name.set(
                                                                value
                                                                    .toLowerCase()
                                                                    .replace(/\s+/g, '-'),
                                                            )
                                                        }
                                                        placeholder="dropbox"
                                                        style={field()}
                                                    />
                                                </View>
                                                <View style={{ flex: 1, gap: z(4) }}>
                                                    <Label>Title</Label>
                                                    <Input
                                                        value={custom.title()}
                                                        onChange={({ value }) =>
                                                            custom.title.set(value)
                                                        }
                                                        placeholder="Dropbox"
                                                        style={field()}
                                                    />
                                                </View>
                                            </View>
                                            <Label>Authorize URL</Label>
                                            <Input
                                                value={custom.authorize()}
                                                onChange={({ value }) =>
                                                    custom.authorize.set(value)
                                                }
                                                placeholder="https://example.com/oauth2/authorize"
                                                style={field()}
                                            />
                                            <Label>Token URL</Label>
                                            <Input
                                                value={custom.token()}
                                                onChange={({ value }) => custom.token.set(value)}
                                                placeholder="https://example.com/oauth2/token"
                                                style={field()}
                                            />
                                            <Label>Scopes</Label>
                                            <Input
                                                value={custom.scopes()}
                                                onChange={({ value }) => custom.scopes.set(value)}
                                                placeholder="Space- or comma-separated: files.read, account_info.read"
                                                style={field()}
                                            />
                                            <Label>Client ID</Label>
                                            <Input
                                                value={clientId()}
                                                onChange={({ value }) => clientId.set(value)}
                                                placeholder="Client ID"
                                                style={field()}
                                            />
                                            <Label>Client secret (optional)</Label>
                                            <Input
                                                masked
                                                value={clientSecret()}
                                                onChange={({ value }) => clientSecret.set(value)}
                                                placeholder="Only if the service gave you one"
                                                style={field()}
                                            />
                                            <Label>PKCE</Label>
                                            <Pick
                                                options={[
                                                    ['on', 'On (recommended)'],
                                                    ['off', 'Off'],
                                                ]}
                                                value={() => (custom.pkce() ? 'on' : 'off')}
                                                onChange={(v) => custom.pkce.set(v === 'on')}
                                            />
                                            <Label>Redirect host</Label>
                                            <Pick
                                                options={[
                                                    ['127.0.0.1', '127.0.0.1'],
                                                    ['localhost', 'localhost'],
                                                ]}
                                                value={custom.loopback}
                                                onChange={(v) => custom.loopback.set(v)}
                                            />
                                            <Redirect
                                                host={custom.loopback}
                                                port={() => {
                                                    const n = Number(custom.advanced().port);
                                                    return Number.isInteger(n) && n > 0
                                                        ? n
                                                        : undefined;
                                                }}
                                            />
                                            <Label>Extra authorize parameters</Label>
                                            <Each
                                                of={custom.params()}
                                                key={(r: {
                                                    id: number;
                                                    key: string;
                                                    value: string;
                                                }) => r.id}
                                            >
                                                {(row, i) => (
                                                    <View
                                                        style={{ flexDirection: 'row', gap: S.sm }}
                                                    >
                                                        <Input
                                                            value={row().key}
                                                            onChange={({ value }) =>
                                                                custom.params.set(
                                                                    custom.params().map((r, j) =>
                                                                        j === i()
                                                                            ? {
                                                                                  ...r,
                                                                                  key: value,
                                                                              }
                                                                            : r,
                                                                    ),
                                                                )
                                                            }
                                                            placeholder="key"
                                                            style={{ ...field(), flex: 1 }}
                                                        />
                                                        <Input
                                                            value={row().value}
                                                            onChange={({ value }) =>
                                                                custom.params.set(
                                                                    custom
                                                                        .params()
                                                                        .map((r, j) =>
                                                                            j === i()
                                                                                ? { ...r, value }
                                                                                : r,
                                                                        ),
                                                                )
                                                            }
                                                            placeholder="value"
                                                            style={{ ...field(), flex: 2 }}
                                                        />
                                                        <Button
                                                            label="Remove"
                                                            onPress={() =>
                                                                custom.params.set(
                                                                    custom
                                                                        .params()
                                                                        .filter(
                                                                            (_, j) => j !== i(),
                                                                        ),
                                                                )
                                                            }
                                                        />
                                                    </View>
                                                )}
                                            </Each>
                                            <View style={{ alignSelf: 'flex-start' }}>
                                                <Button
                                                    label="Add a parameter"
                                                    icon="plus"
                                                    onPress={() =>
                                                        custom.params.set([
                                                            ...custom.params(),
                                                            { id: ++rowId, key: '', value: '' },
                                                        ])
                                                    }
                                                />
                                            </View>
                                            <View
                                                role="button"
                                                onPress={() =>
                                                    custom.showAdvanced.set(!custom.showAdvanced())
                                                }
                                                style={{
                                                    flexDirection: 'row',
                                                    alignItems: 'center',
                                                    gap: z(6),
                                                    marginTop: S.xs,
                                                }}
                                            >
                                                <Icon
                                                    name={
                                                        custom.showAdvanced()
                                                            ? 'chevronDown'
                                                            : 'chevronRight'
                                                    }
                                                    size={11}
                                                    color={C().fg2}
                                                />
                                                <Text
                                                    style={{
                                                        fontSize: T.meta,
                                                        fontWeight: '600',
                                                        color: C().fg2,
                                                    }}
                                                >
                                                    Advanced
                                                </Text>
                                            </View>
                                            <If when={custom.showAdvanced()}>
                                                <Muted>
                                                    For services that differ from plain OAuth 2.0.
                                                    Leave them empty for the usual.
                                                </Muted>
                                                <View style={{ flexDirection: 'row', gap: S.sm }}>
                                                    <View style={{ flex: 1, gap: z(4) }}>
                                                        <Label>Scope parameter</Label>
                                                        <Input
                                                            value={custom.advanced().scopeParam}
                                                            onChange={({ value }) =>
                                                                setAdvanced({ scopeParam: value })
                                                            }
                                                            placeholder="scope"
                                                            style={field()}
                                                        />
                                                    </View>
                                                    <View style={{ flex: 1, gap: z(4) }}>
                                                        <Label>Scope separator</Label>
                                                        <Input
                                                            value={custom.advanced().scopeSeparator}
                                                            onChange={({ value }) =>
                                                                setAdvanced({
                                                                    scopeSeparator: value,
                                                                })
                                                            }
                                                            placeholder="a space"
                                                            style={field()}
                                                        />
                                                    </View>
                                                </View>
                                                <View style={{ flexDirection: 'row', gap: S.sm }}>
                                                    <View style={{ flex: 1, gap: z(4) }}>
                                                        <Label>Token path</Label>
                                                        <Input
                                                            value={custom.advanced().tokenPath}
                                                            onChange={({ value }) =>
                                                                setAdvanced({ tokenPath: value })
                                                            }
                                                            placeholder="authed_user"
                                                            style={field()}
                                                        />
                                                    </View>
                                                    <View style={{ flex: 1, gap: z(4) }}>
                                                        <Label>Fixed port</Label>
                                                        <Input
                                                            value={custom.advanced().port}
                                                            onChange={({ value }) =>
                                                                setAdvanced({
                                                                    port: value.replace(/\D/g, ''),
                                                                })
                                                            }
                                                            placeholder="any"
                                                            style={field()}
                                                        />
                                                    </View>
                                                </View>
                                                <Label>Identity URL (who signed in)</Label>
                                                <Input
                                                    value={custom.advanced().identityUrl}
                                                    onChange={({ value }) =>
                                                        setAdvanced({ identityUrl: value })
                                                    }
                                                    placeholder="https://api.example.com/me"
                                                    style={field()}
                                                />
                                                <If when={custom.advanced().identityUrl.trim()}>
                                                    <Pick
                                                        options={[
                                                            ['GET', 'GET'],
                                                            ['POST', 'POST'],
                                                        ]}
                                                        value={() =>
                                                            custom.advanced().identityMethod
                                                        }
                                                        onChange={(v) =>
                                                            setAdvanced({ identityMethod: v })
                                                        }
                                                    />
                                                    <Label>Address fields</Label>
                                                    <Input
                                                        value={custom.advanced().identityAddress}
                                                        onChange={({ value }) =>
                                                            setAdvanced({ identityAddress: value })
                                                        }
                                                        placeholder="{email}, {login}: the first whose fields are there"
                                                        style={field()}
                                                    />
                                                </If>
                                            </If>
                                            <Label>Account name</Label>
                                            <Input
                                                value={name()}
                                                onChange={({ value }) =>
                                                    name.set(
                                                        value.toLowerCase().replace(/\s+/g, '-'),
                                                    )
                                                }
                                                placeholder={custom.name() || 'work, personal'}
                                                style={field()}
                                            />
                                            <If
                                                when={
                                                    problem && custom.authorize() && custom.token()
                                                }
                                            >
                                                <Text
                                                    style={{ fontSize: T.meta, color: '#e5534b' }}
                                                >
                                                    {problem ?? ''}
                                                </Text>
                                            </If>
                                            <Actions>
                                                <Button label="Cancel" onPress={close} />
                                                <Button
                                                    label="Back"
                                                    onPress={() =>
                                                        accountSheet.set({ at: 'choose' })
                                                    }
                                                />
                                                <Button
                                                    label="Sign in…"
                                                    tone="primary"
                                                    disabled={
                                                        !!problem ||
                                                        !clientId().trim() ||
                                                        !validName()
                                                    }
                                                    onPress={() => {
                                                        const r = form();
                                                        if ('provider' in r)
                                                            void start(
                                                                {
                                                                    provider: r.provider,
                                                                    usedBy: [],
                                                                },
                                                                name(),
                                                                true,
                                                            );
                                                    }}
                                                />
                                            </Actions>
                                        </>
                                    );
                                }
                                case 'waiting':
                                    return (
                                        <>
                                            <Title>Waiting for the browser…</Title>
                                            <Muted>{`Sign in to ${s.found.provider.title} there and allow sedge. This carries on by itself when you're done.`}</Muted>
                                            <Text style={{ fontSize: T.meta, color: C().fg3 }}>
                                                If the browser didn't open:
                                            </Text>
                                            <Text
                                                style={{
                                                    fontSize: z(11),
                                                    fontFamily: 'monospace',
                                                    color: C().fg2,
                                                    userSelect: 'text',
                                                    numberOfLines: 4,
                                                    textOverflow: 'ellipsis',
                                                }}
                                            >
                                                {s.url}
                                            </Text>
                                            <Actions>
                                                <Button
                                                    label="Open again"
                                                    onPress={() => void openExternal(s.url)}
                                                />
                                                <Button label="Cancel" onPress={close} />
                                            </Actions>
                                        </>
                                    );
                                case 'done':
                                    return (
                                        <>
                                            <View
                                                style={{
                                                    flexDirection: 'row',
                                                    alignItems: 'center',
                                                    gap: S.sm,
                                                }}
                                            >
                                                <Icon name="check" size={18} color={SEDGE} />
                                                <Title>{`Signed in as ${s.account.address ?? s.account.name}`}</Title>
                                            </View>
                                            <Text style={{ fontSize: T.meta, color: C().fg2 }}>
                                                {permissionPoints(s.account.scopes)}
                                            </Text>
                                            <Muted>{`Name "${s.account.name}" in a channel or signal's sign-in setting to use it.`}</Muted>
                                            <Actions>
                                                <Button
                                                    label="Done"
                                                    tone="primary"
                                                    onPress={close}
                                                />
                                            </Actions>
                                        </>
                                    );
                            }
                        }}
                    </View>
                </Scroll>
            </View>
        </View>
    );
}

/** DEV: drives the sheet for screenshots (the dev command file). */
export function devAccount(cmd: {
    open?: boolean;
    provider?: string;
    name?: string;
    clientId?: string;
    start?: boolean;
    advanced?: boolean;
    custom?: {
        name?: string;
        title?: string;
        authorize?: string;
        token?: string;
        scopes?: string;
        loopback?: '127.0.0.1' | 'localhost';
        params?: Array<{ key: string; value: string }>;
    };
}) {
    if (cmd.open) addAccount();
    if (cmd.provider) {
        const found = providers().find((f) => f.provider.name === cmd.provider);
        if (found) accountSheet.set({ at: 'details', found, again: false });
    }
    if (cmd.custom) {
        openCustom();
        const c = cmd.custom;
        if (c.name !== undefined) custom.name.set(c.name);
        if (c.title !== undefined) custom.title.set(c.title);
        if (c.authorize !== undefined) custom.authorize.set(c.authorize);
        if (c.token !== undefined) custom.token.set(c.token);
        if (c.scopes !== undefined) custom.scopes.set(c.scopes);
        if (c.loopback) custom.loopback.set(c.loopback);
        if (c.params) custom.params.set(c.params.map((p) => ({ id: ++rowId, ...p })));
    }
    if (cmd.advanced !== undefined) {
        advanced.set(cmd.advanced);
        custom.showAdvanced.set(cmd.advanced);
    }
    if (cmd.name !== undefined) name.set(cmd.name);
    if (cmd.clientId !== undefined) clientId.set(cmd.clientId);
    const s = accountSheet();
    if (cmd.start && s?.at === 'details') void start(s.found, name());
    if (cmd.start && s?.at === 'custom') {
        const r = customProvider({
            name: custom.name(),
            title: custom.title(),
            authorize: custom.authorize(),
            token: custom.token(),
            scopes: custom.scopes(),
            pkce: custom.pkce(),
            loopback: custom.loopback(),
            params: custom.params(),
            advanced: custom.advanced(),
        });
        if ('provider' in r) void start({ provider: r.provider, usedBy: [] }, name(), true);
    }
}

/** Signs out, or says why not (a connection still uses it). */
export const signOutMessage = signal<Record<string, string>>({});
export async function signOut(a: Account) {
    try {
        await daemon.call('SignOut', { name: a.name });
        void refreshSettings();
    } catch (e) {
        signOutMessage.set({ ...signOutMessage(), [a.name]: messageOf(e) });
    }
}
