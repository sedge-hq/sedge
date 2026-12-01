import { describe, expect, it } from 'vitest';
import { customProvider, endpointProblem, featureOf, permissionPoints } from '../src/oauth-words';

const form = {
    name: 'dropbox',
    title: 'Dropbox',
    authorize: 'https://www.dropbox.com/oauth2/authorize',
    token: 'https://api.dropboxapi.com/oauth2/token',
    scopes: 'files.content.read, account_info.read',
    pkce: true,
    loopback: '127.0.0.1' as const,
    params: [
        { key: 'token_access_type', value: 'offline' },
        { key: '', value: 'ignored' },
    ],
};

describe('what the account screens say', () => {
    it('names what uses a provider as people know it, never the kind', () => {
        expect(featureOf('mailbox', 'new mail in your mailbox')).toBe('Mail');
        expect(featureOf('google-calendar', 'events on your calendars')).toBe('Calendar');
        expect(featureOf('github', 'notifications from GitHub')).toBe('GitHub notifications');
    });

    it('lists permissions as short points, the address first and staying signed in last', () => {
        expect(permissionPoints(['https://mail.google.com/', 'openid', 'email'])).toBe(
            'See your email address · Read, send and organise Gmail · Stay signed in',
        );
    });
});

describe('a custom OAuth service', () => {
    it('becomes the provider the daemon signs in with', () => {
        const result = customProvider(form);
        expect(result).toEqual({
            provider: {
                name: 'dropbox',
                title: 'Dropbox',
                authorize: form.authorize,
                token: form.token,
                scopes: ['files.content.read', 'account_info.read'],
                pkce: true,
                loopback: '127.0.0.1',
                params: { token_access_type: 'offline' },
            },
        });
    });

    it('refuses plain http anywhere but this machine', () => {
        expect(endpointProblem('http://example.com/token', 'token URL')).toMatch(/https/);
        expect(endpointProblem('http://localhost:8080/token', 'token URL')).toBeNull();
        expect(endpointProblem('http://127.0.0.1/authorize', 'authorize URL')).toBeNull();
        expect(customProvider({ ...form, token: 'http://evil.example/token' })).toEqual({
            problem: 'The token URL must use https (http only for localhost).',
        });
    });

    it('needs a name that can name the account’s provider', () => {
        expect(customProvider({ ...form, name: 'My Service' })).toHaveProperty('problem');
    });
});
