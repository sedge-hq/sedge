import { describe, expect, it } from 'vitest';
import {
    accountAccess,
    accountRequest,
    mergeProviders,
    newAccountName,
} from '../src/builtin-providers';

const git = {
    name: 'github',
    title: 'GitHub',
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    scopes: [],
    clientId: 'public-app',
};
describe('the providers the Add account sheet offers', () => {
    it('shows the registered sign-in even with no connectors and adds only the installed scopes', () => {
        const builtin = [git];
        const before = mergeProviders(builtin, []);
        expect(before[0]?.provider.clientId).toBe('public-app');
        const after = mergeProviders(
            builtin,
            ['github', 'github-ci'].map((name) => ({
                name,
                summary: 'GitHub',
                fields: [{ account: [{ ...git, scopes: ['repo'] }] }],
            })),
        );
        expect(after).toHaveLength(1);
        expect(after[0]?.provider.scopes).toEqual(['repo']);
        expect(after[0]?.usedBy).toEqual(['GitHub notifications']);
        expect(before[0]?.provider.scopes).toEqual([]);
    });
    it('starts with basic sign-in, keeps permissions on renewal and only adds the chosen feature', () => {
        const base = { ...git, scopes: [] };
        const [offer] = mergeProviders(
            [base],
            ['repo', 'notifications'].map((scope) => ({
                name: scope,
                summary: 'GitHub',
                fields: [{ account: [{ ...base, scopes: [scope] }] }],
            })),
        );
        const repos = offer!.features!.find((f) => f.scopes.includes('repo'))!;
        const basic = accountRequest(offer!, []);
        expect(basic.provider.scopes).toEqual([]);
        expect(basic.for).toBeUndefined();
        expect(accountRequest(offer!, [repos.key])).toMatchObject({
            provider: { scopes: ['repo'] },
            for: ['repo'],
        });
        expect(accountRequest(offer!, [], { scopes: ['notifications'] }).provider.scopes).toEqual([
            'notifications',
        ]);
        expect(
            accountRequest(offer!, [repos.key], { scopes: ['notifications'] }).provider.scopes,
        ).toEqual(['notifications', 'repo']);
    });

    it('offers Mail on a fresh install but requests it only when chosen', () => {
        const google = {
            name: 'google',
            title: 'Google',
            authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
            token: 'https://oauth2.googleapis.com/token',
            scopes: ['openid', 'email'],
            googleExchange: 'shared' as const,
        };
        const [offer] = mergeProviders([google], []);
        expect(offer?.features?.map((f) => f.title)).toEqual(['Mail']);
        expect(accountRequest(offer!, [])).toMatchObject({
            useGoogleExchange: 'shared',
            provider: { scopes: google.scopes },
        });
        const selected = [offer!.features![0]!.key];
        const mail = accountRequest(offer!, selected);
        expect(mail).toMatchObject({
            useGoogleExchange: 'shared',
            provider: { scopes: [...google.scopes, 'https://mail.google.com/'] },
        });
        expect(
            accountRequest(offer!, [], { scopes: mail.provider.scopes, googleExchange: 'shared' }),
        ).toMatchObject({
            useGoogleExchange: 'shared',
            provider: { scopes: mail.provider.scopes },
        });
        expect(
            accountRequest(offer!, selected, { scopes: google.scopes }).useGoogleExchange,
        ).toBeUndefined();
        expect(
            accountRequest(offer!, selected, { scopes: ['calendar'], googleExchange: 'shared' })
                .useGoogleExchange,
        ).toBeUndefined();
        const [installed] = mergeProviders(
            [google],
            ['email', 'mailbox'].map((name) => ({
                name,
                summary: 'Mail',
                fields: [{ account: [mail.provider] }],
            })),
        );
        expect(installed?.features).toHaveLength(1);
        expect(accountRequest(installed!, selected)).toMatchObject({
            useGoogleExchange: 'shared',
            provider: { scopes: mail.provider.scopes },
        });
    });

    it('keeps Gmail, existing personal accounts and third-party sign-in out of the identity exchange', () => {
        const google = {
            name: 'google',
            title: 'Google',
            authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
            token: 'https://oauth2.googleapis.com/token',
            scopes: ['openid', 'email'],
            googleExchange: 'testing' as const,
        };
        const [offer] = mergeProviders(
            [google],
            ['email', 'mailbox'].map((name) => ({
                name,
                summary: 'Mail',
                fields: [
                    {
                        account: [
                            { ...google, scopes: [...google.scopes, 'https://mail.google.com/'] },
                        ],
                    },
                ],
            })),
        );
        expect(offer?.features).toHaveLength(1);
        const before = accountRequest(offer!, []);
        expect(before.useGoogleExchange).toBe('testing');
        expect(before.provider.scopes).toEqual(['openid', 'email']);
        expect(
            accountRequest(offer!, [], { scopes: google.scopes }).useGoogleExchange,
        ).toBeUndefined();
        const mail = accountRequest(offer!, [offer!.features![0]!.key]);
        expect(mail.useGoogleExchange).toBeUndefined();
        expect(mail.provider).not.toHaveProperty('googleExchange');
        const review = { ...offer!, basic: { ...google, googleExchange: 'review' as const } };
        const mailFeatures = [offer!.features![0]!.key];
        expect(accountRequest(review, []).useGoogleExchange).toBeUndefined();
        expect(accountRequest(review, mailFeatures).useGoogleExchange).toBe('review');
        expect(
            accountRequest(review, mailFeatures, { scopes: google.scopes }).useGoogleExchange,
        ).toBeUndefined();
        expect(
            accountRequest(review, mailFeatures, {
                scopes: google.scopes,
                googleExchange: 'testing',
            }).useGoogleExchange,
        ).toBeUndefined();
        const field = { account: [mail.provider] };
        expect(accountAccess({ provider: 'google', scopes: before.provider.scopes }, field)).toBe(
            'missing',
        );
        expect(accountAccess({ provider: 'google', scopes: mail.provider.scopes }, field)).toBe(
            'ready',
        );
        expect(accountAccess({ provider: 'other', scopes: mail.provider.scopes }, field)).toBe(
            'other',
        );
        expect(mail.for).toEqual(['email', 'mailbox']);
        expect(mail.provider.scopes).toContain('https://mail.google.com/');
    });

    it('keeps a custom service on its own registration and offers a free name', () => {
        const own = {
            ...git,
            authorize: 'https://example.test/login',
            token: 'https://example.test/token',
            clientId: 'own',
        };
        const [result] = mergeProviders(
            [git],
            [{ name: 'example', summary: 'Custom service', fields: [{ account: [own] }] }],
        );
        expect(result?.provider.clientId).toBe('own');
        expect(newAccountName('GitHub', [{ name: 'github' }, { name: 'github-2' }])).toBe(
            'github-3',
        );
        expect(newAccountName('Some App', [])).toBe('some-app');
    });
});
