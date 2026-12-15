import { loadConfig, sedgePaths } from '@sedge-hq/core';
import { github, google, microsoft } from '@sedge-hq/oauth';
import { makeAccounts, builtInAccounts, signInProvider } from './accounts';
import { openSecretStore } from './secrets';
import { StoresLive } from '@sedge-hq/db';
import type { Host } from '@sedge-hq/kit/effect';
import { Effect, Layer, ManagedRuntime } from 'effect';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Connections } from './connections';
import { WorkerWake } from './runtime';
import { ApprovalWatch } from './approval-answers';
import { Settings } from './settings';
import { State } from './state';

const secretStore = process.env.SEDGE_SECRET_STORE;
beforeAll(() => {
    // Never the real keychain in a test.
    process.env.SEDGE_SECRET_STORE = 'file';
});
afterAll(() => {
    if (secretStore === undefined) delete process.env.SEDGE_SECRET_STORE;
    else process.env.SEDGE_SECRET_STORE = secretStore;
});

describe.each([{ service: microsoft, key: 'SEDGE_MICROSOFT_CLIENT_ID', host: 'localhost' }])(
    'desktop sign-in with $key',
    ({ service, key, host }) => {
        it('uses the public registration with PKCE and a local browser redirect', async () => {
            vi.stubEnv(key, 'desktop-client');
            const paths = sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-public-')));
            const accounts = makeAccounts(paths, await openSecretStore(paths), async () => {});
            const provider = service(['test-scope']);
            try {
                expect(builtInAccounts().find((p) => p.name === provider.name)?.clientId).toBe(
                    'desktop-client',
                );
                expect(
                    signInProvider({ ...provider, token: 'https://example.test/token' }).clientId,
                ).toBeUndefined();
                expect(signInProvider({ ...provider, pkce: false }).clientId).toBeUndefined();
                expect(signInProvider({ ...provider, clientId: 'own-id' }).clientId).toBe('own-id');
                const { url, id } = await accounts.start({
                    name: 'work',
                    provider: {
                        ...provider,
                        params: { redirect_uri: 'https://example.test/redirect' },
                    },
                });
                try {
                    const query = new URL(url).searchParams;
                    expect(query.get('client_id')).toBe('desktop-client');
                    expect(query.has('client_secret')).toBe(false);
                    expect(query.get('code_challenge_method')).toBe('S256');
                    expect(query.get('code_challenge')).toBeTruthy();
                    expect(query.get('scope')?.split(' ')).toContain('test-scope');
                    expect(new URL(query.get('redirect_uri')!).hostname).toBe(host);
                } finally {
                    accounts.cancel(id);
                }
            } finally {
                vi.unstubAllEnvs();
            }
        });
    },
);

describe('the optional Google exchange', () => {
    it.each([
        ['shared', false],
        ['shared', true],
        ['testing', false],
        ['review', true],
    ] as const)(
        'pins the chosen %s route (Mail %s) and renews from a reopened home',
        async (mode, withMail) => {
            vi.stubEnv('SEDGE_GOOGLE_EXCHANGE', mode === 'shared' ? undefined : mode);
            const mail = 'https://mail.google.com/';
            const extras = withMail ? [mail] : [];
            const real = fetch;
            const sent: string[] = [];
            const id = 'test.apps.googleusercontent.com';
            const base = 'https://auth.sedge.sh/v1/google/';
            const paths = sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-shared-google-')));
            const secrets = await openSecretStore(paths);
            const open = () => makeAccounts(paths, secrets, async () => {});
            let challenge = '';
            vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
                if (
                    init.redirect !== 'error' ||
                    new Headers(init.headers).get('x-sedge-exchange') !== '1' ||
                    new Headers(init.headers).get('x-sedge-google-access') !==
                        (mode === 'shared' ? (withMail ? 'mail' : 'identity') : null) ||
                    new Headers(init.headers).get('x-sedge-google-review') !==
                        (mode === 'review' ? 'mail' : null)
                )
                    throw new Error('Unmarked request');
                sent.push(input);
                if (input === base + 'client')
                    return Response.json({ client_id: id, scopes: ['openid', 'email', ...extras] });
                const body = init.body as URLSearchParams;
                if (
                    input !== base + 'token' ||
                    body.has('client_secret') ||
                    body.get('client_id') !== id
                )
                    throw new Error('Unexpected destination or credential');
                if (
                    body.get('grant_type') === 'authorization_code' &&
                    body.get('code') === 'once' &&
                    createHash('sha256')
                        .update(body.get('code_verifier') ?? '')
                        .digest('base64url') === challenge
                )
                    return Response.json({
                        access_token: 'initial',
                        refresh_token: 'renew-me',
                        expires_in: 3600,
                        scope: [
                            'openid',
                            'https://www.googleapis.com/auth/userinfo.email',
                            ...extras,
                        ].join(' '),
                        id_token:
                            'x.' +
                            Buffer.from('{"email":"user@example.com"}').toString('base64url') +
                            '.x',
                    });
                if (
                    body.get('grant_type') === 'refresh_token' &&
                    body.get('refresh_token') === 'renew-me'
                )
                    return Response.json({ access_token: 'renewed', expires_in: 3600 });
                throw new Error('Missing proof or token');
            });
            try {
                const accounts = open();
                const provider = signInProvider(google(extras));
                expect(builtInAccounts().find((p) => p.name === 'google')).toMatchObject({
                    googleExchange: mode,
                    scopes: ['openid', 'email'],
                });
                const options = { name: 'home', provider, useGoogleExchange: mode } as const;
                expect(provider.googleExchange).toBe(mode);
                expect(
                    signInProvider(google(['https://www.googleapis.com/auth/drive']))
                        .googleExchange,
                ).toBeUndefined();
                await expect(accounts.start({ name: 'home', provider })).rejects.toThrow(
                    /No client ID/,
                );
                for (const change of [
                    { provider: { ...provider, token: 'https://other.example' } },
                    { provider: { ...provider, pkce: false } },
                    {
                        provider: google(
                            mode === 'shared' ? ['profile'] : mode === 'review' ? [] : [mail],
                        ),
                    },
                    {
                        useGoogleExchange:
                            mode === 'testing' ? ('review' as const) : ('testing' as const),
                    },
                    { clientId: 'own', clientSecret: 'personal' },
                ])
                    await expect(accounts.start({ ...options, ...change })).rejects.toThrow(
                        /eligible/,
                    );
                expect(sent).toEqual([]);
                const flow = await accounts.start({
                    ...options,
                    provider: { ...provider, params: { redirect_uri: 'https://other.example' } },
                });
                const url = new URL(flow.url);
                expect(url.origin).toBe('https://accounts.google.com');
                expect(url.searchParams.get('scope')).toBe(
                    ['openid', 'email', ...extras].join(' '),
                );
                expect(url.searchParams.get('client_id')).toBe(id);
                expect(url.searchParams.get('code_challenge_method')).toBe('S256');
                challenge = url.searchParams.get('code_challenge')!;
                const callback = new URL(url.searchParams.get('redirect_uri')!);
                expect(callback.hostname).toBe('127.0.0.1');
                callback.searchParams.set('state', url.searchParams.get('state')!);
                callback.searchParams.set('code', 'once');
                expect(await (await real(callback)).text()).toContain('Signed in');
                const { entry } = await accounts.finish(flow.id);
                expect(entry).toMatchObject({ address: 'user@example.com', googleExchange: mode });
                expect(JSON.stringify(await loadConfig(paths))).not.toMatch(
                    /renew-me|initial|code_verifier/,
                );
                expect(await open().accessToken('home', ['email'])).toBe('renewed');
                expect(sent).toEqual([base + 'client', base + 'token', base + 'token']);
                await expect(open().start({ name: 'other', provider })).rejects.toThrow(
                    /No client ID/,
                );
                vi.stubEnv('SEDGE_GOOGLE_EXCHANGE', '');
                await expect(open().accessToken('home', ['email'])).rejects.toThrow(/unavailable/);
                expect(sent).toHaveLength(3);
            } finally {
                vi.unstubAllGlobals();
                vi.unstubAllEnvs();
            }
        },
    );
});

describe('a shared GitHub registration', () => {
    it('only offers the public client ID on the built-in GitHub service, never a lookalike', () => {
        vi.stubEnv('SEDGE_GOOGLE_EXCHANGE', '');
        vi.stubEnv('SEDGE_MICROSOFT_CLIENT_ID', '');
        vi.stubEnv('SEDGE_GITHUB_CLIENT_ID', 'public-app');
        try {
            expect(
                builtInAccounts()
                    .filter((p) => p.clientId)
                    .map((p) => p.name),
            ).toEqual(['github']);
            expect(
                signInProvider({ ...github(), token: 'https://other.example/token' }).clientId,
            ).toBeUndefined();
            expect(signInProvider({ ...github(), clientId: 'private-registration' }).clientId).toBe(
                'private-registration',
            );
        } finally {
            vi.unstubAllEnvs();
        }
    });
    it('keeps GitHub signals on the same valid token when GitHub rotates a device grant', async () => {
        vi.stubEnv('SEDGE_GITHUB_CLIENT_ID', 'public-app');
        const paths = sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-rotate-device-')));
        const store = await openSecretStore(paths);
        const open = () => makeAccounts(paths, store, async () => {});
        // Each successful refresh invalidates BOTH previous tokens, including any
        // access token cached by a signal that asked for a different subset.
        let generation = 0;
        vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
            if (input === 'https://github.com/login/device/code')
                return Response.json({
                    interval: 1,
                    expires_in: 60,
                    device_code: 'pending',
                    user_code: 'ABCD-1234',
                });
            if (input === 'https://api.github.com/user') return Response.json({ login: 'garden' });
            if (input !== 'https://github.com/login/oauth/access_token')
                throw new Error('Unexpected request');
            const form = init.body as URLSearchParams;
            if (form.has('client_secret') || form.get('client_id') !== 'public-app')
                return Response.json({ error: 'incorrect_client_credentials' });
            if (form.get('grant_type') === 'refresh_token') {
                if (form.get('refresh_token') !== 'rotate-' + generation)
                    return Response.json({ error: 'bad_refresh_token' });
                generation++;
            }
            return Response.json({
                access_token: 'current-' + generation,
                refresh_token: 'rotate-' + generation,
                expires_in: 28800,
                scope: 'repo,read:org',
            });
        });
        try {
            const signingIn = open();
            const flow = await signingIn.start({
                name: 'work',
                provider: github(['repo', 'read:org']),
            });
            await signingIn.finish(flow.id);
            const session = open();
            const [repo, org] = await Promise.all([
                session.accessToken('work', ['repo']),
                session.accessToken('work', ['read:org']),
            ]);
            expect(repo).toBe('current-' + generation);
            expect(org).toBe(repo);
            await session.refused('work');
            const next = await session.accessToken('work', ['repo']);
            expect(next).not.toBe(repo);
            expect(await session.accessToken('work', ['read:org'])).toBe(next);
            expect(await open().accessToken('work', ['repo'])).not.toBe(next);
            await expect(session.accessToken('work', ['admin:org'])).rejects.toThrow(
                /wasn't given/,
            );
            expect(JSON.stringify(await loadConfig(paths))).not.toMatch(
                /current-|rotate-|ABCD-1234/,
            );
        } finally {
            vi.unstubAllGlobals();
            vi.unstubAllEnvs();
        }
    });

    it('signs in without developer credentials and keeps codes and tokens out of the config', async () => {
        vi.stubEnv('SEDGE_GITHUB_CLIENT_ID', 'public-app');
        const sent: Record<string, string>[] = [];
        vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
            sent.push(
                Object.fromEntries(
                    init.body instanceof URLSearchParams
                        ? init.body
                        : new URLSearchParams(typeof init.body === 'string' ? init.body : ''),
                ),
            );
            if (input === 'https://github.com/login/device/code')
                return Response.json({
                    interval: 1,
                    expires_in: 60,
                    device_code: 'only-in-daemon',
                    user_code: 'ABCD-1234',
                });
            if (input === 'https://github.com/login/oauth/access_token')
                return Response.json({ access_token: 'private-token', scope: 'repo' });
            if (input === 'https://api.github.com/user') return Response.json({ login: 'garden' });
            throw new Error('Unexpected sign-in request');
        });
        try {
            const paths = sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-device-')));
            const accounts = makeAccounts(paths, await openSecretStore(paths), async () => {});
            const flow = await accounts.start({
                name: 'work',
                provider: github(['repo', 'read:org']),
            });
            expect(flow).toMatchObject({
                userCode: 'ABCD-1234',
                url: 'https://github.com/login/device',
            });
            expect(JSON.stringify(flow)).not.toContain('only-in-daemon');
            const { entry } = await accounts.finish(flow.id);
            expect(entry).toMatchObject({
                address: 'garden',
                provider: 'github',
                clientId: 'public-app',
                scopes: ['repo'],
            });
            expect(sent[0]?.client_id).toBe('public-app');
            expect(sent.some((request) => 'client_secret' in request)).toBe(false);
            expect(JSON.stringify(await loadConfig(paths))).not.toMatch(
                /private-token|only-in-daemon|ABCD-1234/,
            );
            const reopened = makeAccounts(paths, await openSecretStore(paths), async () => {});
            const alternate = {
                ...github(),
                identity: { url: 'https://example.test/identity', address: ['{login}'] },
            };
            await expect(reopened.start({ name: 'work', provider: alternate })).rejects.toThrow(
                /sign-in service for this account changed/,
            );
            await expect(reopened.start({ name: 'second', provider: alternate })).rejects.toThrow(
                /No client ID/,
            );
            expect(await reopened.accessToken('work', ['repo'])).toBe('private-token');
            await expect(reopened.accessToken('work', ['read:org'])).rejects.toThrow(
                /wasn't given/,
            );
        } finally {
            vi.unstubAllGlobals();
            vi.unstubAllEnvs();
        }
    });
});

/** A fake OAuth provider: sign-in sends the browser straight back; refreshes rotate the refresh token. */
const fakeProvider = () => {
    const challenges = new Map<string, string>();
    const refreshes: Array<Record<string, string>> = [];
    let revoked = false;
    const server = Bun.serve({
        port: 0,
        fetch: async (request) => {
            const url = new URL(request.url);
            if (url.pathname === '/authorize') {
                const q = url.searchParams;
                challenges.set('code-1', q.get('code_challenge') ?? '');
                const back = new URL(q.get('redirect_uri')!);
                back.searchParams.set('code', 'code-1');
                back.searchParams.set('state', q.get('state')!);
                return Response.redirect(back.toString(), 302);
            }
            const form = Object.fromEntries(new URLSearchParams(await request.text()));
            if (form.grant_type === 'authorization_code') {
                const challenge = createHash('sha256')
                    .update(form.code_verifier ?? '')
                    .digest('base64url');
                if (challenges.get(form.code ?? '') !== challenge)
                    return Response.json({ error: 'invalid_grant' }, { status: 400 });
                return Response.json({
                    access_token: 'access-1',
                    refresh_token: 'refresh-1',
                    expires_in: 3600,
                    id_token: `e30.${Buffer.from(JSON.stringify({ email: 'me@home.test' })).toString('base64url')}.x`,
                });
            }
            if (revoked)
                return Response.json(
                    { error: 'invalid_grant', error_description: 'revoked' },
                    { status: 400 },
                );
            refreshes.push(form);
            // Short-lived, so every request refreshes; each refresh hands out a new refresh token.
            return Response.json({
                access_token: `access-r${refreshes.length}`,
                refresh_token: `refresh-r${refreshes.length}`,
                expires_in: 60,
            });
        },
    });
    const provider = {
        name: 'fake',
        title: 'Fake',
        authorize: `${server.url.origin}/authorize`,
        token: `${server.url.origin}/token`,
        scopes: ['openid', 'mail'],
    };
    return { server, provider, refreshes, revoke: () => (revoked = true) };
};

/** A signal kind that signs in: it leaves its host and settings where the test can reach them. */
const kindWith = (provider: object) => `
export default {
    sedge: 1,
    kind: 'signal',
    name: 'signer',
    summary: 'A signal that signs in',
    fields: [{ name: 'login', description: 'An account', secret: false, optional: false, account: [${JSON.stringify(provider)}] }],
    check: () => undefined,
    start: (settings, host) => {
        (globalThis.__signers ??= {})[settings.id] = { host, settings };
        return { stop: async () => { delete globalThis.__signers[settings.id]; } };
    },
};
`;
const signer = (id: string) =>
    (
        globalThis as unknown as {
            __signers?: Record<string, { host: Host; settings: Record<string, unknown> }>;
        }
    ).__signers?.[id];

describe('accounts', () => {
    it('signing out also ends an unfinished sign-in for the same account', async () => {
        const fake = fakeProvider();
        const paths = sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-sign-out-')));
        const store = await openSecretStore(paths);
        const accounts = makeAccounts(paths, store, async () => {});
        const input = { name: 'garden', provider: fake.provider, clientId: 'example' };
        try {
            const first = await accounts.start(input);
            await fetch(first.url);
            await accounts.finish(first.id);
            const second = await accounts.start(input);
            // The browser has returned but the user has not finished sign-in yet.
            await fetch(second.url);
            await accounts.remove(input.name);
            await expect(accounts.finish(second.id)).rejects.toThrow(/waiting|cancel/i);
            expect((await accounts.all()).garden).toBeUndefined();
            expect(await store.get('account.garden')).toBeUndefined();
        } finally {
            await fake.server.stop(true);
        }
    });
    it('sign in once in the browser, keep the refresh token in the keychain, and give connections scoped, refreshed tokens', async () => {
        const fake = fakeProvider();
        const paths = sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-accounts-')));
        await mkdir(paths.workspace, { recursive: true });
        const runtime = ManagedRuntime.make(
            Connections.layer.pipe(
                Layer.provideMerge(State.layer),
                Layer.provideMerge(
                    Layer.mergeAll(
                        StoresLive(':memory:'),
                        WorkerWake.layer,
                        ApprovalWatch.layer,
                        Settings.layer(paths, {}),
                    ),
                ),
            ),
        );
        const use = <A, E>(f: (c: Connections['Service']) => Effect.Effect<A, E>) =>
            runtime.runPromise(Effect.flatMap(Connections, f));
        const attempt = <A, E>(f: (c: Connections['Service']) => Effect.Effect<A, E>) =>
            runtime
                .runPromise(Effect.flatMap(Connections, (c) => Effect.flip(f(c))))
                .then((e) => String((e as { message?: string }).message));
        try {
            await use((c) => c.addKind('signer', kindWith(fake.provider)));
            const connect = (name: string, login: string) =>
                use((c) =>
                    c.connect({
                        name,
                        kind: 'signer',
                        settings: { id: name, login },
                        secrets: {},
                        instruction: null,
                    }),
                );

            // Not before signing in, and not without a client ID while sedge has none of its own.
            expect(
                await attempt((c) =>
                    c.connect({
                        name: 'inbox',
                        kind: 'signer',
                        settings: { id: 'inbox', login: 'work' },
                        secrets: {},
                        instruction: null,
                    }),
                ),
            ).toMatch(/isn't signed in yet/);
            expect(
                await attempt((c) => c.startSignIn({ name: 'work', provider: fake.provider })),
            ).toMatch(/^No client ID for Fake/);

            // Closing the window while FinishSignIn is waiting cancels the actual
            // browser flow. No delayed redirect should sign the account in afterward.
            const abandoned = await use((c) =>
                c.startSignIn({ name: 'abandoned', provider: fake.provider, clientId: 'client-1' }),
            );
            const waiting = attempt((c) => c.finishSignIn(abandoned.id));
            await use((c) => c.cancelSignIn(abandoned.id));
            expect(await waiting).toMatch(/cancelled|No sign-in/);
            expect((await loadConfig(paths)).accounts?.abandoned).toBeUndefined();
            expect(await attempt((c) => c.finishSignIn(abandoned.id))).toMatch(/No sign-in/);

            const { id, url } = await use((c) =>
                c.startSignIn({
                    name: 'work',
                    provider: fake.provider,
                    clientId: 'client-1',
                    for: ['signer'],
                }),
            );
            // What the browser does.
            expect(await (await fetch(url)).text()).toContain('Signed in to sedge');
            const account = await use((c) => c.finishSignIn(id));
            expect(account).toMatchObject({
                name: 'work',
                provider: 'fake',
                address: 'me@home.test',
                scopes: ['openid', 'mail'],
                // What it was signed in for: its card says so, before anything uses it.
                for: ['signer'],
            });
            // The refresh token is in the keychain (a file here), not in the config.
            expect(await readFile(paths.config, 'utf8')).not.toContain('refresh-1');
            expect(await readFile(paths.secrets, 'utf8')).toContain('refresh-1');

            await connect('inbox', 'work');
            const { host, settings } = signer('inbox')!;
            expect(settings.login).toEqual({
                account: 'work',
                provider: 'fake',
                address: 'me@home.test',
            });
            // The sign-in's own token, while it's good.
            expect(await host.accessToken!('work', ['openid', 'mail'])).toBe('access-1');
            // A narrower token is refreshed for; the rotated refresh token is kept and used next.
            expect(await host.accessToken!('work', ['mail'])).toBe('access-r1');
            expect(await host.accessToken!('work', ['mail'])).toBe('access-r2');
            expect(fake.refreshes.map((f) => f.refresh_token)).toEqual(['refresh-1', 'refresh-r1']);
            expect(await readFile(paths.secrets, 'utf8')).toContain('refresh-r2');
            // Only what the kind declared, and only the accounts its settings name.
            await expect(host.accessToken!('work', ['calendar'])).rejects.toThrow(/may not use/);
            await expect(host.accessToken!('other', ['mail'])).rejects.toThrow(/may not use/);

            expect((await use((c) => c.accounts))[0]).toMatchObject({
                name: 'work',
                usedBy: ['inbox'],
            });
            expect(await attempt((c) => c.signOut('work'))).toMatch(/used by inbox/);

            // Revoked by the provider: the connection is told to sign in again, and so is the list.
            fake.revoke();
            await expect(host.accessToken!('work', ['mail'])).rejects.toThrow(
                /needs signing in again/,
            );
            expect((await use((c) => c.accounts))[0]?.problem).toMatch(/Fake signed it out/);

            await use((c) => c.disconnect('inbox'));
            await use((c) => c.signOut('work'));
            expect((await loadConfig(paths)).accounts).toEqual({});
            expect(await readFile(paths.secrets, 'utf8')).not.toContain('refresh-r2');
        } finally {
            await runtime.dispose();
            void fake.server.stop(true);
        }
    });

    it('keep a token that lasts in the keychain, name the account by its login, and lend it to kinds that take any account', async () => {
        // GitHub-like: no refresh token, no lifetime, comma-separated scopes, no ID token.
        const tokenCalls: Array<Record<string, string>> = [];
        const challenges = new Map<string, string>();
        const server = Bun.serve({
            port: 0,
            fetch: async (request) => {
                const url = new URL(request.url);
                if (url.pathname === '/authorize') {
                    challenges.set('code-1', url.searchParams.get('code_challenge') ?? '');
                    const back = new URL(url.searchParams.get('redirect_uri')!);
                    back.searchParams.set('code', 'code-1');
                    back.searchParams.set('state', url.searchParams.get('state')!);
                    return Response.redirect(back.toString(), 302);
                }
                if (url.pathname === '/user')
                    return request.headers.get('authorization') === 'Bearer gho-lasting'
                        ? Response.json({ login: 'octocat', email: null })
                        : new Response('no', { status: 401 });
                const form = Object.fromEntries(new URLSearchParams(await request.text()));
                tokenCalls.push(form);
                const challenge = createHash('sha256')
                    .update(form.code_verifier ?? '')
                    .digest('base64url');
                if (challenges.get(form.code ?? '') !== challenge || form.client_secret !== 'shh')
                    return Response.json({ error: 'bad_verification_code' });
                return Response.json({
                    access_token: 'gho-lasting',
                    token_type: 'bearer',
                    scope: 'repo,read:user',
                });
            },
        });
        const github = {
            name: 'github',
            title: 'GitHub',
            authorize: `${server.url.origin}/authorize`,
            token: `${server.url.origin}/token`,
            scopes: ['repo'],
            identity: { url: `${server.url.origin}/user`, address: ['{email}', '{login}'] },
        };
        const paths = sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-accounts-')));
        await mkdir(paths.workspace, { recursive: true });
        const runtime = ManagedRuntime.make(
            Connections.layer.pipe(
                Layer.provideMerge(State.layer),
                Layer.provideMerge(
                    Layer.mergeAll(
                        StoresLive(':memory:'),
                        WorkerWake.layer,
                        ApprovalWatch.layer,
                        Settings.layer(paths, {}),
                    ),
                ),
            ),
        );
        const use = <A, E>(f: (c: Connections['Service']) => Effect.Effect<A, E>) =>
            runtime.runPromise(Effect.flatMap(Connections, f));
        const attempt = <A, E>(f: (c: Connections['Service']) => Effect.Effect<A, E>) =>
            runtime
                .runPromise(Effect.flatMap(Connections, (c) => Effect.flip(f(c))))
                .then((e) => String((e as { message?: string }).message));
        // A kind that takes a token, or a GitHub account instead; and one that takes any account.
        const kind = (name: string, fields: Array<Record<string, unknown>>) => `
export default {
    sedge: 1,
    kind: 'signal',
    name: '${name}',
    summary: 'A signal that signs in',
    fields: ${JSON.stringify(fields)},
    check: () => undefined,
    start: (settings, host) => {
        (globalThis.__signers ??= {})[settings.id] = { host, settings };
        return { stop: async () => { delete globalThis.__signers[settings.id]; } };
    },
};
`;
        const connect = (name: string, kindName: string, settings: Record<string, unknown>) =>
            use((x) =>
                x.connect({
                    name,
                    kind: kindName,
                    settings: { id: name, ...settings },
                    secrets: {},
                    instruction: null,
                }),
            );
        try {
            await use((x) =>
                x.addKind(
                    'repos',
                    kind('repos', [
                        { name: 'token', description: 'A token', secret: true, optional: true },
                        {
                            name: 'login',
                            description: 'A GitHub account',
                            secret: false,
                            optional: true,
                            account: [github],
                            instead: 'token',
                        },
                    ]),
                ),
            );
            await use((x) =>
                x.addKind(
                    'poller',
                    kind('poller', [
                        {
                            name: 'login',
                            description: 'Any account',
                            secret: false,
                            optional: true,
                            account: [],
                            anyProvider: true,
                        },
                    ]),
                ),
            );

            const { id, url } = await use((x) =>
                x.startSignIn({
                    name: 'gh',
                    provider: github,
                    clientId: 'client-1',
                    clientSecret: 'shh',
                }),
            );
            expect(await (await fetch(url)).text()).toContain('As octocat.');
            expect(await use((x) => x.finishSignIn(id))).toMatchObject({
                name: 'gh',
                provider: 'github',
                address: 'octocat',
                scopes: ['repo'],
            });
            // The token itself is in the keychain, never in the config.
            expect(await readFile(paths.config, 'utf8')).not.toContain('gho-lasting');
            expect(await readFile(paths.secrets, 'utf8')).toContain('gho-lasting');

            // Neither the token nor the account, or both: refused, with what to give.
            expect(
                await attempt((x) =>
                    x.connect({
                        name: 'none',
                        kind: 'repos',
                        settings: { id: 'none' },
                        secrets: {},
                        instruction: null,
                    }),
                ),
            ).toMatch(/token or login \(an account to sign in with\) is needed/);
            expect(
                await attempt((x) =>
                    x.connect({
                        name: 'both',
                        kind: 'repos',
                        settings: { id: 'both', login: 'gh' },
                        secrets: { token: 'ghp-pasted' },
                        instruction: null,
                    }),
                ),
            ).toMatch(/either login \(an account\) or token, not both/);

            await connect('mine', 'repos', { login: 'gh' });
            const repos = signer('mine')!;
            // Days later, still the same token, and the token endpoint isn't asked again.
            expect(await repos.host.accessToken!('gh', ['repo'])).toBe('gho-lasting');
            expect(await repos.host.accessToken!('gh', ['repo'])).toBe('gho-lasting');
            expect(tokenCalls).toHaveLength(1);

            // A kind that takes any provider's account gets it, with the account's own scopes.
            await connect('api', 'poller', { login: 'gh' });
            const poller = signer('api')!;
            expect(poller.settings.login).toEqual({
                account: 'gh',
                provider: 'github',
                address: 'octocat',
            });
            expect(await poller.host.accessToken!('gh', [])).toBe('gho-lasting');
            await expect(poller.host.accessToken!('gh', ['admin:org'])).rejects.toThrow(
                /may not use/,
            );

            // GitHub refused it (revoked on github.com): sign in again, says every user of it.
            repos.host.tokenRefused!('gh');
            await Bun.sleep(20);
            await expect(repos.host.accessToken!('gh', ['repo'])).rejects.toThrow(
                /needs signing in again: GitHub refused its token/,
            );
            expect((await use((x) => x.accounts))[0]?.problem).toMatch(/refused its token/);
            // Signing in again (with the client it had, secret and all) fixes it.
            const again = await use((x) => x.startSignIn({ name: 'gh', provider: github }));
            await fetch(again.url);
            await use((x) => x.finishSignIn(again.id));
            expect((await use((x) => x.accounts))[0]?.problem).toBeUndefined();
            expect(await signer('mine')!.host.accessToken!('gh', ['repo'])).toBe('gho-lasting');
        } finally {
            await runtime.dispose();
            void server.stop(true);
        }
    });
});
