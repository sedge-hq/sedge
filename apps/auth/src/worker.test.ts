import { afterEach, describe, expect, it, vi } from 'vitest';
import { informationPages } from './information';
import worker from './worker';

const endpoint = 'https://auth.sedge.sh/v1/google/';
const env = {
    GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
    GOOGLE_CLIENT_SECRET: 'server-only',
    GOOGLE_TESTER: 'user@example.test',
    LIMIT: { limit: async () => ({ success: true }) },
};
const headers = { 'cf-connecting-ip': '192.0.2.23', 'x-sedge-exchange': '1' };
const authorization = {
    grant_type: 'authorization_code',
    client_id: env.GOOGLE_CLIENT_ID,
    code: 'code',
    code_verifier: 'a'.repeat(64),
    redirect_uri: 'http://127.0.0.1:51423/',
};
const renewal = {
    grant_type: 'refresh_token',
    client_id: env.GOOGLE_CLIENT_ID,
    refresh_token: 'for-renewal',
};
const request = (
    form: Record<string, string> = authorization,
    extra = {},
    target = endpoint + 'token',
) => {
    const body = new URLSearchParams(form).toString();
    return new Request(target, {
        method: 'POST',
        headers: {
            ...headers,
            'content-type': 'application/x-www-form-urlencoded',
            'content-length': String(body.length),
            ...extra,
        },
        body,
    });
};
const identity = (email: string, verified = true, audience = env.GOOGLE_CLIENT_ID) =>
    'id.' +
    btoa(
        JSON.stringify({
            iss: 'https://accounts.google.com',
            aud: audience,
            email,
            email_verified: verified,
        }),
    ).replaceAll('=', '') +
    '.test';
const tokens = {
    access_token: 'expires',
    refresh_token: 'for-renewal',
    expires_in: 3599,
    scope: 'openid https://www.googleapis.com/auth/userinfo.email',
    id_token: identity(env.GOOGLE_TESTER),
};

afterEach(() => vi.unstubAllGlobals());
describe('shared Google sign-in', () => {
    it.each([
        ['identity', 'testing', false],
        ['mail', 'testing', true],
        ['mail', 'production', false],
    ] as const)(
        'accepts a verified second account for %s with the %s Mail project',
        async (access, project, useTest) => {
            const config = {
                ...env,
                GOOGLE_REVIEW_CLIENT_ID: 'production.apps.googleusercontent.com',
                GOOGLE_REVIEW_CLIENT_SECRET: 'production-secret',
                GOOGLE_MAIL_PROJECT: project,
            };
            const id = useTest ? config.GOOGLE_CLIENT_ID : config.GOOGLE_REVIEW_CLIENT_ID;
            const marker = { 'x-sedge-google-access': access };
            const mail = 'https://mail.google.com/';
            const expected = ['openid', 'email', ...(access === 'mail' ? [mail] : [])];
            const discovery = await worker.fetch(
                new Request(endpoint + 'client', {
                    headers: { ...headers, ...marker },
                }),
                config,
            );
            expect(await discovery.json()).toEqual({ client_id: id, scopes: expected });
            const upstream = vi.fn(async () =>
                Response.json({
                    ...tokens,
                    scope: expected.join(' '),
                    id_token: identity('second@example.test', true, id),
                }),
            );
            vi.stubGlobal('fetch', upstream);
            for (const form of [authorization, renewal]) {
                const reply = await worker.fetch(
                    request({ ...form, client_id: id }, marker),
                    config,
                );
                expect(reply.status).toBe(200);
                const body = await reply.text();
                expect(body).toContain('expires');
                expect(body).not.toContain('secret');
                const other = {
                    ...form,
                    client_id: useTest ? config.GOOGLE_REVIEW_CLIENT_ID : env.GOOGLE_CLIENT_ID,
                };
                expect((await worker.fetch(request(other, marker), config)).ok).toBe(false);
                for (const invalid of [
                    { id_token: identity('second@example.test', false, id) },
                    { id_token: identity('second@example.test', true, 'other') },
                    { id_token: identity('', true, id) },
                    { scope: access === 'mail' ? 'openid email' : 'openid email ' + mail },
                    { scope: expected.join(' ') + ' profile' },
                ]) {
                    upstream.mockResolvedValueOnce(
                        Response.json({
                            ...tokens,
                            scope: expected.join(' '),
                            id_token: identity('second@example.test', true, id),
                            ...invalid,
                        }),
                    );
                    const blocked = await worker.fetch(
                        request({ ...form, client_id: id }, marker),
                        config,
                    );
                    expect(blocked.status).toBe(403);
                    expect(await blocked.text()).not.toContain('expires');
                }
            }
        },
    );
    it('renews existing Mail accounts with the grant’s original client after switching projects', async () => {
        const config = {
            ...env,
            GOOGLE_REVIEW_CLIENT_ID: 'production.apps.googleusercontent.com',
            GOOGLE_REVIEW_CLIENT_SECRET: 'production-secret',
            GOOGLE_MAIL_PROJECT: 'production' as const,
        };
        const marker = { 'x-sedge-google-access': 'mail' };
        const upstream = vi.fn(async (_url: string, init: RequestInit) => {
            const data = init.body;
            if (!(data instanceof URLSearchParams)) throw new Error('Missing Google renewal form');
            expect(data.get('client_id')).toBe(env.GOOGLE_CLIENT_ID);
            expect(data.get('client_secret')).toBe(env.GOOGLE_CLIENT_SECRET);
            return Response.json({ ...tokens, scope: tokens.scope + ' https://mail.google.com/' });
        });
        vi.stubGlobal('fetch', upstream);
        expect((await worker.fetch(request(authorization, marker), config)).status).toBe(400);
        expect(
            (await worker.fetch(request(renewal, { 'x-sedge-google-access': 'identity' }), config))
                .status,
        ).toBe(400);
        expect((await worker.fetch(request(renewal, marker), config)).status).toBe(200);
        expect(upstream).toHaveBeenCalledTimes(1);
    });

    it('fails closed when the registration is missing or the route is ambiguous', async () => {
        const upstream = vi.fn();
        vi.stubGlobal('fetch', upstream);
        for (const marker of [
            { 'x-sedge-google-access': 'identity' },
            { 'x-sedge-google-access': 'mail' },
            { 'x-sedge-google-access': 'drive' },
            { 'x-sedge-google-access': 'identity', 'x-sedge-google-review': 'mail' },
        ])
            expect((await worker.fetch(request(authorization, marker), env)).ok).toBe(false);
        expect(upstream).not.toHaveBeenCalled();
    });
    it('keeps the Gmail demo off by default and separate from identity sign-in, including renewal', async () => {
        const review = {
            ...env,
            GOOGLE_REVIEWER: 'review@example.test',
            GOOGLE_REVIEW_CLIENT_ID: 'review.apps.googleusercontent.com',
            GOOGLE_REVIEW_CLIENT_SECRET: 'for demonstration',
        };
        const mail = 'https://mail.google.com/';
        const marker = { 'x-sedge-google-review': 'mail' };
        const id = review.GOOGLE_REVIEW_CLIENT_ID;
        const form = { ...authorization, client_id: id };
        const upstream = vi.fn();
        vi.stubGlobal('fetch', upstream);
        for (const blocked of [
            env,
            { ...review, GOOGLE_REVIEWER: '' },
            { ...review, GOOGLE_REVIEW_CLIENT_ID: env.GOOGLE_CLIENT_ID },
        ]) {
            expect((await worker.fetch(request(form, marker), blocked)).status).toBe(403);
        }
        expect((await worker.fetch(request(form), review)).status).toBe(400);
        expect((await worker.fetch(request(authorization, marker), review)).status).toBe(400);
        expect(upstream).not.toHaveBeenCalled();
        const allowed = {
            ...tokens,
            scope: tokens.scope + ' ' + mail,
            id_token: identity(review.GOOGLE_REVIEWER, true, id),
        };
        for (const denied of [
            { ...allowed, scope: tokens.scope },
            { ...allowed, scope: allowed.scope + ' https://www.googleapis.com/auth/drive' },
            { ...allowed, id_token: identity(env.GOOGLE_TESTER, true, id) },
            { ...allowed, id_token: identity(review.GOOGLE_REVIEWER) },
        ]) {
            upstream.mockResolvedValueOnce(Response.json(denied));
            const refusal = await worker.fetch(request(form, marker), review);
            expect(refusal.status).toBe(403);
            expect(await refusal.text()).not.toContain(denied.access_token);
        }
        for (const grant of [form, { ...renewal, client_id: id }]) {
            upstream.mockResolvedValueOnce(Response.json(allowed));
            const result = await worker.fetch(request(grant, marker), review);
            expect(result.status).toBe(200);
            expect(
                (upstream.mock.lastCall?.[1].body as URLSearchParams | undefined)?.get(
                    'client_secret',
                ),
            ).toBe(review.GOOGLE_REVIEW_CLIENT_SECRET);
            expect(await result.text()).not.toContain(review.GOOGLE_REVIEW_CLIENT_SECRET);
        }
    });

    it('lists every available service and keeps each access summary on its own page', async () => {
        const pages = informationPages([
            {
                id: 'notes',
                name: 'Notes',
                summary: 'Read notes',
                access: 'Only selected notebooks',
                exchange: 'Notes sign-in',
            },
            {
                id: 'tasks',
                name: 'Tasks',
                summary: 'Read tasks',
                access: 'Only selected projects',
                exchange: 'Tasks sign-in',
            },
        ]);
        const home = await pages.get('/')!('GET').text();
        for (const slug of ['notes', 'tasks']) expect(home).toContain(`href="/${slug}"`);
        expect(home).not.toContain('Google');
        const detail = await pages.get('/tasks')!('GET').text();
        expect(detail).toContain('Only selected projects');
        expect(detail).not.toContain('notebooks');
    });
    it('explains access at the root without a sign-in form, tracking, or any registration data', async () => {
        const upstream = vi.fn();
        vi.stubGlobal('fetch', upstream);
        const home = new URL('/', endpoint);
        const page = await worker.fetch(
            new Request(home, { headers: { 'sec-fetch-site': 'none' } }),
            env,
        );
        expect(page.status).toBe(200);
        expect(page.headers.get('content-type')).toContain('text/html');
        expect(page.headers.get('content-security-policy')).toContain("default-src 'none'");
        expect(page.headers.has('set-cookie')).toBe(false);
        expect(page.headers.get('cache-control')).toContain('no-transform');
        const html = await page.text();
        expect(html).toContain('href="/google"');
        expect(html).toContain('Sign in from Sedge');
        expect(html).not.toContain('Google sign-in');
        const info = await worker.fetch(new Request(new URL('/google', home)), env);
        expect(info.status).toBe(200);
        const details = await info.text();
        expect(details).toContain('href="/"');
        expect(details).toContain('Basic sign-in');
        expect(details).toContain('permanently delete');
        expect(html + details).not.toMatch(/by invitation/i);
        expect(html).toContain('without saving them here');
        expect(html).not.toMatch(/<script|<form|<iframe|<input|\ssrc=/i);
        for (const value of [env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, env.GOOGLE_TESTER])
            expect(html).not.toContain(value);
        const head = await worker.fetch(new Request(home, { method: 'HEAD' }), env);
        expect(head.status).toBe(200);
        expect(await head.text()).toBe('');
        for (const path of ['/?code=private', '/v1/google/token', '/v1/google/client']) {
            const response = await worker.fetch(new Request(new URL(path, home)), env);
            expect(response.ok).toBe(false);
            expect(await response.text()).not.toContain('private');
        }
        expect((await worker.fetch(new Request(home, { method: 'POST' }), env)).ok).toBe(false);
        expect(upstream).not.toHaveBeenCalled();
    });
    it('does not forward requests to unknown providers or mix the public and app paths', async () => {
        const upstream = vi.fn();
        vi.stubGlobal('fetch', upstream);
        for (const path of [
            '/v1/new/token',
            '/v1/google/other',
            '/google',
            '/google/token',
            '/v1/constructor/token',
        ]) {
            const result = await worker.fetch(
                request(renewal, {}, new URL(path, endpoint).href),
                env,
            );
            expect(result.status).toBe(404);
            expect(await result.text()).not.toContain(renewal.refresh_token);
        }
        expect(upstream).not.toHaveBeenCalled();
    });
    it('discovers only the public ID and supported access, without saving a response', async () => {
        const response = await worker.fetch(new Request(endpoint + 'client', { headers }), env);
        expect(await response.json()).toEqual({
            client_id: env.GOOGLE_CLIENT_ID,
            scopes: ['openid', 'email'],
        });
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(response.headers.has('access-control-allow-origin')).toBe(false);
    });

    it('exchanges a local code and a renewal token only at Google and returns only token fields', async () => {
        const upstream = vi.fn(async () =>
            Response.json({
                ...tokens,
                debug: 'never copy',
                client_secret: env.GOOGLE_CLIENT_SECRET,
            }),
        );
        vi.stubGlobal('fetch', upstream);
        for (const fields of [authorization, renewal]) {
            const reply = await worker.fetch(request(fields), env);
            expect(await reply.json()).toEqual(tokens);
            expect(reply.headers.get('cache-control')).toBe('no-store');
            expect(upstream).toHaveBeenLastCalledWith(
                'https://oauth2.googleapis.com/token',
                expect.objectContaining({ method: 'POST', redirect: 'error' }),
            );
            const args = vi.mocked(fetch).mock.lastCall![1]!;
            if (!(args.body instanceof URLSearchParams))
                throw new Error('Expected the form sent to Google');
            expect(Object.fromEntries(args.body)).toEqual({
                ...fields,
                client_secret: env.GOOGLE_CLIENT_SECRET,
            });
            expect(new Headers(args.headers).has('cf-connecting-ip')).toBe(false);
        }
    });
    it('allows renewal without replacing a refresh token when Google does not rotate it', async () => {
        const fresh = { ...tokens, refresh_token: undefined };
        vi.stubGlobal('fetch', async () => Response.json(fresh));
        expect(await (await worker.fetch(request(renewal), env)).json()).toEqual({ ...fresh });
        expect((await worker.fetch(request(), env)).status).toBe(502);
    });

    it('keeps the legacy test route on its original account for both grants, even if Google allows new users', async () => {
        for (const id_token of [
            undefined,
            identity('someone@else.test'),
            identity(env.GOOGLE_TESTER, false),
            'invalid',
        ]) {
            vi.stubGlobal('fetch', async () => Response.json({ ...tokens, id_token }));
            for (const form of [authorization, renewal]) {
                const response = await worker.fetch(request(form), env);
                expect(response.ok).toBe(false);
                expect(await response.text()).not.toContain('expires');
            }
        }
    });
    it('blocks unintended destinations, extra inputs, non-app requests and over-limit calls before touching Google', async () => {
        const upstream = vi.fn();
        vi.stubGlobal('fetch', upstream);
        for (const bad of [
            request({ ...authorization, redirect_uri: 'http://localhost:51423/' }),
            request({ ...authorization, redirect_uri: 'http://127.0.0.1:51423@elsewhere.test/' }),
            request({ ...authorization, redirect_uri: 'http://127.0.0.1:65536/' }),
            request({ ...authorization, code_verifier: 'short' }),
            request({ ...authorization, client_id: 'another-client' }),
            request({ ...renewal, scope: 'https://mail.google.com/' }),
            request({ ...renewal, client_secret: 'own-client' }),
            request({ ...renewal, grant_type: 'client_credentials' }),
            request({ ...renewal, refresh_token: '' }),
            request(authorization, { origin: 'https://sedge.sh' }),
            request(authorization, { 'x-sedge-exchange': '' }),
            request(authorization, { 'content-length': '10000' }),
            request(authorization, {}, endpoint + 'token?client=app'),
            request(authorization, {}, 'https://example.test/v1/google/token'),
        ])
            expect((await worker.fetch(bad, env)).status).toBeGreaterThanOrEqual(400);
        expect((await worker.fetch(request(), { ...env, GOOGLE_CLIENT_SECRET: '' })).status).toBe(
            503,
        );
        expect(
            (
                await worker.fetch(request(), {
                    ...env,
                    LIMIT: { limit: async () => ({ success: false }) },
                })
            ).status,
        ).toBe(429);
        expect(upstream).not.toHaveBeenCalled();
    });
    it('withholds tokens if the identity-only client got broader or unreported access', async () => {
        for (const scope of [
            undefined,
            'openid',
            'email',
            'openid email https://mail.google.com/',
            'openid email other',
        ]) {
            vi.stubGlobal('fetch', async () => Response.json({ ...tokens, scope }));
            for (const form of [authorization, renewal]) {
                const reply = await worker.fetch(request(form), env);
                expect(reply.status).toBe(403);
                expect(await reply.json()).toEqual({ error: 'invalid_scope' });
            }
        }
    });
    it('distinguishes revocation from outages without reflecting diagnostic data', async () => {
        for (const [error, expected] of [
            ['invalid_grant', 'invalid_grant'],
            ['invalid_client', 'exchange_failed'],
        ] as const) {
            vi.stubGlobal('fetch', async () =>
                Response.json(
                    { error, error_description: 'contains a code', ...tokens },
                    { status: 400 },
                ),
            );
            const reply = await worker.fetch(request(), env);
            expect(await reply.json()).toEqual({ error: expected });
        }
        vi.stubGlobal('fetch', async () => {
            throw new Error('secret');
        });
        const reply = await worker.fetch(request(), env);
        expect(await reply.json()).toEqual({ error: 'unavailable' });
    });
});
