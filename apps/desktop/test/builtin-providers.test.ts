import { describe, expect, it } from 'vitest';
import { mergeProviders, newAccountName } from '../src/builtin-providers';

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
