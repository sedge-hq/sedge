import { fauxProvider, type Models } from '@earendil-works/pi-ai';
import { createModels } from '@earendil-works/pi-ai/models';
import { describe, expect, it, vi } from 'vitest';
import { makeSignIns, modelProviders, type SignInStep } from './sign-in';

/**
 * Models with one provider that signs in the ways real ones do: an account sign-in that opens a
 * page and takes a pasted code (or its browser coming back), and an API key typed in.
 */
const setup = () => {
    const models = createModels();
    const faux = fauxProvider({ tokensPerSecond: 1000 });
    const browserCameBack: { done?: () => void } = {};
    models.setProvider({
        ...faux.provider,
        id: 'acme',
        name: 'Acme AI',
        auth: {
            oauth: {
                name: 'Acme (Pro plan)',
                isSubscription: true,
                loginLabel: 'Sign in with Acme',
                login: async (interaction) => {
                    interaction.notify({
                        type: 'auth_url',
                        url: 'https://acme.test/authorize?x=1',
                    });
                    // The pasted code races the browser coming back, as pi's own flows do.
                    const pasted = new AbortController();
                    const code = await Promise.race([
                        interaction.prompt({
                            type: 'manual_code',
                            message: 'Paste the code',
                            signal: pasted.signal,
                        }),
                        new Promise<string>((resolve) => {
                            browserCameBack.done = () => resolve('from-browser');
                        }),
                    ]);
                    pasted.abort();
                    interaction.notify({ type: 'progress', message: 'Signing in…' });
                    return {
                        type: 'oauth',
                        access: `token-${code}`,
                        refresh: 'r',
                        expires: Date.now() + 3_600_000,
                    };
                },
                refresh: async (credential) => credential,
                toAuth: async (credential) => ({ apiKey: credential.access }),
            },
            apiKey: {
                name: 'Acme API key',
                login: async (interaction) => ({
                    type: 'api_key',
                    key: await interaction.prompt({ type: 'secret', message: 'Acme API key' }),
                }),
                resolve: async ({ credential }) =>
                    credential?.key
                        ? { auth: { apiKey: credential.key }, source: 'stored credential' }
                        : process.env.ACME_TEST_KEY
                          ? { auth: { apiKey: process.env.ACME_TEST_KEY }, source: 'ACME_TEST_KEY' }
                          : undefined,
            },
        },
    });
    return { models: models as unknown as Models, browserCameBack };
};

/** Collects a sign-in's steps, and answers questions as they come. */
const steps = (answer?: (step: Extract<SignInStep, { _tag: 'Ask' }>) => void) => {
    const seen: Array<SignInStep> = [];
    return {
        seen,
        onStep: (step: SignInStep) => {
            seen.push(step);
            if (step._tag === 'Ask') queueMicrotask(() => answer?.(step));
        },
    };
};

describe('signing in to model providers', () => {
    it('lists providers with their sign-in methods, and whether you are signed in', async () => {
        const { models } = setup();
        const [acme] = (await modelProviders(models)).filter((p) => p.id === 'acme');
        expect(acme).toEqual({
            id: 'acme',
            name: 'Acme AI',
            methods: [
                {
                    type: 'oauth',
                    name: 'Acme (Pro plan)',
                    label: 'Sign in with Acme',
                    subscription: true,
                },
                { type: 'api_key', name: 'Acme API key' },
            ],
            models: expect.any(Number),
        });
    });

    it('signs in with a pasted code, and the provider shows as signed in', async () => {
        const { models } = setup();
        const signIns = makeSignIns();
        const { seen, onStep } = steps((ask) => signIns.answer(ask.id, 'code-42'));
        const done = await signIns.start(models, 'acme', 'oauth', onStep, {
            signal: new AbortController().signal,
        });
        expect(done.type).toBe('oauth');
        expect(seen.map((step) => step._tag)).toEqual(['Notify', 'Ask', 'Notify']);
        expect(seen[0]).toEqual({
            _tag: 'Notify',
            event: { type: 'auth_url', url: 'https://acme.test/authorize?x=1' },
        });
        expect(seen[1]).toMatchObject({
            _tag: 'Ask',
            prompt: { type: 'manual_code', message: 'Paste the code' },
        });
        expect((await models.getAuth('acme'))?.auth.apiKey).toBe('token-code-42');
        const [acme] = (await modelProviders(models)).filter((p) => p.id === 'acme');
        // No source: it's a login of yours, which the app can sign out of.
        expect(acme?.signedIn).toEqual({ type: 'oauth' });
    });

    it('withdraws the code question when the browser comes back first', async () => {
        const { models, browserCameBack } = setup();
        const signIns = makeSignIns();
        let asked = '';
        const { seen, onStep } = steps((ask) => {
            asked = ask.id;
            browserCameBack.done?.();
        });
        await signIns.start(models, 'acme', 'oauth', onStep, {
            signal: new AbortController().signal,
        });
        expect(seen).toContainEqual({ _tag: 'Withdraw', id: asked });
        // Answering it now does nothing: it's gone.
        expect(signIns.answer(asked, 'late')).toBe(false);
        expect((await models.getAuth('acme'))?.auth.apiKey).toBe('token-from-browser');
    });

    it('takes an API key, and signing out forgets it', async () => {
        const { models } = setup();
        const signIns = makeSignIns();
        const { seen, onStep } = steps((ask) => signIns.answer(ask.id, 'sk-test-1'));
        const done = await signIns.start(models, 'acme', 'api_key', onStep, {
            signal: new AbortController().signal,
        });
        expect(done).toEqual({ type: 'api_key' });
        expect(seen[0]).toMatchObject({ _tag: 'Ask', prompt: { type: 'secret' } });
        await models.logout('acme');
        expect(await models.getAuth('acme')).toBeUndefined();
    });

    it('says which key from the environment it uses: that one can’t be signed out of', async () => {
        vi.stubEnv('ACME_TEST_KEY', 'sk-env');
        const { models } = setup();
        const [acme] = (await modelProviders(models)).filter((p) => p.id === 'acme');
        vi.unstubAllEnvs();
        expect(acme?.signedIn).toEqual({ type: 'api_key', source: 'ACME_TEST_KEY' });
    });

    it('ends without signing in when you cancel a question or close the sign-in', async () => {
        const { models } = setup();
        const signIns = makeSignIns();
        const declined = steps((ask) => signIns.cancel(ask.id));
        await expect(
            signIns.start(models, 'acme', 'api_key', declined.onStep, {
                signal: new AbortController().signal,
            }),
        ).rejects.toThrow();

        const closed = new AbortController();
        const left = steps(() => closed.abort());
        await expect(
            signIns.start(models, 'acme', 'oauth', left.onStep, { signal: closed.signal }),
        ).rejects.toThrow();
        expect(await models.getAuth('acme')).toBeUndefined();
    });

    it("refuses a provider pi doesn't know, or a method it doesn't have", async () => {
        const { models } = setup();
        const signIns = makeSignIns();
        const signal = new AbortController().signal;
        await expect(signIns.start(models, 'nope', 'oauth', () => {}, { signal })).rejects.toThrow(
            /doesn't know a provider "nope"/,
        );
        models.getProvider('acme')!.auth.oauth = undefined;
        await expect(signIns.start(models, 'acme', 'oauth', () => {}, { signal })).rejects.toThrow(
            /no account sign-in/,
        );
    });
});
