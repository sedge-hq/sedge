import type { Provider } from '@sedge-hq/kit';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import {
    defineProvider,
    google,
    microsoft,
    refresh,
    SCOPES,
    SignInNeeded,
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
