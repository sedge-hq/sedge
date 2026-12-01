// The providers sedge has built in, as @sedge-hq/oauth defines them (packages/oauth/src/providers.ts),
// offered in the Add account sheet even when nothing installed uses them yet. Copied, not imported:
// that module brings the kit along, which the app can't type-check. test/builtin-providers.test.ts
// fails when the two differ.
import type { Provider } from './oauth-words';

export const BUILT_IN: Provider[] = [
    {
        name: 'google',
        title: 'Google',
        authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
        token: 'https://oauth2.googleapis.com/token',
        scopes: ['openid', 'email'],
        params: {
            access_type: 'offline',
            prompt: 'consent',
        },
        loopback: '127.0.0.1',
        help: 'In the Google Cloud console (console.cloud.google.com): make a project, enable the APIs the kind uses (the Gmail API for mail, the Calendar API for calendars), set up the OAuth consent screen with yourself as a user and publish it ("In production", or refresh tokens last only 7 days), then Credentials → Create credentials → OAuth client ID → Desktop app. Give sedge its client ID and client secret.',
    },
    {
        name: 'microsoft',
        title: 'Microsoft',
        authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
        token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
        scopes: ['openid', 'email', 'offline_access'],
        params: {
            prompt: 'select_account',
        },
        loopback: 'localhost',
        scopeOnRefresh: true,
        help: 'In the Microsoft Entra admin center (entra.microsoft.com): App registrations → New registration, for accounts in any organization and personal Microsoft accounts; under Authentication add the "Mobile and desktop applications" platform with the redirect URI http://localhost and allow public client flows. Give sedge its Application (client) ID; it needs no secret.',
    },
    {
        name: 'github',
        title: 'GitHub',
        authorize: 'https://github.com/login/oauth/authorize',
        token: 'https://github.com/login/oauth/access_token',
        loopback: '127.0.0.1',
        identity: {
            url: 'https://api.github.com/user',
            address: ['{login}'],
        },
        help: 'On GitHub: Settings → Developer settings → OAuth Apps → New OAuth App (github.com/settings/applications/new). Any homepage URL will do; set the Authorization callback URL to http://127.0.0.1/ (sedge comes back on another port, which GitHub allows for loopback addresses). Leave Device Flow off. Register it, then Generate a new client secret. Give sedge the client ID and the client secret: GitHub wants the secret even with PKCE.',
        scopes: [],
    },
    {
        name: 'slack',
        title: 'Slack',
        authorize: 'https://slack.com/oauth/v2/authorize',
        token: 'https://slack.com/api/oauth.v2.access',
        scopeParam: 'user_scope',
        scopeSeparator: ',',
        tokenPath: 'authed_user',
        loopback: 'localhost',
        port: 53682,
        identity: {
            url: 'https://slack.com/api/auth.test',
            method: 'POST',
            address: ['{user} ({team})', '{user}'],
        },
        help: 'At api.slack.com/apps: Create New App → From scratch. Under OAuth & Permissions, add the redirect URL http://localhost:53682/ and turn on PKCE (it can’t be turned off again), and add the user token scopes sedge asks for (not bot scopes: Slack gives apps that sign in on a computer user tokens only, so sedge reads and posts as you). Install it to your workspace. Give sedge the client ID from Basic Information, and no secret.',
        scopes: [],
    },
];
