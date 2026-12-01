import type { Provider } from '@sedge-hq/kit';
import { createHash, randomBytes } from 'node:crypto';

/** What a sign-in or a refresh gets back. */
export interface Tokens {
    readonly accessToken: string;
    /** When the access token expires, in ms since the epoch. */
    readonly expiresAt: number;
    /** A new refresh token, when the provider gave one (always at sign-in; on refresh, if it rotates them). */
    readonly refreshToken?: string;
    /** The scopes granted, when the provider said. */
    readonly scopes?: ReadonlyArray<string>;
    /** The email address signed in as, from the ID token, when there is one. */
    readonly address?: string;
}

/** The sign-in was refused, revoked or expired: the person has to sign in again. */
export class SignInNeeded extends Error {}

/** A client registered with the provider: sedge's own, or the person's. */
export interface Client {
    readonly clientId: string;
    readonly clientSecret?: string | undefined;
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

/** Posts a form to the token endpoint and reads its answer. */
const tokenRequest = async (
    provider: Pick<Provider, 'token' | 'lifetime'>,
    form: Record<string, string>,
    signal?: AbortSignal,
): Promise<Tokens> => {
    const response = await fetch(provider.token, {
        method: 'POST',
        headers: {
            'content-type': 'application/x-www-form-urlencoded',
            accept: 'application/json',
        },
        body: new URLSearchParams(form),
        signal: signal
            ? AbortSignal.any([signal, AbortSignal.timeout(30_000)])
            : AbortSignal.timeout(30_000),
    });
    const body = (await response.json().catch(() => ({}))) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number | string;
        scope?: string;
        id_token?: string;
        error?: string;
        error_description?: string;
    };
    if (!response.ok || !body.access_token) {
        const why = `${body.error ?? `HTTP ${response.status}`}${body.error_description ? `: ${body.error_description}` : ''}`;
        if (body.error === 'invalid_grant' || body.error === 'interaction_required')
            throw new SignInNeeded(why);
        throw new Error(`The provider refused: ${why}`);
    }
    const address = addressOf(body.id_token);
    return {
        accessToken: body.access_token,
        expiresAt: Date.now() + Number(body.expires_in ?? provider.lifetime ?? 3600) * 1000,
        ...(body.refresh_token ? { refreshToken: body.refresh_token } : {}),
        ...(body.scope ? { scopes: body.scope.split(/\s+/).filter(Boolean) } : {}),
        ...(address ? { address } : {}),
    };
};

export interface SignIn {
    /** Where to send the person's browser. */
    readonly url: string;
    /** The tokens, once they've signed in and the browser came back. */
    readonly done: Promise<Tokens & { readonly refreshToken: string }>;
    /** Stops waiting, and closes the local address. */
    readonly cancel: () => void;
}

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
    const state = base64url(randomBytes(24));
    const verifier = base64url(randomBytes(48));
    const pkce = provider.pkce !== false;
    const host = provider.loopback ?? '127.0.0.1';
    let settle: {
        resolve: (tokens: Tokens & { refreshToken: string }) => void;
        reject: (error: Error) => void;
    };
    const done = new Promise<Tokens & { refreshToken: string }>((resolve, reject) => {
        settle = { resolve, reject };
    });
    // Nobody may be waiting yet; a failure is still reported to whoever awaits `done`.
    done.catch(() => undefined);
    let finished = false;
    let redirect = '';
    const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch: async (request) => {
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
            try {
                const tokens = await tokenRequest(provider, {
                    grant_type: 'authorization_code',
                    code,
                    redirect_uri: redirect,
                    client_id: client.clientId,
                    ...(client.clientSecret ? { client_secret: client.clientSecret } : {}),
                    ...(pkce ? { code_verifier: verifier } : {}),
                });
                if (!tokens.refreshToken)
                    throw new Error(
                        `${provider.title} gave no refresh token, so sedge couldn't stay signed in.`,
                    );
                finish(undefined, { ...tokens, refreshToken: tokens.refreshToken });
                return page(
                    'Signed in to sedge',
                    `${tokens.address ? `As ${escape(tokens.address)}. ` : ''}You can close this tab.`,
                );
            } catch (error) {
                const reason = error instanceof Error ? error : new Error(String(error));
                finish(reason);
                return page('Not signed in', escape(reason.message));
            }
        },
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
    function finish(error?: Error, tokens?: Tokens & { refreshToken: string }) {
        if (finished) return;
        finished = true;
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
        scope: provider.scopes.join(' '),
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
    provider: Pick<Provider, 'token' | 'lifetime' | 'scopeOnRefresh'>,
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
            ...(provider.scopeOnRefresh && scopes.length > 0 ? { scope: scopes.join(' ') } : {}),
        },
        signal,
    );
