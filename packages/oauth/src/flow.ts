import type { Provider } from '@sedge-hq/kit';
import { createHash, randomBytes } from 'node:crypto';
import { github, google } from './providers';

/** What a sign-in or a refresh gets back. */
export interface Tokens {
    readonly accessToken: string;
    /**
     * When the access token expires, in ms since the epoch. Absent for a token that doesn't expire:
     * one given with no lifetime and no refresh token.
     */
    readonly expiresAt?: number;
    /** A new refresh token, when the provider gave one (at sign-in; on refresh, if it rotates them). */
    readonly refreshToken?: string;
    /** The scopes granted, when the provider said. */
    readonly scopes?: ReadonlyArray<string>;
    /** Who signed in: the email in the ID token, or what the provider's identity address said. */
    readonly address?: string;
}

/** The sign-in was refused, revoked or expired: the person has to sign in again. */
export class SignInNeeded extends Error {}

/** A client registered with the provider: sedge's own, or the person's. */
export interface Client {
    readonly clientId: string;
    readonly clientSecret?: string | undefined;
    /** Only for the shared Google registration the user explicitly chose at sign-in. */
    readonly googleExchange?: 'shared' | 'testing' | 'review' | undefined;
}

const exchange = 'https://auth.sedge.sh/v1/google';
const sharedHeaders = (mode: NonNullable<Client['googleExchange']>, withMail: boolean) => ({
    'x-sedge-exchange': '1',
    ...(mode === 'shared' ? { 'x-sedge-google-access': withMail ? 'mail' : 'identity' } : {}),
    ...(mode === 'review' ? { 'x-sedge-google-review': 'mail' } : {}),
});
const identity = google();
const mail = 'https://mail.google.com/';

/** Shared sign-in adds Mail only when selected. Legacy routes retain their original limits. */
export const supportsGoogleExchange = (
    scopes: readonly string[],
    mode: Client['googleExchange'] = 'testing',
) =>
    (mode === 'shared' || mode === 'testing' || (mode === 'review' && scopes.includes(mail))) &&
    scopes.every(
        (scope) => identity.scopes.includes(scope) || (mode !== 'testing' && scope === mail),
    );

/** Resolve only a public ID, after the user chooses this route. Keep the browser URL,
 * token endpoint, scopes and PKCE parameters independent of the discovery response. */
export async function googleExchangeClient(
    scopes: readonly string[],
    mode: NonNullable<Client['googleExchange']> = 'testing',
): Promise<Client> {
    if (!supportsGoogleExchange(scopes, mode))
        throw new Error('Use your own Google registration for these permissions.');
    const result = await fetch(exchange + '/client', {
        headers: sharedHeaders(mode, scopes.includes(mail)),
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
    })
        .then(async (response) => {
            if (response.ok)
                return (await response.json()) as { client_id?: unknown; scopes?: unknown };
        })
        .catch(() => undefined);
    if (
        typeof result?.client_id !== 'string' ||
        !/^[a-zA-Z0-9_-]{1,256}\.apps\.googleusercontent\.com$/.test(result.client_id) ||
        !Array.isArray(result.scopes) ||
        !scopes.every((scope) => (result.scopes as unknown[]).includes(scope)) ||
        !result.scopes.every((scope) => typeof scope === 'string' && scopes.includes(scope))
    )
        throw new Error(
            'Shared Google sign-in is unavailable. Try again later or use your own Google registration.',
        );
    return { clientId: result.client_id, googleExchange: mode };
}

const base64url = (data: Buffer) => data.toString('base64url');

/** The email in an ID token. It came straight from the token endpoint over TLS, so it isn't checked again. */
const addressOf = (idToken: unknown) => {
    if (typeof idToken !== 'string') return undefined;
    try {
        const claims = JSON.parse(
            Buffer.from(idToken.split('.')[1] ?? '', 'base64url').toString(),
        ) as {
            email?: string;
            preferred_username?: string;
        };
        const address = claims.email ?? claims.preferred_username;
        return address?.includes('@') ? address.toLowerCase() : undefined;
    } catch {
        return undefined;
    }
};

/** The value at a dotted path (`authed_user.scope`, `items.0.id`), when there is one. */
const at = (value: unknown, path: string): unknown =>
    path
        .split('.')
        .filter(Boolean)
        .reduce<unknown>(
            (here, key) =>
                here && typeof here === 'object'
                    ? (here as Record<string, unknown>)[key]
                    : undefined,
            value,
        );

/** The first template whose `{fields}` are all in `value`, filled in. */
export const fill = (templates: ReadonlyArray<string>, value: unknown): string | undefined => {
    for (const template of templates) {
        let complete = true;
        const text = template.replace(/\{([^{}]+)\}/g, (_, path: string) => {
            const found = at(value, path.trim());
            // Only plain values name someone: text, a number.
            if (typeof found === 'string' && found !== '') return found;
            if (typeof found === 'number') return String(found);
            complete = false;
            return '';
        });
        if (complete && text.trim()) return text.trim();
    }
    return undefined;
};

/** Errors a token endpoint gives when the sign-in no longer holds, OAuth's and providers' own. */
const SIGNED_OUT = new Set([
    'invalid_grant',
    'interaction_required',
    // GitHub
    'bad_refresh_token',
    // Slack
    'invalid_refresh_token',
    'token_revoked',
    'token_expired',
]);

/** Granted scopes, as OAuth says (spaces) or as GitHub and Slack do (commas). */
const scopesOf = (scope: unknown) =>
    typeof scope === 'string' ? scope.split(/[\s,]+/).filter(Boolean) : undefined;

type TokenProvider = Pick<Provider, 'token' | 'lifetime' | 'tokenPath'>;

const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
class PendingDevice extends Error {
    constructor(readonly slowDown: boolean) {
        super('Waiting for GitHub');
    }
}

const isTimeout = (error: unknown) =>
    error instanceof Error &&
    (error.name === 'TimeoutError' || ('code' in error && error.code === 'ETIMEDOUT'));

function unreachable(): never {
    throw new Error('Couldn’t reach GitHub. Check your internet connection and try again.');
}

function deviceError(code: unknown) {
    switch (code) {
        case 'authorization_pending':
        case 'slow_down':
            return new PendingDevice(code === 'slow_down');
        case 'access_denied':
            return new SignInNeeded('Sign-in was declined on GitHub.');
        case 'expired_token':
        case 'incorrect_device_code':
            return new SignInNeeded('The GitHub code expired. Start again for a new one.');
        case 'device_flow_disabled':
            return new SignInNeeded(
                'Enable Device Flow in your GitHub OAuth app settings, or sign in with the client secret.',
            );
        case 'incorrect_client_credentials':
            return new SignInNeeded('GitHub didn’t recognize this OAuth app. Check the client ID.');
        default:
            return new Error('GitHub couldn’t finish signing in. Start again.');
    }
}

/** Posts a form to the token endpoint and reads its answer. */
const tokenRequest = async (
    provider: TokenProvider,
    form: Record<string, string>,
    signal?: AbortSignal,
    via?: Client['googleExchange'],
    withMail = false,
): Promise<Tokens> => {
    if (
        via &&
        ((via !== 'shared' && via !== 'testing' && via !== 'review') ||
            provider.token !== identity.token ||
            'client_secret' in form)
    )
        throw new Error('Shared Google sign-in can only use the registered Google app.');
    const response = await fetch(via ? exchange + '/token' : provider.token, {
        method: 'POST',
        headers: {
            'content-type': 'application/x-www-form-urlencoded',
            accept: 'application/json',
            ...(via ? sharedHeaders(via, withMail) : {}),
        },
        body: new URLSearchParams(form),
        redirect: 'error',
        signal: signal
            ? AbortSignal.any([signal, AbortSignal.timeout(30_000)])
            : AbortSignal.timeout(30_000),
    }).catch((error: unknown) => {
        if (via) throw new Error('Couldn’t reach the Google sign-in service. Try again later.');
        if (form.grant_type === DEVICE_GRANT && !isTimeout(error)) unreachable();
        throw error;
    });
    interface Fields {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number | string;
        scope?: string;
        id_token?: string;
    }
    const top = (await response.json().catch((error: unknown) => {
        if (form.grant_type === DEVICE_GRANT && isTimeout(error)) throw error;
        return {};
    })) as Fields & {
        ok?: boolean;
        error?: string;
        error_description?: string;
    };
    // Slack puts a user token under `authed_user`; a refresh may answer at the top.
    const nested = provider.tokenPath
        ? (at(top, provider.tokenPath) as Fields | undefined)
        : undefined;
    const body: Fields = nested?.access_token ? { ...top, ...nested } : top;
    // Some answer an error with 200: GitHub with `error`, Slack with `ok: false`.
    if (!response.ok || !body.access_token || top.ok === false || top.error) {
        if (form.grant_type === DEVICE_GRANT) throw deviceError(top.error);
        if (via) {
            if (top.error === 'invalid_grant')
                throw new SignInNeeded('Google needs you to sign in again.');
            if (top.error === 'access_denied')
                throw new SignInNeeded(
                    via === 'shared'
                        ? 'Google could not confirm this account. Choose another account or use your own registration.'
                        : 'Choose the account registered for this Google test.',
                );
            if (top.error === 'invalid_scope')
                throw new Error(
                    'Shared Google sign-in cannot grant these permissions. Use your own Google registration.',
                );
            throw new Error('The Google sign-in service is unavailable. Try again later.');
        }
        const why = `${top.error ?? `HTTP ${response.status}`}${top.error_description ? `: ${top.error_description}` : ''}`;
        if (top.error && SIGNED_OUT.has(top.error)) throw new SignInNeeded(why);
        throw new Error(`The provider refused: ${why}`);
    }
    const address = addressOf(body.id_token);
    const scopes = scopesOf(body.scope);
    // No lifetime and nothing to refresh it with: a token that lasts until it's revoked.
    const lasts =
        body.expires_in === undefined && !body.refresh_token && form.grant_type !== 'refresh_token';
    return {
        accessToken: body.access_token,
        ...(lasts
            ? {}
            : {
                  expiresAt:
                      Date.now() + Number(body.expires_in ?? provider.lifetime ?? 3600) * 1000,
              }),
        ...(body.refresh_token ? { refreshToken: body.refresh_token } : {}),
        ...(scopes ? { scopes } : {}),
        ...(address ? { address } : {}),
    };
};

/** Who signed in, from the provider's identity address, asked with the new token. */
const identify = async (provider: Provider, accessToken: string, signal?: AbortSignal) => {
    const identity = provider.identity;
    if (!identity) return undefined;
    try {
        const response = await fetch(identity.url, {
            method: identity.method ?? 'GET',
            headers: {
                authorization: `Bearer ${accessToken}`,
                accept: 'application/json',
                // GitHub's API refuses requests without one.
                'user-agent': 'sedge',
            },
            signal: signal
                ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
                : AbortSignal.timeout(15_000),
        });
        if (!response.ok) return undefined;
        const body = (await response.json()) as { ok?: boolean };
        // Slack says it failed with 200 and `ok: false`.
        if (body.ok === false) return undefined;
        return fill(identity.address, body);
    } catch {
        // Who it is only labels the account; the sign-in stands without it.
        return undefined;
    }
};

export interface SignIn {
    /** Where to send the person's browser. */
    readonly url: string;
    /** Only the short code meant for the user, never the device credential. */
    readonly userCode?: string;
    /** The tokens, once they've signed in. */
    readonly done: Promise<Tokens>;
    /** Stops waiting and closes a local callback, if any. */
    readonly cancel: () => void;
}

/** GitHub OAuth apps can use a public client ID on its own. Never take the
 * device, browser, token or identity endpoints from a third-party kind. */
export const startGitHubDeviceSignIn = async (
    clientId: string,
    scopes: ReadonlyArray<string>,
): Promise<SignIn> => {
    const provider = github(scopes);
    const response = await fetch('https://github.com/login/device/code', {
        method: 'POST',
        headers: {
            'content-type': 'application/x-www-form-urlencoded',
            accept: 'application/json',
        },
        body: new URLSearchParams({ client_id: clientId, scope: provider.scopes.join(' ') }),
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
    }).catch(unreachable);
    const reply = (await response.json().catch(unreachable)) as Record<string, unknown>;
    const { device_code: device, user_code: code, expires_in: expires, interval = 5 } = reply;
    if (
        !response.ok ||
        reply.error ||
        typeof device !== 'string' ||
        !device ||
        typeof code !== 'string' ||
        !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/i.test(code) ||
        typeof expires !== 'number' ||
        !Number.isSafeInteger(expires) ||
        expires < 1 ||
        typeof interval !== 'number' ||
        !Number.isSafeInteger(interval) ||
        interval < 1
    )
        throw deviceError(reply.error);
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(
        () => controller.abort(deviceError('expired_token')),
        Math.min(900, expires) * 1000,
    );
    const wait = (ms: number) =>
        new Promise<void>((resolve, reject) => {
            const id = setTimeout(() => {
                signal.removeEventListener('abort', aborted);
                resolve();
            }, ms);
            function aborted() {
                clearTimeout(id);
                reject(signal.reason);
            }
            signal.addEventListener('abort', aborted, { once: true });
        });
    const poll = async (): Promise<Tokens> => {
        let seconds = interval;
        try {
            for (;;) {
                signal.throwIfAborted();
                await wait(Math.min(seconds, 900) * 1000);
                signal.throwIfAborted();
                try {
                    const tokens = await tokenRequest(
                        provider,
                        { client_id: clientId, device_code: device, grant_type: DEVICE_GRANT },
                        signal,
                    );
                    const address = await identify(provider, tokens.accessToken, signal);
                    signal.throwIfAborted();
                    return address ? { ...tokens, address } : tokens;
                } catch (error) {
                    signal.throwIfAborted();
                    // RFC 8628 §3.5. A network timeout shouldn't discard a code
                    // someone is already entering. The code's expiry still applies.
                    if (isTimeout(error)) seconds *= 2;
                    else if (error instanceof PendingDevice) {
                        if (error.slowDown) seconds += 5;
                    } else throw error;
                }
            }
        } finally {
            clearTimeout(timer);
        }
    };
    return {
        url: 'https://github.com/login/device',
        userCode: code,
        done: poll(),
        cancel: () => controller.abort(new SignInNeeded('The sign-in was cancelled.')),
    };
};

const page = (title: string, detail: string) =>
    new Response(
        `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:16px system-ui;margin:4rem auto;max-width:32rem;text-align:center"><h1 style="font-weight:600">${title}</h1><p>${detail}</p></body>`,
        { headers: { 'content-type': 'text/html; charset=utf-8' } },
    );

const escape = (text: string) =>
    text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * Starts signing in with the authorization-code flow (RFC 6749) and PKCE (RFC 7636), the way an
 * app on a computer does (RFC 8252): a page on this machine's loopback address takes the browser
 * back, so no secret has to be shipped and nothing needs to be reachable from outside.
 */
export const startSignIn = (
    provider: Provider,
    client: Client,
    { timeout = 10 * 60_000 }: { readonly timeout?: number } = {},
): SignIn => {
    if (client.googleExchange) {
        if (
            provider.authorize !== identity.authorize ||
            provider.token !== identity.token ||
            client.clientSecret ||
            !supportsGoogleExchange(provider.scopes, client.googleExchange)
        )
            throw new Error('Use a Google registration that supports these permissions.');
        provider = provider.scopes.includes(mail) ? google([mail]) : identity;
    }
    const state = base64url(randomBytes(24));
    const verifier = base64url(randomBytes(48));
    const pkce = provider.pkce !== false;
    const host = provider.loopback ?? '127.0.0.1';
    let settle: {
        resolve: (tokens: Tokens) => void;
        reject: (error: Error) => void;
    };
    const done = new Promise<Tokens>((resolve, reject) => {
        settle = { resolve, reject };
    });
    // Nobody may be waiting yet; a failure is still reported to whoever awaits `done`.
    done.catch(() => undefined);
    let finished = false;
    let exchanging = false;
    const controller = new AbortController();
    let redirect = '';
    const listen = (fetch: (request: Request) => Promise<Response>) => {
        try {
            return Bun.serve({ hostname: '127.0.0.1', port: provider.port ?? 0, fetch });
        } catch (error) {
            if (provider.port === undefined) throw error;
            throw new Error(
                `${provider.title} wants sedge to come back on port ${provider.port}, and something else on this machine uses it: close that and try again.`,
            );
        }
    };
    const server = listen(async (request) => {
        const url = new URL(request.url);
        if (url.pathname !== '/') return new Response('Not found', { status: 404 });
        if (finished) return page('Already done', 'You can close this tab.');
        if (url.searchParams.get('state') !== state)
            return page('That wasn’t this sign-in', 'Start again from sedge.');
        const error = url.searchParams.get('error');
        const code = url.searchParams.get('code');
        if (error || !code) {
            const why = `${error ?? 'no code'}${url.searchParams.get('error_description') ? `: ${url.searchParams.get('error_description')}` : ''}`;
            finish(new SignInNeeded(`The sign-in didn't go through (${why}).`));
            return page('Not signed in', escape(why));
        }
        if (exchanging) return page('Signing in', 'Return to sedge to finish.');
        exchanging = true;
        try {
            const tokens = await tokenRequest(
                provider,
                {
                    grant_type: 'authorization_code',
                    code,
                    redirect_uri: redirect,
                    client_id: client.clientId,
                    ...(client.clientSecret ? { client_secret: client.clientSecret } : {}),
                    ...(pkce ? { code_verifier: verifier } : {}),
                },
                controller.signal,
                client.googleExchange,
                provider.scopes.includes(mail),
            );
            // A token that lasts can be kept as it is; one that expires needs a refresh token.
            if (!tokens.refreshToken && tokens.expiresAt !== undefined)
                throw new Error(
                    `${provider.title} gave a token that expires and no refresh token, so sedge couldn't stay signed in.`,
                );
            const address =
                tokens.address ?? (await identify(provider, tokens.accessToken, controller.signal));
            controller.signal.throwIfAborted();
            const signedIn = { ...tokens, ...(address ? { address } : {}) };
            finish(undefined, signedIn);
            return page(
                'Signed in to sedge',
                `${address ? `As ${escape(address)}. ` : ''}You can close this tab.`,
            );
        } catch (error) {
            const reason = error instanceof Error ? error : new Error(String(error));
            finish(reason);
            return page('Not signed in', escape(reason.message));
        }
    });
    redirect = `http://${host}:${server.port}/`;
    // `localhost` may resolve to ::1 first: listen there too, on the same port, when it can.
    let second: ReturnType<typeof Bun.serve> | undefined;
    if (host === 'localhost') {
        try {
            second = Bun.serve({
                hostname: '::1',
                port: server.port,
                fetch: (r) => server.fetch(r) as Promise<Response>,
            });
        } catch {
            // No IPv6 loopback here; 127.0.0.1 answers.
        }
    }
    const timer = setTimeout(
        () => finish(new SignInNeeded('Nobody finished signing in within 10 minutes.')),
        timeout,
    );
    function finish(error?: Error, tokens?: Tokens) {
        if (finished) return;
        finished = true;
        if (error) controller.abort(error);
        clearTimeout(timer);
        // Let the page reach the browser before closing.
        setTimeout(() => {
            void server.stop();
            void second?.stop();
        }, 500);
        if (error) settle.reject(error);
        else settle.resolve(tokens!);
    }
    const url = new URL(provider.authorize);
    url.search = new URLSearchParams({
        response_type: 'code',
        client_id: client.clientId,
        redirect_uri: redirect,
        [provider.scopeParam ?? 'scope']: provider.scopes.join(provider.scopeSeparator ?? ' '),
        state,
        ...(pkce
            ? {
                  code_challenge: base64url(createHash('sha256').update(verifier).digest()),
                  code_challenge_method: 'S256',
              }
            : {}),
        ...provider.params,
    }).toString();
    return {
        url: url.toString(),
        done,
        cancel: () => finish(new SignInNeeded('The sign-in was cancelled.')),
    };
};

/**
 * A new access token from a refresh token. Throws `SignInNeeded` when the provider says the
 * sign-in no longer holds (revoked, expired, or the password changed).
 */
export const refresh = (
    provider: TokenProvider & Pick<Provider, 'scopeOnRefresh' | 'scopeSeparator'>,
    client: Client,
    refreshToken: string,
    scopes: ReadonlyArray<string>,
    signal?: AbortSignal,
): Promise<Tokens> =>
    tokenRequest(
        provider,
        {
            grant_type: 'refresh_token',
            refresh_token: refreshToken,
            client_id: client.clientId,
            ...(client.clientSecret ? { client_secret: client.clientSecret } : {}),
            ...(provider.scopeOnRefresh && scopes.length > 0
                ? { scope: scopes.join(provider.scopeSeparator ?? ' ') }
                : {}),
        },
        signal,
        client.googleExchange,
        scopes.includes(mail),
    );
