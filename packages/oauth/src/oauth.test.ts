import type { Provider } from '@sedge-hq/kit';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import {
    defineProvider,
    github,
    google,
    microsoft,
    refresh,
    SCOPES,
    SignInNeeded,
    slack,
    startSignIn,
} from './index';

let stop: Array<() => void> = [];
afterEach(() => {
    for (const done of stop.splice(0)) done();
});

const idToken = (claims: Record<string, unknown>) =>
    `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.sig`;

/** A fake provider: its sign-in page sends the browser straight back with a code; its token endpoint checks PKCE. */
const fakeProvider = (options: { rotate?: boolean } = {}) => {
    const challenges = new Map<string, string>();
    const forms: Array<Record<string, string>> = [];
    let refreshes = 0;
    const server = Bun.serve({
        port: 0,
        fetch: async (request) => {
            const url = new URL(request.url);
            if (url.pathname === '/authorize') {
                const q = url.searchParams;
                if (q.get('client_id') !== 'client-1')
                    return new Response('bad client', { status: 400 });
                const code = `code-${challenges.size + 1}`;
                challenges.set(code, q.get('code_challenge') ?? '');
                const back = new URL(q.get('redirect_uri')!);
                back.searchParams.set('code', code);
                back.searchParams.set('state', q.get('state')!);
                return Response.redirect(back.toString(), 302);
            }
            if (url.pathname === '/token') {
                const form = Object.fromEntries(new URLSearchParams(await request.text()));
                forms.push(form);
                if (form.grant_type === 'authorization_code') {
                    const challenge = createHash('sha256')
                        .update(form.code_verifier ?? '')
                        .digest('base64url');
                    if (
                        challenges.get(form.code ?? '') !== challenge ||
                        form.client_secret !== 'shh'
                    )
                        return Response.json({ error: 'invalid_grant' }, { status: 400 });
                    return Response.json({
                        access_token: 'access-1',
                        refresh_token: 'refresh-1',
                        expires_in: 3600,
                        scope: 'openid email mail',
                        id_token: idToken({ email: 'Me@Home.test' }),
                    });
                }
                if (form.refresh_token === 'revoked')
                    return Response.json(
                        { error: 'invalid_grant', error_description: 'Token has been revoked.' },
                        { status: 400 },
                    );
                refreshes++;
                return Response.json({
                    access_token: `access-r${refreshes}`,
                    expires_in: 60,
                    ...(options.rotate ? { refresh_token: `refresh-r${refreshes}` } : {}),
                });
            }
            return new Response('no', { status: 404 });
        },
    });
    stop.push(() => void server.stop(true));
    const provider: Provider = defineProvider({
        name: 'fake',
        title: 'Fake',
        authorize: `${server.url.origin}/authorize`,
        token: `${server.url.origin}/token`,
        scopes: ['openid', 'email'],
        params: { access_type: 'offline' },
    })(['mail']);
    return { provider, forms };
};

describe('providers', () => {
    it('add the scopes a kind needs to their own', () => {
        expect(google([SCOPES.gmail]).scopes).toEqual([
            'openid',
            'email',
            'https://mail.google.com/',
        ]);
        expect(microsoft([SCOPES.outlookImap, SCOPES.outlookSmtp])).toMatchObject({
            scopes: ['openid', 'email', 'offline_access', SCOPES.outlookImap, SCOPES.outlookSmtp],
            scopeOnRefresh: true,
            loopback: 'localhost',
        });
    });

    it('sign in to GitHub at the loopback IP, and to Slack as the user, at a fixed localhost port', () => {
        const gh = startSignIn(github([SCOPES.githubRepo]), { clientId: 'c', clientSecret: 's' });
        stop.push(gh.cancel);
        const ghUrl = new URL(gh.url);
        expect(ghUrl.origin + ghUrl.pathname).toBe('https://github.com/login/oauth/authorize');
        expect(ghUrl.searchParams.get('scope')).toBe('repo');
        expect(ghUrl.searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);

        const sl = startSignIn(slack([SCOPES.slackChatWrite, SCOPES.slackImHistory]), {
            clientId: 'c',
        });
        stop.push(sl.cancel);
        const slUrl = new URL(sl.url);
        // User scopes only: Slack refuses bot scopes from an app signing in on a computer.
        expect(slUrl.searchParams.get('user_scope')).toBe('chat:write,im:history');
        expect(slUrl.searchParams.has('scope')).toBe(false);
        expect(slUrl.searchParams.get('redirect_uri')).toBe('http://localhost:53682/');
        expect(slUrl.searchParams.get('code_challenge_method')).toBe('S256');
    });
});

/** Sends the browser straight back from `/authorize` with a code, remembering its PKCE challenge. */
const authorize = (url: URL, challenges: Map<string, string>) => {
    const q = url.searchParams;
    const code = `code-${challenges.size + 1}`;
    challenges.set(code, q.get('code_challenge') ?? '');
    const back = new URL(q.get('redirect_uri')!);
    back.searchParams.set('code', code);
    back.searchParams.set('state', q.get('state')!);
    return Response.redirect(back.toString(), 302);
};
const verified = (challenges: Map<string, string>, form: Record<string, string>) =>
    challenges.get(form.code ?? '') ===
    createHash('sha256')
        .update(form.code_verifier ?? '')
        .digest('base64url');

/**
 * A GitHub-like provider: the token endpoint answers 200 even for errors, wants the client secret
 * with PKCE, gives a token with no lifetime and no refresh token, and comma-separated scopes; who
 * signed in comes from an API address, which wants the token and a User-Agent.
 */
const fakeGitHub = (reply: Record<string, unknown> = {}) => {
    const challenges = new Map<string, string>();
    const asked: Array<string> = [];
    const server = Bun.serve({
        port: 0,
        fetch: async (request) => {
            const url = new URL(request.url);
            if (url.pathname === '/login/oauth/authorize') return authorize(url, challenges);
            if (url.pathname === '/login/oauth/access_token') {
                const form = Object.fromEntries(new URLSearchParams(await request.text()));
                if (!verified(challenges, form) || form.client_secret !== 'gh-secret')
                    return Response.json({
                        error: 'bad_verification_code',
                        error_description: 'The code passed is incorrect or expired.',
                    });
                return Response.json({
                    access_token: 'gho_lasting',
                    token_type: 'bearer',
                    scope: 'repo,read:user',
                    ...reply,
                });
            }
            if (url.pathname === '/user') {
                asked.push(
                    `${request.headers.get('authorization')} ${request.headers.get('user-agent')}`,
                );
                if (!request.headers.get('user-agent'))
                    return new Response('forbidden', { status: 403 });
                return Response.json({ login: 'octocat', email: null, id: 1 });
            }
            return new Response('no', { status: 404 });
        },
    });
    stop.push(() => void server.stop(true));
    const provider = defineProvider({
        name: 'github',
        title: 'GitHub',
        authorize: `${server.url.origin}/login/oauth/authorize`,
        token: `${server.url.origin}/login/oauth/access_token`,
        identity: { url: `${server.url.origin}/user`, address: ['{email}', '{login}'] },
    })(['repo', 'read:user']);
    return { provider, asked };
};

describe('a GitHub-like provider', () => {
    it('keeps a token that lasts, without a refresh token, and learns the login from its API', async () => {
        const { provider, asked } = fakeGitHub();
        const signIn = startSignIn(provider, { clientId: 'gh', clientSecret: 'gh-secret' });
        stop.push(signIn.cancel);
        expect(new URL(signIn.url).searchParams.get('scope')).toBe('repo read:user');
        expect(await (await fetch(signIn.url)).text()).toContain('As octocat.');
        const tokens = await signIn.done;
        expect(tokens).toEqual({
            accessToken: 'gho_lasting',
            scopes: ['repo', 'read:user'],
            address: 'octocat',
        });
        // No expiry: nothing to refresh, ever.
        expect(tokens.expiresAt).toBeUndefined();
        expect(asked).toEqual(['Bearer gho_lasting sedge']);
    });

    it('reports an error answered with 200', async () => {
        const { provider } = fakeGitHub();
        const signIn = startSignIn(provider, { clientId: 'gh', clientSecret: 'wrong' });
        expect(await (await fetch(signIn.url)).text()).toContain('bad_verification_code');
        await expect(signIn.done).rejects.toThrow(/bad_verification_code: The code passed/);
    });

    it('refuses a token that expires with nothing to refresh it', async () => {
        const { provider } = fakeGitHub({ expires_in: 28800 });
        const signIn = startSignIn(provider, { clientId: 'gh', clientSecret: 'gh-secret' });
        await fetch(signIn.url);
        await expect(signIn.done).rejects.toThrow(/expires and no refresh token/);
    });
});

/** A free port, for a provider that wants a fixed one. */
const freePort = async () => {
    const probe = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() });
    const { port } = probe;
    await probe.stop(true);
    return port;
};

/**
 * A Slack-like provider: user scopes in `user_scope`, comma-separated; the user token under
 * `authed_user`; errors as 200 with `ok: false`; and `auth.test` (a POST) says who it is.
 */
const fakeSlack = async () => {
    const challenges = new Map<string, string>();
    const forms: Array<Record<string, string>> = [];
    let refreshes = 0;
    const server = Bun.serve({
        port: 0,
        fetch: async (request) => {
            const url = new URL(request.url);
            if (url.pathname === '/oauth/v2/authorize') {
                if (url.searchParams.has('scope'))
                    return new Response('Desktop redirects may not request bot scopes', {
                        status: 400,
                    });
                return authorize(url, challenges);
            }
            if (url.pathname === '/api/oauth.v2.access') {
                const form = Object.fromEntries(new URLSearchParams(await request.text()));
                forms.push(form);
                if (form.grant_type === 'refresh_token') {
                    if (form.refresh_token === 'xoxe-gone')
                        return Response.json({ ok: false, error: 'invalid_refresh_token' });
                    refreshes++;
                    return Response.json({
                        ok: true,
                        access_token: `xoxe.xoxp-r${refreshes}`,
                        token_type: 'user',
                        refresh_token: `xoxe-r${refreshes}`,
                        expires_in: 43200,
                    });
                }
                if (!verified(challenges, form))
                    return Response.json({ ok: false, error: 'invalid_code_verifier' });
                return Response.json({
                    ok: true,
                    app_id: 'A1',
                    team: { id: 'T1', name: 'Acme' },
                    authed_user: {
                        id: 'U1',
                        scope: 'chat:write,im:history',
                        access_token: 'xoxe.xoxp-1',
                        token_type: 'user',
                        refresh_token: 'xoxe-1',
                        expires_in: 43200,
                    },
                });
            }
            if (url.pathname === '/api/auth.test') {
                if (
                    request.method !== 'POST' ||
                    request.headers.get('authorization') !== 'Bearer xoxe.xoxp-1'
                )
                    return Response.json({ ok: false, error: 'not_authed' });
                return Response.json({ ok: true, user: 'ann', team: 'Acme', user_id: 'U1' });
            }
            return new Response('no', { status: 404 });
        },
    });
    stop.push(() => void server.stop(true));
    const port = await freePort();
    const provider = defineProvider({
        name: 'slack',
        title: 'Slack',
        authorize: `${server.url.origin}/oauth/v2/authorize`,
        token: `${server.url.origin}/api/oauth.v2.access`,
        scopeParam: 'user_scope',
        scopeSeparator: ',',
        tokenPath: 'authed_user',
        loopback: 'localhost',
        port,
        identity: {
            url: `${server.url.origin}/api/auth.test`,
            method: 'POST',
            address: ['{user} ({team})'],
        },
    })(['chat:write', 'im:history']);
    return { provider, forms, port };
};

describe('a Slack-like provider', () => {
    it('signs in for user scopes at the fixed port, and reads the user token where Slack puts it', async () => {
        const { provider, forms, port } = await fakeSlack();
        const signIn = startSignIn(provider, { clientId: 'sl' });
        stop.push(signIn.cancel);
        expect(new URL(signIn.url).searchParams.get('redirect_uri')).toBe(
            `http://localhost:${port}/`,
        );
        expect(await (await fetch(signIn.url)).text()).toContain('As ann (Acme).');
        const tokens = await signIn.done;
        expect(tokens).toMatchObject({
            accessToken: 'xoxe.xoxp-1',
            refreshToken: 'xoxe-1',
            scopes: ['chat:write', 'im:history'],
            address: 'ann (Acme)',
        });
        expect(tokens.expiresAt).toBeGreaterThan(Date.now() + 43_000_000);
        // PKCE instead of a secret.
        expect(forms[0]?.client_secret).toBeUndefined();

        const renewed = await refresh(provider, { clientId: 'sl' }, 'xoxe-1', []);
        expect(renewed).toMatchObject({ accessToken: 'xoxe.xoxp-r1', refreshToken: 'xoxe-r1' });
        // Slack's refusal is a 200 with ok: false; an expired refresh token means signing in again.
        await expect(refresh(provider, { clientId: 'sl' }, 'xoxe-gone', [])).rejects.toBeInstanceOf(
            SignInNeeded,
        );
    });

    it('reports a refusal Slack answers with 200 and ok: false', async () => {
        const { provider } = await fakeSlack();
        const signIn = startSignIn(provider, { clientId: 'sl' });
        const back = new URL(signIn.url).searchParams.get('redirect_uri')!;
        const state = new URL(signIn.url).searchParams.get('state')!;
        // A code that wasn't for this verifier.
        await fetch(`${back}?code=forged&state=${state}`);
        await expect(signIn.done).rejects.toThrow(/invalid_code_verifier/);
    });
});

describe('signing in', () => {
    it('sends the browser to the provider and back to this machine, and trades the code with PKCE', async () => {
        const { provider, forms } = fakeProvider();
        const signIn = startSignIn(provider, { clientId: 'client-1', clientSecret: 'shh' });
        stop.push(signIn.cancel);
        const url = new URL(signIn.url);
        expect(url.searchParams.get('scope')).toBe('openid email mail');
        expect(url.searchParams.get('code_challenge_method')).toBe('S256');
        expect(url.searchParams.get('access_type')).toBe('offline');
        expect(url.searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);

        // What the browser does: follow the provider's redirect back to sedge's page.
        const page = await fetch(signIn.url);
        expect(await page.text()).toContain('As me@home.test');
        expect(await signIn.done).toMatchObject({
            accessToken: 'access-1',
            refreshToken: 'refresh-1',
            address: 'me@home.test',
            scopes: ['openid', 'email', 'mail'],
        });
        expect(forms[0]).toMatchObject({
            grant_type: 'authorization_code',
            client_id: 'client-1',
            redirect_uri: url.searchParams.get('redirect_uri'),
        });
    });

    it('ignores a return that isn’t from this sign-in, and reports a refusal', async () => {
        const { provider } = fakeProvider();
        const signIn = startSignIn(provider, { clientId: 'client-1', clientSecret: 'shh' });
        const back = new URL(signIn.url).searchParams.get('redirect_uri')!;
        expect(await (await fetch(`${back}?code=x&state=forged`)).text()).toContain(
            'wasn’t this sign-in',
        );
        const state = new URL(signIn.url).searchParams.get('state')!;
        await fetch(`${back}?error=access_denied&error_description=No+thanks&state=${state}`);
        await expect(signIn.done).rejects.toBeInstanceOf(SignInNeeded);
        await expect(signIn.done).rejects.toThrow(/access_denied: No thanks/);
    });
});

describe('refreshing', () => {
    it('gets a new token, passes on a rotated refresh token, and says when the sign-in no longer holds', async () => {
        const { provider, forms } = fakeProvider({ rotate: true });
        const tokens = await refresh(
            { ...provider, scopeOnRefresh: true },
            { clientId: 'client-1' },
            'refresh-1',
            ['mail'],
        );
        expect(tokens).toMatchObject({ accessToken: 'access-r1', refreshToken: 'refresh-r1' });
        expect(tokens.expiresAt).toBeGreaterThan(Date.now() + 50_000);
        expect(forms.at(-1)).toMatchObject({
            grant_type: 'refresh_token',
            refresh_token: 'refresh-1',
            scope: 'mail',
        });
        await refresh(provider, { clientId: 'client-1' }, 'refresh-1', ['mail']);
        expect(forms.at(-1)?.scope).toBeUndefined();
        await expect(
            refresh(provider, { clientId: 'client-1' }, 'revoked', []),
        ).rejects.toBeInstanceOf(SignInNeeded);
    });
});
