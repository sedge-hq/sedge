// Accounts: signing in to Google, Microsoft and the other OAuth providers the installed kinds sign
// in with, as the TUI's sign_in tool does (apps/cli/src/account-tools.ts). The providers come
// from the daemon (Kinds: every setting with `account`), grouped by name with their scopes merged;
// the browser does the signing in (StartSignIn gives the page, FinishSignIn waits for it), and
// the daemon keeps the tokens in the keychain. A client ID and secret, when the provider has none
// of its own, are typed by the user and go only into the RPC.
import { signal, Text, View } from 'nsh';
import { Input } from 'nsh/base';
import { Icon } from './glyphs';
import { openExternal } from './run';
import { Keys } from './rewind';
import { accounts, daemon, kinds, refreshSettings, type Account } from './store';
import { connectorsTab } from './screens/connectors';
import { screen } from './shell';
import { C, R, S, SEDGE, T, z } from './theme';
import { Button, Muted } from './ui';

type Provider = {
    name: string;
    title: string;
    scopes: string[];
    clientId?: string;
    help?: string;
    authorize: string;
    [k: string]: unknown;
};
type Found = { provider: Provider; kinds: string[] };

/** Every provider an installed kind signs in with: scopes merged, and which kinds want it. */
export function providers(): Found[] {
    const by = new Map<string, Found>();
    for (const kind of kinds())
        for (const field of kind.fields as Array<{ account?: Provider[] }>)
            for (const p of field.account ?? []) {
                const found = by.get(p.name) ?? { provider: { ...p, scopes: [] }, kinds: [] };
                found.provider.scopes = [...new Set([...found.provider.scopes, ...p.scopes])];
                if (!found.kinds.includes(kind.name)) found.kinds.push(kind.name);
                by.set(p.name, found);
            }
    return [...by.values()];
}

/** What a scope lets sedge do, in words. */
export function scopeWords(scope: string) {
    const known: Array<[RegExp, string]> = [
        [/^https:\/\/mail\.google\.com\/?$/, 'read, send and file your Gmail'],
        [/gmail\.readonly$/, 'read your Gmail'],
        [/gmail\.(modify|send)$/, 'read and send your Gmail'],
        [/calendar\.readonly$/, 'see your Google calendars'],
        [/calendar(\.events)?$/, 'see and change your Google calendars'],
        [/IMAP\.AccessAsUser\.All$/, 'read your Outlook mail'],
        [/SMTP\.Send$/, 'send mail as you'],
        [/Calendars\.Read/, 'see your Outlook calendars'],
        [
            /^(openid|email|profile|offline_access)$|userinfo/,
            'know your address and stay signed in',
        ],
    ];
    return known.find(([re]) => re.test(scope))?.[1] ?? scope.replace(/^https?:\/\/[^/]+\//, '');
}
export const mayDo = (scopes: readonly string[]) => [...new Set(scopes.map(scopeWords))].join(', ');

const CONSOLE: Record<string, string> = {
    google: 'https://console.cloud.google.com/apis/credentials',
    microsoft: 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps',
};
const needsSecret = (p: Provider) => /client secret/i.test(p.help ?? '');
const messageOf = (e: unknown) =>
    (
        /"message":"((?:[^"\\]|\\.)*)"/.exec(String(e))?.[1] ?? String(e).replace(/^Error: /, '')
    ).replace(/\\"/g, '"');

/** Dev builds' UI checks look at the URL instead of opening the browser. */
export const openBrowser = signal(true);

type Step =
    | { at: 'choose' }
    | { at: 'details'; found: Found; again: boolean }
    | { at: 'waiting'; found: Found; url: string; name: string }
    | { at: 'done'; account: Account }
    | { at: 'error'; found: Found; message: string; name: string };

export const accountSheet = signal<Step | null>(null);
const name = signal('');
const clientId = signal('');
const clientSecret = signal('');
let attempt = 0;

/** Opens the sheet: at the provider list, or straight at a provider (Sign in again). */
export function addAccount(again?: { name: string; provider: string }) {
    name.set(again?.name ?? '');
    clientId.set('');
    clientSecret.set('');
    const found = again && providers().find((f) => f.provider.name === again.provider);
    accountSheet.set(found ? { at: 'details', found, again: true } : { at: 'choose' });
}

async function start(found: Found, accountName: string) {
    const mine = ++attempt;
    const p = found.provider;
    const client = clientId().trim()
        ? {
              clientId: clientId().trim(),
              ...(clientSecret().trim() ? { clientSecret: clientSecret().trim() } : {}),
          }
        : {};
    try {
        const { id, url } = await daemon.call<{ id: string; url: string }>('StartSignIn', {
            name: accountName,
            provider: p,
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
        // No client ID of its own and none on file: the error step shows the client ID fields, as the TUI asks.
        accountSheet.set({ at: 'error', found, message, name: accountName });
    }
}

function ProviderChoice(props: { f: () => Found }) {
    const f = props.f;
    return (
        <View
            role="button"
            onPress={() => accountSheet.set({ at: 'details', found: f(), again: false })}
            style={{
                flexDirection: 'row',
                gap: S.md,
                alignItems: 'center',
                padding: S.md,
                borderRadius: R.md,
                borderWidth: 1,
                borderColor: C().border,
                backgroundColor: C().sunken,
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
                <Text
                    style={{ fontSize: T.meta, color: C().fg2 }}
                >{`It may ${mayDo(f().provider.scopes)}. For ${f().kinds.join(', ')}.`}</Text>
            </View>
            <Icon name="chevronRight" size={12} color={C().fg3} />
        </View>
    );
}

export function AccountSheet() {
    const field = {
        fontSize: T.ui,
        paddingHorizontal: S.sm + 2,
        height: z(32),
        borderWidth: 1,
        borderColor: C().border,
        borderRadius: R.sm,
        color: C().fg,
        backgroundColor: C().sunken,
        placeholderColor: C().fg3,
    } as const;
    const close = () => (attempt++, accountSheet.set(null), clientSecret.set(''));
    const step = () => accountSheet()!;
    const askClient = (f: Found) =>
        !f.provider.clientId && !accounts().some((a) => a.provider === f.provider.name);
    return (
        <View
            style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                alignItems: 'center',
                paddingTop: z(70),
                backgroundColor: 'rgba(0,0,0,0.3)',
            }}
        >
            <Keys bindings={{ escape: close }} />
            <View
                style={{
                    width: z(540),
                    borderRadius: z(14),
                    borderWidth: 1,
                    borderColor: C().border,
                    backgroundColor: C().raised,
                    padding: S.xl,
                    gap: S.md,
                    boxShadow: '0 24px 64px rgba(0,0,0,0.35)',
                }}
            >
                {() => {
                    const s = step();
                    switch (s.at) {
                        case 'choose': {
                            const list = providers();
                            return (
                                <>
                                    <Text
                                        style={{
                                            fontSize: T.title,
                                            fontWeight: '600',
                                            color: C().fg,
                                        }}
                                    >
                                        Add an account
                                    </Text>
                                    <Muted>
                                        Sign in once; every channel and signal that names the
                                        account uses it. Your browser does the signing in, and sedge
                                        keeps it in your keychain.
                                    </Muted>
                                    <If when={list.length === 0}>
                                        <View
                                            style={{
                                                gap: S.sm,
                                                padding: S.md,
                                                borderRadius: R.md,
                                                backgroundColor: C().sunken,
                                            }}
                                        >
                                            <Text style={{ fontSize: T.ui, color: C().fg }}>
                                                Nothing installed signs in with an account yet.
                                            </Text>
                                            <Muted>
                                                Mail and Calendar do (Google or Microsoft). Install
                                                one from Connectors, then come back.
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
                                    {list.map((f) => (
                                        <ProviderChoice f={() => f} />
                                    ))}
                                    <View
                                        style={{ flexDirection: 'row', justifyContent: 'flex-end' }}
                                    >
                                        <Button label="Cancel" onPress={close} />
                                    </View>
                                </>
                            );
                        }
                        case 'details':
                        case 'error': {
                            const f = s.found;
                            return (
                                <>
                                    <Text
                                        style={{
                                            fontSize: T.title,
                                            fontWeight: '600',
                                            color: C().fg,
                                        }}
                                    >
                                        {s.at === 'details' && s.again
                                            ? `Sign in to ${f.provider.title} again`
                                            : `Sign in to ${f.provider.title}`}
                                    </Text>
                                    <Muted>{`sedge may ${mayDo(f.provider.scopes)}, for ${f.kinds.join(', ')}.`}</Muted>
                                    <If when={s.at === 'error'}>
                                        <View
                                            style={{
                                                padding: S.sm + 2,
                                                borderRadius: R.sm,
                                                borderWidth: 1,
                                                borderColor: 'rgba(229,83,75,0.5)',
                                                backgroundColor: 'rgba(229,83,75,0.08)',
                                            }}
                                        >
                                            <Text
                                                style={{
                                                    fontSize: T.meta,
                                                    color: '#e5534b',
                                                    userSelect: 'text',
                                                }}
                                            >
                                                {s.at === 'error' ? s.message : ''}
                                            </Text>
                                        </View>
                                    </If>
                                    <Text
                                        style={{
                                            fontSize: T.meta,
                                            fontWeight: '600',
                                            color: C().fg2,
                                        }}
                                    >
                                        Name
                                    </Text>
                                    <Input
                                        value={name()}
                                        onChange={({ value }) =>
                                            name.set(value.toLowerCase().replace(/\s+/g, '-'))
                                        }
                                        placeholder={`work, personal, ${f.provider.name}`}
                                        style={field}
                                    />
                                    <If when={askClient(f)}>
                                        <Text
                                            style={{
                                                fontSize: T.meta,
                                                fontWeight: '600',
                                                color: C().fg2,
                                                marginTop: S.xs,
                                            }}
                                        >
                                            Your app registration
                                        </Text>
                                        <If
                                            when={
                                                !(
                                                    s.at === 'error' &&
                                                    f.provider.help &&
                                                    s.message.includes(f.provider.help)
                                                )
                                            }
                                        >
                                            <Muted>
                                                {f.provider.help ??
                                                    `sedge has no ${f.provider.title} registration of its own yet; make one and give its client ID.`}
                                            </Muted>
                                        </If>
                                        <If when={CONSOLE[f.provider.name]}>
                                            <View style={{ alignSelf: 'flex-start' }}>
                                                <Button
                                                    label={`Open the ${f.provider.title} console`}
                                                    onPress={() =>
                                                        void openExternal(CONSOLE[f.provider.name]!)
                                                    }
                                                />
                                            </View>
                                        </If>
                                        <Input
                                            value={clientId()}
                                            onChange={({ value }) => clientId.set(value)}
                                            placeholder="Client ID"
                                            style={field}
                                        />
                                        <If when={needsSecret(f.provider)}>
                                            <Input
                                                masked
                                                value={clientSecret()}
                                                onChange={({ value }) => clientSecret.set(value)}
                                                placeholder="Client secret"
                                                style={field}
                                            />
                                        </If>
                                    </If>
                                    <View
                                        style={{
                                            flexDirection: 'row',
                                            gap: S.sm,
                                            justifyContent: 'flex-end',
                                            marginTop: S.sm,
                                        }}
                                    >
                                        <Button label="Cancel" onPress={close} />
                                        <Button
                                            label="Back"
                                            onPress={() => accountSheet.set({ at: 'choose' })}
                                        />
                                        <Button
                                            label="Sign in…"
                                            tone="primary"
                                            disabled={
                                                !/^[a-z0-9][a-z0-9-]*$/.test(name()) ||
                                                (askClient(f) && !clientId().trim())
                                            }
                                            onPress={() => void start(f, name())}
                                        />
                                    </View>
                                </>
                            );
                        }
                        case 'waiting':
                            return (
                                <>
                                    <Text
                                        style={{
                                            fontSize: T.title,
                                            fontWeight: '600',
                                            color: C().fg,
                                        }}
                                    >
                                        Waiting for the browser…
                                    </Text>
                                    <Muted>{`Sign in to ${s.found.provider.title} there and allow sedge. This window carries on by itself when you're done.`}</Muted>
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
                                    <View
                                        style={{
                                            flexDirection: 'row',
                                            gap: S.sm,
                                            justifyContent: 'flex-end',
                                        }}
                                    >
                                        <Button
                                            label="Open again"
                                            onPress={() => void openExternal(s.url)}
                                        />
                                        <Button label="Cancel" onPress={close} />
                                    </View>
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
                                        <Text
                                            style={{
                                                fontSize: T.title,
                                                fontWeight: '600',
                                                color: C().fg,
                                            }}
                                        >{`Signed in as ${s.account.address ?? s.account.name}`}</Text>
                                    </View>
                                    <Muted>{`The account "${s.account.name}" may ${mayDo(s.account.scopes)}. Name it in a channel or signal's sign-in setting to use it.`}</Muted>
                                    <View
                                        style={{ flexDirection: 'row', justifyContent: 'flex-end' }}
                                    >
                                        <Button label="Done" tone="primary" onPress={close} />
                                    </View>
                                </>
                            );
                    }
                }}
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
}) {
    if (cmd.open) addAccount();
    if (cmd.provider) {
        const found = providers().find((f) => f.provider.name === cmd.provider);
        if (found) accountSheet.set({ at: 'details', found, again: false });
    }
    if (cmd.name !== undefined) name.set(cmd.name);
    if (cmd.clientId !== undefined) clientId.set(cmd.clientId);
    const s = accountSheet();
    if (cmd.start && s && (s.at === 'details' || s.at === 'error')) void start(s.found, name());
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
