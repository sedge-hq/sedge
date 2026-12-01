import { loadConfig, sedgePaths } from '@sedge-hq/core';
import { StoresLive } from '@sedge-hq/db';
import type { Host } from '@sedge-hq/kit/effect';
import { Effect, Layer, ManagedRuntime } from 'effect';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

            const { id, url } = await use((c) =>
                c.startSignIn({ name: 'work', provider: fake.provider, clientId: 'client-1' }),
            );
            // What the browser does.
            expect(await (await fetch(url)).text()).toContain('Signed in to sedge');
            const account = await use((c) => c.finishSignIn(id));
            expect(account).toMatchObject({
                name: 'work',
                provider: 'fake',
                address: 'me@home.test',
                scopes: ['openid', 'mail'],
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
});
