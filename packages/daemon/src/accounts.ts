import { type AccountEntry, loadConfig, type SedgePaths, updateConfig } from '@sedge-hq/core';
import { type Client, refresh, type SignIn, SignInNeeded, startSignIn } from '@sedge-hq/oauth';
import type { ProviderInfo } from '@sedge-hq/protocol';
import { randomUUID } from 'node:crypto';
import type { SecretStore } from './secrets';

/**
 * What the keychain holds for an account: its refresh token, or, from a provider whose tokens
 * don't expire and can't be refreshed (GitHub's), the access token itself.
 */
interface Stored {
    readonly refreshToken?: string;
    readonly accessToken?: string;
    readonly clientSecret?: string;
}

const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;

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
    // One refresh at a time per account: a provider that rotates refresh tokens hands out one.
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

    const accessToken = async (name: string, asked: ReadonlyArray<string>): Promise<string> => {
        const entry = (await all())[name];
        if (!entry) throw new Error(`There's no account "${name}": sign in to it first.`);
        // No scopes asked for: the account's own (a kind that takes any provider's account).
        const scopes = asked.length > 0 ? asked : entry.scopes;
        const missing = scopes.filter((scope) => !entry.scopes.includes(scope));
        if (missing.length > 0)
            throw new Error(
                `The account "${name}" wasn't given ${missing.join(', ')}: sign in to it again.`,
            );
        const cacheKey = `${name}\n${[...scopes].sort().join(' ')}`;
        const fresh = () => {
            const cached = cache.get(cacheKey);
            return cached && cached.expiresAt - (entry.refreshBefore ?? 300) * 1000 > Date.now()
                ? cached.token
                : undefined;
        };
        const ready = fresh();
        if (ready) return ready;
        return serially(name, async () => {
            // Another call may have refreshed it while this one waited.
            const again = fresh();
            if (again) return again;
            const saved = await stored(name);
            if (!saved) throw new Error(`The account "${name}" needs signing in again.`);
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
                    { clientId: entry.clientId, clientSecret: saved.clientSecret },
                    saved.refreshToken,
                    scopes,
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
    };

    const start = async (input: {
        readonly name: string;
        readonly provider: ProviderInfo;
        readonly clientId?: string | undefined;
        readonly clientSecret?: string | undefined;
        readonly for?: ReadonlyArray<string> | undefined;
    }) => {
        const { name, provider } = input;
        if (!NAME.test(name))
            throw new Error('Account names are lowercase letters, digits and dashes.');
        const accounts = await all();
        const existing = accounts[name];
        if (existing && existing.provider !== provider.name)
            throw new Error(
                `"${name}" is a ${existing.title} account; give the ${provider.title} one another name.`,
            );
        // The client: the one given, sedge's own, or the one this provider's accounts already use.
        const sibling = existing
            ? ([name, existing] as const)
            : Object.entries(accounts).find(([, entry]) => entry.provider === provider.name);
        const client: Client | undefined = input.clientId
            ? { clientId: input.clientId, clientSecret: input.clientSecret }
            : provider.clientId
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
        // Signing in again keeps what it had and adds what's new.
        const scopes = [...new Set([...(existing?.scopes ?? []), ...provider.scopes])];
        const signIn = startSignIn({ ...provider, scopes }, client);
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
            .finally(() => setTimeout(() => signIns.delete(id), 60_000));
        return { id, url: signIn.url };
    };

    const finish = async (id: string) => {
        const pending = signIns.get(id);
        if (!pending) throw new Error('No sign-in is waiting under that id; start again.');
        const tokens = await pending.signIn.done;
        signIns.delete(id);
        const { name, provider, client } = pending;
        // What it's for: the kinds it was signed in for now, and before.
        const kinds = [...new Set([...((await all())[name]?.for ?? []), ...(pending.for ?? [])])];
        const granted = tokens.scopes;
        const previous = (await all())[name];
        const entry: AccountEntry = {
            provider: provider.name,
            title: provider.title,
            ...((tokens.address ?? previous?.address)
                ? { address: tokens.address ?? previous?.address }
                : {}),
            // What was asked for, less an API the person left unticked on the consent page.
            scopes: provider.scopes.filter(
                (scope) => !granted || !isApiScope(scope) || granted.includes(scope),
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

    const remove = async (name: string) => {
        await updateConfig(paths, (config) => {
            if (!config.accounts?.[name]) throw new Error(`There's no account "${name}".`);
            const { [name]: _, ...rest } = config.accounts;
            return { ...config, accounts: rest };
        });
        await secrets.delete(key(name)).catch(() => undefined);
        forget(name);
        problems.delete(name);
    };

    return {
        all,
        accessToken,
        start,
        finish,
        refused,
        remove,
        problem: (name: string) => problems.get(name),
    };
};

export type Accounts = ReturnType<typeof makeAccounts>;
