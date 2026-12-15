import { type AccountEntry, loadConfig, type SedgePaths, updateConfig } from '@sedge-hq/core';
import {
    type Client,
    github,
    google,
    googleExchangeClient,
    supportsGoogleExchange,
    microsoft,
    slack,
    refresh,
    type SignIn,
    SignInNeeded,
    startSignIn,
    startGitHubDeviceSignIn,
} from '@sedge-hq/oauth';
import type { ProviderInfo } from '@sedge-hq/protocol';
import { randomUUID } from 'node:crypto';
import type { SecretStore } from './secrets';

/**
 * What the keychain holds for an account: its refresh token, or, from a provider whose tokens
 * don't expire and can't be refreshed, the access token itself.
 */
interface Stored {
    readonly refreshToken?: string;
    readonly accessToken?: string;
    readonly clientSecret?: string;
    readonly googleExchange?: Client['googleExchange'];
}

const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;

// Only a positive choice in StartSignIn uses a shared registration. An explicit
// opt-out or unrecognized mode always leaves personal registrations available.
const offeredExchange = () => process.env.SEDGE_GOOGLE_EXCHANGE ?? 'shared';

const official = github();
const isGitHub = (p: ProviderInfo) =>
    p.name === official.name &&
    p.authorize === official.authorize &&
    p.token === official.token &&
    p.identity?.url === official.identity?.url;

/** A shared public registration uses the built-in endpoints and PKCE settings. Never
 * redirect it through an extension's alternate identity service or extra parameters. */
export const signInProvider = (source: ProviderInfo): ProviderInfo => {
    // Only this daemon can advertise a shared route. Do not trust metadata from a kind or client.
    const { googleExchange: _offered, ...provider } = source;
    if (provider.clientId || provider.clientSecret) return provider;
    if (isGitHub(provider)) {
        const clientId = process.env.SEDGE_GITHUB_CLIENT_ID?.trim();
        return clientId
            ? { ...github(provider.scopes), clientId }
            : { ...provider, help: official.help };
    }
    if (provider.identity || provider.pkce === false) return provider;
    const builtin =
        provider.name === 'google'
            ? google(provider.scopes)
            : provider.name === 'microsoft'
              ? microsoft(provider.scopes)
              : undefined;
    if (!builtin || provider.authorize !== builtin.authorize || provider.token !== builtin.token)
        return provider;
    if (builtin.name === 'google') {
        const mode = offeredExchange();
        if (mode !== 'shared' && mode !== 'testing' && mode !== 'review') return provider;
        // A basic Google entry advertises the review option so Mail can be selected.
        // Starting a review exchange still requires explicit mail access.
        return supportsGoogleExchange(builtin.scopes, mode) ||
            (mode === 'review' && supportsGoogleExchange(builtin.scopes))
            ? { ...builtin, googleExchange: mode }
            : provider;
    }
    const clientId = process.env.SEDGE_MICROSOFT_CLIENT_ID?.trim();
    return clientId ? { ...builtin, clientId } : provider;
};

export const builtInAccounts = () => [google(), microsoft(), github(), slack()].map(signInProvider);

/** A scope given to an API (a URL), which the provider lists when it grants it. */
const isApiScope = (scope: string) => /^https?:\/\//.test(scope);

/**
 * Accounts signed in to with OAuth. The config keeps who each is with and what it may do; the
 * keychain keeps its refresh token (or a token that lasts) as `account.<name>`. Kinds never see
 * either: they ask for a current access token, which this refreshes when it's due and caches until
 * then.
 */
export const makeAccounts = (
    paths: SedgePaths,
    secrets: SecretStore,
    /** Called after an account is signed in to again, so what uses it can start over. */
    changed: (name: string) => Promise<void>,
) => {
    const key = (name: string) => `account.${name}`;
    const cache = new Map<string, { readonly token: string; readonly expiresAt: number }>();
    const problems = new Map<string, string>();
    const signIns = new Map<
        string,
        {
            readonly name: string;
            readonly provider: ProviderInfo;
            readonly client: Client;
            readonly signIn: SignIn;
            readonly for?: ReadonlyArray<string> | undefined;
        }
    >();
    // Only one sign-in, renewal or removal can change an account at a time.
    // A slow refresh must not put credentials back after the user signs out.
    const queues = new Map<string, Promise<unknown>>();
    const serially = <A>(name: string, work: () => Promise<A>): Promise<A> => {
        const next = (queues.get(name) ?? Promise.resolve()).then(work, work);
        queues.set(
            name,
            next.catch(() => undefined),
        );
        return next;
    };
    const forget = (name: string) => {
        for (const cached of cache.keys()) if (cached.startsWith(`${name}\n`)) cache.delete(cached);
    };

    const all = async () => (await loadConfig(paths)).accounts ?? {};
    const stored = async (name: string) =>
        JSON.parse((await secrets.get(key(name))) ?? 'null') as Stored | null;

    const accessToken = (name: string, asked: ReadonlyArray<string>): Promise<string> =>
        serially(name, async () => {
            const entry = (await all())[name];
            if (!entry) throw new Error(`There's no account "${name}": sign in to it first.`);
            // No scopes asked for: the account's own (a kind that takes any provider's account).
            const scopes = asked.length > 0 ? asked : entry.scopes;
            const missing = scopes.filter((scope) => !entry.scopes.includes(scope));
            if (missing.length > 0)
                throw new Error(
                    `The account "${name}" wasn't given ${missing.join(', ')}: sign in to it again.`,
                );
            // GitHub refreshes the whole grant and invalidates the previous access
            // token too. Two connections using different subsets must share the new
            // token. Check the requested scopes above before consulting that cache.
            const tokenScopes = isGitHub({ ...entry, name: entry.provider })
                ? entry.scopes
                : scopes;
            const cacheKey = `${name}\n${[...tokenScopes].sort().join(' ')}`;
            const cached = cache.get(cacheKey);
            if (cached && cached.expiresAt - (entry.refreshBefore ?? 300) * 1000 > Date.now())
                return cached.token;
            const saved = await stored(name);
            if (!saved) throw new Error(`The account "${name}" needs signing in again.`);
            if (
                entry.googleExchange !== saved.googleExchange ||
                (saved.googleExchange &&
                    (offeredExchange() !== saved.googleExchange ||
                        entry.provider !== 'google' ||
                        !supportsGoogleExchange(entry.scopes, saved.googleExchange)))
            )
                throw new Error(
                    'Shared Google sign-in is unavailable for this account. Sign in again with your own registration.',
                );
            // A token that lasts: nothing to refresh, until the provider refuses it.
            if (!saved.refreshToken) {
                const problem = problems.get(name);
                if (problem || !saved.accessToken)
                    throw new Error(
                        `The account "${name}" needs signing in again${problem ? `: ${problem}` : '.'}`,
                    );
                return saved.accessToken;
            }
            try {
                const tokens = await refresh(
                    entry,
                    {
                        clientId: entry.clientId,
                        clientSecret: saved.clientSecret,
                        googleExchange: saved.googleExchange,
                    },
                    saved.refreshToken,
                    // Google renews the account's grant, even if the caller only needs its address.
                    saved.googleExchange ? entry.scopes : scopes,
                );
                if (tokens.refreshToken && tokens.refreshToken !== saved.refreshToken)
                    await secrets.set(
                        key(name),
                        JSON.stringify({ ...saved, refreshToken: tokens.refreshToken }),
                    );
                cache.set(cacheKey, {
                    token: tokens.accessToken,
                    expiresAt: tokens.expiresAt ?? Number.POSITIVE_INFINITY,
                });
                problems.delete(name);
                return tokens.accessToken;
            } catch (error) {
                if (error instanceof SignInNeeded) {
                    problems.set(
                        name,
                        `${entry.title} signed it out (${error.message}): sign in again`,
                    );
                    throw new Error(
                        `The account "${name}" needs signing in again: ${entry.title} said ${error.message}`,
                    );
                }
                throw error;
            }
        });

    const start = (input: {
        readonly name: string;
        readonly provider: ProviderInfo;
        readonly useGoogleExchange?: Client['googleExchange'];
        readonly clientId?: string | undefined;
        readonly clientSecret?: string | undefined;
        readonly for?: ReadonlyArray<string> | undefined;
    }) =>
        serially(input.name, async () => {
            const { name } = input;
            const provider = signInProvider(input.provider);
            if (!NAME.test(name))
                throw new Error('Account names are lowercase letters, digits and dashes.');
            const accounts = await all();
            const existing = accounts[name];
            if (existing && existing.provider !== provider.name)
                throw new Error(
                    `"${name}" is a ${existing.title} account; give the ${provider.title} one another name.`,
                );
            // Keep an existing account on the registration it was granted to, unless
            // the user explicitly supplies another. New accounts prefer the app's ID.
            const sameService = (entry: AccountEntry) =>
                entry.provider === provider.name &&
                entry.token === provider.token &&
                entry.authorize === provider.authorize &&
                entry.identity?.url === provider.identity?.url;
            if (existing && !sameService(existing))
                throw new Error(
                    'The sign-in service for this account changed. Use a new account name.',
                );
            // Signing in again keeps what it had and adds what's new. Never silently
            // route a personal registration, its secret or its token through a hosted service.
            const scopes = [...new Set([...(existing?.scopes ?? []), ...provider.scopes])];
            const hosted = input.useGoogleExchange;
            if (
                hosted &&
                (provider.googleExchange !== hosted ||
                    input.clientId ||
                    input.clientSecret ||
                    !supportsGoogleExchange(scopes, hosted) ||
                    (existing && existing.googleExchange !== hosted))
            )
                throw new Error(
                    'Use an eligible Google account or sign in with your own Google registration.',
                );
            const sibling = existing
                ? existing.googleExchange
                    ? undefined
                    : ([name, existing] as const)
                : Object.entries(accounts).find(
                      ([, entry]) => sameService(entry) && !entry.googleExchange,
                  );
            const client: Client | undefined = hosted
                ? await googleExchangeClient(scopes, hosted)
                : input.clientId
                  ? { clientId: input.clientId, clientSecret: input.clientSecret }
                  : !existing && provider.clientId
                    ? { clientId: provider.clientId, clientSecret: provider.clientSecret }
                    : sibling
                      ? {
                            clientId: sibling[1].clientId,
                            clientSecret: (await stored(sibling[0]))?.clientSecret,
                        }
                      : undefined;
            if (!client)
                throw new Error(
                    `No client ID for ${provider.title}: sedge has none of its own yet, so give one of yours. ${provider.help ?? ''}`.trim(),
                );
            const signIn =
                isGitHub(provider) && !client.clientSecret
                    ? await startGitHubDeviceSignIn(client.clientId, scopes)
                    : startSignIn({ ...provider, scopes }, client);
            const id = randomUUID();
            signIns.set(id, {
                name,
                provider: { ...provider, scopes },
                client,
                signIn,
                for: input.for,
            });
            // Forgotten if nobody comes for it.
            signIn.done
                .catch(() => undefined)
                .finally(() => setTimeout(() => signIns.delete(id), 60_000).unref());
            return {
                id,
                url: signIn.url,
                ...(signIn.userCode ? { userCode: signIn.userCode } : {}),
            };
        });

    const cancel = (id: string) => {
        const pending = signIns.get(id);
        signIns.delete(id);
        pending?.signIn.cancel();
    };

    const finish = async (id: string, signal?: AbortSignal) => {
        const pending = signIns.get(id);
        if (!pending) throw new Error('No sign-in is waiting under that id; start again.');
        const abort = () => cancel(id);
        if (signal?.aborted) abort();
        signal?.addEventListener('abort', abort, { once: true });
        const tokens = await pending.signIn.done.finally(() =>
            signal?.removeEventListener('abort', abort),
        );
        const { name, provider, client } = pending;
        const entry = await serially(name, async () => {
            if (!signIns.delete(id) || signal?.aborted)
                throw new Error('The sign-in was cancelled.');
            const previous = (await all())[name];
            const kinds = [...new Set([...(previous?.for ?? []), ...(pending.for ?? [])])];
            const granted = tokens.scopes;
            const entry: AccountEntry = {
                provider: provider.name,
                ...(client.googleExchange ? { googleExchange: client.googleExchange } : {}),
                title: provider.title,
                ...((tokens.address ?? previous?.address)
                    ? { address: tokens.address ?? previous?.address }
                    : {}),
                // What was asked for, less an API the person left unticked on the consent page.
                scopes: provider.scopes.filter(
                    (scope) =>
                        !granted ||
                        (!isGitHub(provider) && !isApiScope(scope)) ||
                        granted.includes(scope),
                ),
                authorize: provider.authorize,
                token: provider.token,
                clientId: client.clientId,
                ...(provider.params ? { params: provider.params } : {}),
                ...(provider.loopback ? { loopback: provider.loopback } : {}),
                ...(provider.pkce === false ? { pkce: false } : {}),
                ...(provider.scopeOnRefresh ? { scopeOnRefresh: true } : {}),
                ...(provider.refreshBefore !== undefined
                    ? { refreshBefore: provider.refreshBefore }
                    : {}),
                ...(provider.lifetime !== undefined ? { lifetime: provider.lifetime } : {}),
                ...(provider.port !== undefined ? { port: provider.port } : {}),
                ...(provider.scopeParam ? { scopeParam: provider.scopeParam } : {}),
                ...(provider.scopeSeparator ? { scopeSeparator: provider.scopeSeparator } : {}),
                ...(provider.tokenPath ? { tokenPath: provider.tokenPath } : {}),
                ...(provider.identity ? { identity: provider.identity } : {}),
                ...(kinds.length ? { for: kinds } : {}),
            };
            await secrets.set(
                key(name),
                JSON.stringify({
                    // A token that can't be refreshed lasts: keep it, in the keychain only.
                    ...(tokens.refreshToken
                        ? { refreshToken: tokens.refreshToken }
                        : { accessToken: tokens.accessToken }),
                    ...(client.clientSecret ? { clientSecret: client.clientSecret } : {}),
                    ...(client.googleExchange ? { googleExchange: client.googleExchange } : {}),
                } satisfies Stored),
            );
            await updateConfig(paths, (config) => ({
                ...config,
                accounts: { ...config.accounts, [name]: entry },
            }));
            forget(name);
            // The token it just got is good for what was asked: no refresh needed right away.
            cache.set(`${name}\n${[...entry.scopes].sort().join(' ')}`, {
                token: tokens.accessToken,
                expiresAt: tokens.expiresAt ?? Number.POSITIVE_INFINITY,
            });
            problems.delete(name);
            return entry;
        });
        // Restarting a connection can request another token, outside the queue.
        await changed(name);
        return { name, entry };
    };

    /**
     * A kind says the provider refused the account's token (a 401). One that refreshes gets a new
     * token next time, and finds out then whether the sign-in still holds; one that lasts can't,
     * so the account needs signing in again.
     */
    const refused = async (name: string) => {
        const entry = (await all())[name];
        if (!entry) return;
        forget(name);
        if (!(await stored(name))?.refreshToken)
            problems.set(name, `${entry.title} refused its token: sign in again`);
    };

    const remove = (name: string) =>
        serially(name, async () => {
            for (const [id, pending] of signIns) if (pending.name === name) cancel(id);
            await updateConfig(paths, async (config) => {
                if (!config.accounts?.[name]) throw new Error(`There's no account "${name}".`);
                await secrets.delete(key(name));
                const { [name]: _, ...rest } = config.accounts;
                return { ...config, accounts: rest };
            });
            forget(name);
            problems.delete(name);
        });

    return {
        all,
        accessToken,
        start,
        finish,
        cancel,
        refused,
        remove,
        problem: (name: string) => problems.get(name),
    };
};

export type Accounts = ReturnType<typeof makeAccounts>;
