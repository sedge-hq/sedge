// Services sedge signs in to with OAuth (Google, Microsoft, any OAuth 2.0 service), as the TUI's
// sign_in tool does (apps/cli/src/account-tools.ts): the browser does the signing in (StartSignIn
// gives the page, FinishSignIn waits for it) and the daemon keeps the tokens in the keychain. The
// providers come from the daemon: the ones installed kinds sign in with (Kinds: every setting with
// `account`), each with what uses it. A client ID and secret the user types go only into the RPC.
import {
    GOOGLE_EXCHANGE_TITLE,
    GOOGLE_EXCHANGE_NOTICE,
    GOOGLE_EXCHANGE_ACCESS,
    GMAIL_NOTICE,
    GOOGLE_REVIEW_ACCESS,
    GOOGLE_REVIEW_NOTICE,
} from '../../../packages/core/src/account-words';
import { Clipboard, Image, Scroll, signal, Text, View } from 'nsh';
import { kindMark, markSource } from './brand';
import { Working } from './sprout';
import { Button as Press, Input } from 'nsh/base';
import { Icon } from './glyphs';
import { openExternal } from './run';
import {
    accounts,
    accountProviders,
    connections,
    daemon,
    kinds,
    refreshSettings,
    type Account,
    type FieldInfo,
} from './store';
import { connectorsTab } from './screens/connectors';
import { screen } from './shell';
import { Popup } from './popup';
import {
    C,
    R,
    S,
    SEDGE,
    SEDGE_DIM,
    SEDGE_EDGE,
    T,
    z,
    DANGER,
    DANGER_DIM,
    DANGER_EDGE,
} from './theme';
import { Button, focusRing, Muted } from './ui';
import {
    accountAccess,
    accountRequest,
    mergeProviders,
    newAccountName,
    type Feature,
    type Found,
} from './builtin-providers';
import {
    customProvider,
    NO_ADVANCED,
    notUsedYet,
    type CustomAdvanced,
    featureOf,
    listWords,
    permissionPoints,
    scopePoint,
    redirectFor,
    type Provider,
} from './oauth-words';

export { featureOf, permissionPoints } from './oauth-words';

/** A service may be available before its first connector is installed. */
export function providers(): Found[] {
    return mergeProviders(accountProviders(), kinds());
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
    | { at: 'starting'; found: Found }
    | { at: 'waiting'; found: Found; id: string; url: string; name: string; userCode?: string }
    | { at: 'done'; account: Account };

export const accountSheet = signal<Step | null>(null);
const name = signal('');
const clientId = signal('');
const clientSecret = signal('');
const advanced = signal(false);
const selected = signal<string[]>([]);
type Target = { kind: string; field: FieldInfo; use: (name: string) => void };
let target: Target | undefined;
const relevant = (found: Found) =>
    !target ||
    target.field.anyProvider ||
    target.field.account?.some((p) => p.name === found.provider.name);
const needed = (found: Found) =>
    target
        ? (found.features ?? []).filter((f) => f.kinds.includes(target!.kind)).map((f) => f.key)
        : [];

function resetRegistration() {
    advanced.set(false);
    clientId.set('');
    clientSecret.set('');
}

function requestFor(found: Found, again: boolean) {
    const existing = again ? accounts().find((a) => a.name === name()) : undefined;
    const request = accountRequest(found, selected(), existing);
    const canReuse =
        !existing?.googleExchange &&
        accounts().some((a) => a.provider === found.provider.name && !a.googleExchange);
    const direct = !!request.provider.clientId || canReuse;
    const hosted = !!request.useGoogleExchange && !advanced();
    const own = !direct && !hosted;
    return { existing, request, hosted, own };
}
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

const cancelSignIn = (id: string) => daemon.call('CancelSignIn', { id }).catch(() => undefined);
export function closeAccountSheet() {
    attempt++;
    const current = accountSheet();
    if (current?.at === 'waiting') void cancelSignIn(current.id);
    if (
        current?.at === 'done' &&
        target &&
        accountAccess(current.account, target.field) === 'ready'
    )
        target.use(current.account.name);
    target = undefined;
    accountSheet.set(null);
    resetRegistration();
    selected.set([]);
}

function chooseProvider(found: Found) {
    resetRegistration();
    selected.set(needed(found));
    name.set(newAccountName(found.provider.name, accounts()));
    accountSheet.set({ at: 'details', found, again: false });
}
export function addServiceAccount(provider: string) {
    const found = providers().find((f) => f.provider.name === provider);
    if (found) chooseProvider(found);
    else addAccount();
}

/** Opens the sheet: at the provider list, or straight at a provider (Sign in again). */
export function addAccount(again?: { name: string; provider: string }, forConnection?: Target) {
    if (accountSheet()) closeAccountSheet();
    target = forConnection;
    name.set(again?.name ?? '');
    resetRegistration();
    selected.set([]);
    const available = providers().filter(relevant);
    const found = again && available.find((f) => f.provider.name === again.provider);
    if (found) {
        selected.set(needed(found));
        accountSheet.set({ at: 'details', found, again: true });
    } else if (target && !target.field.anyProvider && available.length === 1)
        chooseProvider(available[0]);
    else accountSheet.set({ at: 'choose' });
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
    const previous = accountSheet();
    const again = previous?.at === 'details' && previous.again;
    const { request, hosted } = requestFor(found, again);
    const client =
        clientId().trim() && !hosted
            ? {
                  clientId: clientId().trim(),
                  ...(clientSecret().trim() ? { clientSecret: clientSecret().trim() } : {}),
              }
            : {};
    accountSheet.set({ at: 'starting', found });
    clientSecret.set('');
    try {
        const { id, url, userCode } = await daemon.call<{
            id: string;
            url: string;
            userCode?: string;
        }>('StartSignIn', {
            name: accountName,
            provider: request.provider,
            ...(request.for ? { for: request.for } : {}),
            ...(hosted ? { useGoogleExchange: request.useGoogleExchange } : {}),
            ...client,
        });
        if (mine !== attempt) {
            void cancelSignIn(id);
            return;
        }
        accountSheet.set({ at: 'waiting', found, id, url, name: accountName, userCode });
        if (openBrowser()) void openExternal(url);
        const account = await daemon.call<Account>('FinishSignIn', { id });
        if (mine !== attempt) return;
        accountSheet.set({ at: 'done', account });
        void refreshSettings();
    } catch (e) {
        if (mine !== attempt) return;
        const message = messageOf(e);
        accountSheet.set(
            isCustom ? { at: 'custom', message } : { at: 'details', found, again, message },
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
                borderColor: DANGER_EDGE,
                backgroundColor: DANGER_DIM,
            }}
        >
            <Text style={{ fontSize: T.meta, color: DANGER, userSelect: 'text' }}>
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
            <If when={p().name !== 'github' || !!clientSecret()}>
                <Redirect host={() => p().loopback ?? '127.0.0.1'} port={() => p().port} />
            </If>
            <Label>Client ID</Label>
            <Input
                value={clientId()}
                onChange={({ value }) => clientId.set(value)}
                placeholder="Client ID"
                style={field()}
            />
            <Label>
                {p().name === 'github'
                    ? 'Client secret (only if Device Flow is off)'
                    : p().name === 'google'
                      ? 'Desktop client secret'
                      : 'Client secret (optional)'}
            </Label>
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

function AccessChoice(props: { feature: Feature }) {
    const feature = props.feature;
    const on = () => selected().includes(feature.key);
    const detail = [...new Set(feature.scopes.map(scopePoint))].join(' · ');
    return (
        <Press
            role="checkbox"
            accessibilityLabel={feature.title}
            accessibilityHint={detail}
            accessibilityState={{ checked: on() }}
            focusVisibleStyle={focusRing()}
            hoverStyle={{ backgroundColor: C().hover }}
            onPress={() => {
                selected.set(
                    on()
                        ? selected().filter((key) => key !== feature.key)
                        : [...selected(), feature.key],
                );
                if (!clientId() && !clientSecret()) resetRegistration();
                else advanced.set(true);
            }}
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: S.md,
                padding: S.md,
                borderWidth: 1,
                borderRadius: R.md,
                borderColor: on() ? SEDGE_EDGE : C().border,
                backgroundColor: on() ? SEDGE_DIM : C().sunken,
            }}
        >
            <View
                style={{
                    width: z(16),
                    height: z(16),
                    borderRadius: R.xs,
                    borderWidth: 1,
                    borderColor: on() ? SEDGE : C().fg3,
                    alignItems: 'center',
                    justifyContent: 'center',
                }}
            >
                <If when={on()}>
                    <Icon name="check" size={13} color={C().fg} />
                </If>
            </View>
            <View style={{ flex: 1, gap: z(3) }}>
                <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                    {feature.title}
                </Text>
                <Muted>{detail}</Muted>
            </View>
        </Press>
    );
}

function GoogleNotice(props: { mail: boolean }) {
    return (
        <View
            style={{
                gap: S.xs,
                padding: S.md,
                backgroundColor: C().sunken,
                borderWidth: 1,
                borderColor: C().border,
                borderRadius: R.md,
            }}
        >
            <Text style={{ fontSize: T.ui, fontWeight: '600', color: C().fg }}>
                {GOOGLE_EXCHANGE_TITLE}
            </Text>
            <Muted>{props.mail ? GOOGLE_REVIEW_NOTICE : GOOGLE_EXCHANGE_NOTICE}</Muted>
            <Muted>
                {props.mail ? GOOGLE_REVIEW_ACCESS : GOOGLE_EXCHANGE_ACCESS} Use your own
                registration below to connect directly to Google.
            </Muted>
            <View style={{ alignSelf: 'flex-start' }}>
                <Button
                    label="How Google sign-in works"
                    icon="globe"
                    onPress={() => void openExternal('https://auth.sedge.sh/google')}
                />
            </View>
        </View>
    );
}

function ProviderChoice(props: { f: () => Found }) {
    const f = props.f;
    const used = () => f().usedBy.length > 0;
    return (
        <View
            role="button"
            onPress={() => chooseProvider(f())}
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
                    borderRadius: R.round(z(32)),
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: C().raised,
                }}
            >
                <Image
                    src={markSource(
                        f().provider.name in CONSOLE ? kindMark(f().provider.name) : 'key',
                        C().fg,
                    )}
                    style={{ width: z(18), height: z(18) }}
                />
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

const validName = () => /^[a-z0-9][a-z0-9-]{0,39}$/.test(name());

function DeviceCode(props: { code: string }) {
    const copied = signal(false);
    return (
        <>
            <Title>Enter this code on GitHub</Title>
            <Muted>
                Use it only at github.com/login/device. Check the app and permissions before you
                approve.
            </Muted>
            <View
                style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: S.md,
                    borderWidth: 1,
                    borderColor: C().border,
                    borderRadius: R.md,
                    padding: S.md,
                    backgroundColor: C().sunken,
                }}
            >
                <Text
                    style={{
                        fontSize: z(22),
                        fontFamily: 'monospace',
                        fontWeight: '600',
                        color: C().fg,
                        flex: 1,
                        userSelect: 'text',
                    }}
                >
                    {props.code}
                </Text>
                <Button
                    label={copied() ? 'Copied' : 'Copy code'}
                    icon="copy"
                    onPress={() => {
                        void Clipboard.writeText(props.code);
                        copied.set(true);
                        setTimeout(() => copied.set(false), 1500);
                    }}
                />
            </View>
            <Working label="Waiting for GitHub…" />
        </>
    );
}

export function AccountSheet() {
    const close = closeAccountSheet;
    const step = () => accountSheet()!;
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
        <Popup
            label="Add a service account"
            onClose={close}
            width={560}
            top={50}
            bottom={30}
            backdropCloses={false}
            style={{ overflow: 'hidden' }}
        >
            <Scroll style={{ flexShrink: 1 }}>
                <View style={{ padding: S.xl, gap: S.md }}>
                    {() => {
                        const s = step();
                        switch (s.at) {
                            case 'choose': {
                                const list = providers().filter(relevant);
                                return (
                                    <>
                                        <Title>Add a service account</Title>
                                        <Muted>
                                            Choose a service to sign in through your browser. You
                                            can use one account for several connections. Sedge keeps
                                            the sign-in in your keychain.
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
                                                    Add Mail for Google or Microsoft, or add GitHub
                                                    to follow repository updates.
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
                                        <If when={!target || !!target.field.anyProvider}>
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
                                        </If>
                                        <Actions>
                                            <Button label="Cancel" onPress={close} />
                                        </Actions>
                                    </>
                                );
                            }
                            case 'details': {
                                const f = s.found;
                                const { existing, request, hosted, own } = requestFor(f, s.again);
                                const base = f.basic ?? f.provider;
                                const adding =
                                    f.features?.filter(
                                        (item) =>
                                            !item.scopes.every((scope) =>
                                                existing?.scopes.includes(scope),
                                            ),
                                    ) ?? [];
                                const canChoose = !!request.useGoogleExchange;
                                const personal = own || (canChoose && advanced());
                                return (
                                    <>
                                        <Title>
                                            {s.again
                                                ? `Sign in to ${f.provider.title} again`
                                                : `Sign in to ${f.provider.title}`}
                                        </Title>
                                        <View style={{ gap: S.xs }}>
                                            <Label>
                                                {s.again
                                                    ? 'Current access'
                                                    : f.basic
                                                      ? 'Basic sign-in'
                                                      : 'Access'}
                                            </Label>
                                            <Muted>
                                                {permissionPoints(
                                                    existing?.scopes ?? base.scopes,
                                                    base.name,
                                                )}
                                            </Muted>
                                        </View>
                                        <If when={adding.length > 0}>
                                            <View style={{ gap: S.sm }}>
                                                <Label>Optional access</Label>
                                                {adding.map((feature) => (
                                                    <AccessChoice feature={feature} />
                                                ))}
                                                <Muted>
                                                    You can add access later with Sign in again.
                                                </Muted>
                                            </View>
                                        </If>
                                        <If when={!s.again && !f.usedBy.length}>
                                            <Muted>{notUsedYet(f.provider.name)}</Muted>
                                        </If>
                                        <If
                                            when={
                                                !hosted &&
                                                request.provider.scopes.includes(
                                                    'https://mail.google.com/',
                                                )
                                            }
                                        >
                                            <Muted>{GMAIL_NOTICE}</Muted>
                                        </If>
                                        <If when={hosted}>
                                            <GoogleNotice
                                                mail={request.useGoogleExchange === 'review'}
                                            />
                                        </If>
                                        <If when={f.provider.name === 'slack'}>
                                            <Muted>
                                                sedge reads and posts in Slack under your name. The
                                                Slack channel also needs an app token starting with
                                                xapp- for Socket Mode.
                                            </Muted>
                                        </If>
                                        <If when={s.message}>
                                            <Problem message={s.message ?? ''} />
                                        </If>
                                        <Label>Account name</Label>
                                        <Input
                                            disabled={s.again}
                                            value={name()}
                                            onChange={({ value }) =>
                                                name.set(value.toLowerCase().replace(/\s+/g, '-'))
                                            }
                                            placeholder={`work, personal, ${f.provider.name}`}
                                            style={field()}
                                        />
                                        <If
                                            when={
                                                !s.again &&
                                                accounts().some((a) => a.name === name())
                                            }
                                        >
                                            <Problem message="This name belongs to a saved account. Pick a different name or sign in again from the saved account." />
                                        </If>
                                        <If
                                            when={own && !canChoose}
                                            else={
                                                <View style={{ gap: S.sm }}>
                                                    <View
                                                        role="button"
                                                        onPress={() =>
                                                            advanced()
                                                                ? resetRegistration()
                                                                : advanced.set(true)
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
                                                            {canChoose
                                                                ? 'Use my own Google registration'
                                                                : 'Advanced'}
                                                        </Text>
                                                    </View>
                                                    <If when={advanced()}>
                                                        <OwnApp
                                                            provider={() => f.provider}
                                                            intro={
                                                                canChoose
                                                                    ? 'This option connects directly to Google for sign-in and renewal.'
                                                                    : `To use a different ${f.provider.title} registration, enter its client ID.`
                                                            }
                                                        />
                                                    </If>
                                                </View>
                                            }
                                        >
                                            <Label>Use your own app</Label>
                                            <OwnApp
                                                provider={() => f.provider}
                                                intro={`For this access, connect directly to ${f.provider.title} with a registration of your own.`}
                                            />
                                        </If>
                                        <Actions>
                                            <Button label="Cancel" onPress={close} />
                                            <Button
                                                label="Back"
                                                onPress={() => accountSheet.set({ at: 'choose' })}
                                            />
                                            <Button
                                                label={hosted ? 'Continue with Google' : 'Sign in'}
                                                tone="primary"
                                                disabled={
                                                    !validName() ||
                                                    (!s.again &&
                                                        accounts().some(
                                                            (a) => a.name === name(),
                                                        )) ||
                                                    (personal && !clientId().trim()) ||
                                                    (f.provider.name === 'google' &&
                                                        !!clientId().trim() &&
                                                        !clientSecret().trim())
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
                                            Any service that signs in with OAuth 2.0 (authorization
                                            code). Register an app with it, then fill in what it
                                            gives you.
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
                                            onChange={({ value }) => custom.authorize.set(value)}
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
                                                return Number.isInteger(n) && n > 0 ? n : undefined;
                                            }}
                                        />
                                        <Label>Extra authorize parameters</Label>
                                        <Each
                                            of={custom.params()}
                                            key={(r: { id: number; key: string; value: string }) =>
                                                r.id
                                            }
                                        >
                                            {(row, i) => (
                                                <View style={{ flexDirection: 'row', gap: S.sm }}>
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
                                                                    .filter((_, j) => j !== i()),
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
                                                For services that differ from plain OAuth 2.0. Leave
                                                them empty for the usual.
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
                                                    value={() => custom.advanced().identityMethod}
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
                                                name.set(value.toLowerCase().replace(/\s+/g, '-'))
                                            }
                                            placeholder={custom.name() || 'work, personal'}
                                            style={field()}
                                        />
                                        <If when={problem && custom.authorize() && custom.token()}>
                                            <Text style={{ fontSize: T.meta, color: DANGER }}>
                                                {problem ?? ''}
                                            </Text>
                                        </If>
                                        <Actions>
                                            <Button label="Cancel" onPress={close} />
                                            <Button
                                                label="Back"
                                                onPress={() => accountSheet.set({ at: 'choose' })}
                                            />
                                            <Button
                                                label="Sign in"
                                                tone="primary"
                                                disabled={
                                                    !!problem || !clientId().trim() || !validName()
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
                            case 'starting':
                                return (
                                    <>
                                        <Working
                                            label={`Connecting to ${s.found.provider.title}…`}
                                        />
                                        <Actions>
                                            <Button label="Cancel" onPress={close} />
                                        </Actions>
                                    </>
                                );
                            case 'waiting':
                                return (
                                    <>
                                        {s.userCode ? (
                                            <DeviceCode code={s.userCode} />
                                        ) : (
                                            <>
                                                <Title>Waiting for the browser…</Title>
                                                <Muted>{`Sign in to ${s.found.provider.title} there. Come back here when you’re done.`}</Muted>
                                            </>
                                        )}
                                        <Text style={{ fontSize: T.meta, color: C().fg3 }}>
                                            If the browser didn’t open, use this address.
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
                                            {permissionPoints(s.account.scopes, s.account.provider)}
                                        </Text>
                                        <Muted>
                                            {target
                                                ? accountAccess(s.account, target.field) === 'ready'
                                                    ? 'Choose Done to use this account and finish connecting.'
                                                    : 'This account still needs additional access for this connection. You can add it when you return to setup.'
                                                : `Choose “${s.account.name}” when setting up a channel or signal.`}
                                        </Muted>
                                        <Actions>
                                            <Button label="Done" tone="primary" onPress={close} />
                                        </Actions>
                                    </>
                                );
                        }
                    }}
                </View>
            </Scroll>
        </Popup>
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
        if (found) chooseProvider(found);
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
