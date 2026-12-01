import type { Provider } from '@sedge-hq/kit';

/** A provider, without the scopes a kind adds. */
export type ProviderSpec = Omit<Provider, 'scopes'> & { readonly scopes?: ReadonlyArray<string> };

/**
 * A provider as a function of the scopes a kind needs: `google(['https://mail.google.com/'])` is
 * Google, asking for mail on top of its own sign-in scopes. Use it for any OAuth 2 service with an
 * authorization-code flow: endpoints, extra sign-in parameters, PKCE, the redirect host, when to
 * refresh, how long a token lasts when it doesn't say, and whether a refresh repeats the scopes.
 */
export const defineProvider =
    (spec: ProviderSpec) =>
    (scopes: ReadonlyArray<string> = []): Provider => ({
        ...spec,
        scopes: [...new Set([...(spec.scopes ?? []), ...scopes])],
    });

/**
 * Google: Gmail, Calendar, Drive. A “Desktop app” client ID from your Google Cloud project works
 * until sedge has one of its own.
 */
export const google = defineProvider({
    name: 'google',
    title: 'Google',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scopes: ['openid', 'email'],
    // A refresh token comes only with offline access, and only when consent is asked again.
    params: { access_type: 'offline', prompt: 'consent' },
    loopback: '127.0.0.1',
    help: 'In the Google Cloud console (console.cloud.google.com): make a project, enable the APIs the kind uses (the Gmail API for mail, the Calendar API for calendars), set up the OAuth consent screen with yourself as a user and publish it ("In production", or refresh tokens last only 7 days), then Credentials → Create credentials → OAuth client ID → Desktop app. Give sedge its client ID and client secret.',
});

/**
 * Microsoft: Outlook.com, Microsoft 365 (Exchange Online), and Microsoft Graph. An app
 * registration in Microsoft Entra works until sedge has one of its own.
 */
export const microsoft = defineProvider({
    name: 'microsoft',
    title: 'Microsoft',
    authorize: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    scopes: ['openid', 'email', 'offline_access'],
    params: { prompt: 'select_account' },
    loopback: 'localhost',
    // A Microsoft token is for one API: refreshing with the scopes gets one for the API asked for.
    scopeOnRefresh: true,
    help: 'In the Microsoft Entra admin center (entra.microsoft.com): App registrations → New registration, for accounts in any organization and personal Microsoft accounts; under Authentication add the "Mobile and desktop applications" platform with the redirect URI http://localhost and allow public client flows. Give sedge its Application (client) ID; it needs no secret.',
});

/**
 * GitHub, with an OAuth app of your own. Its tokens don't expire and come without a refresh token
 * (unless the app opts into expiring ones), so sedge keeps the token itself in the keychain. There's
 * no ID token: the account's address is its login, from the API.
 */
export const github = defineProvider({
    name: 'github',
    title: 'GitHub',
    authorize: 'https://github.com/login/oauth/authorize',
    token: 'https://github.com/login/oauth/access_token',
    // GitHub's docs: use the loopback IP, not localhost; the port may differ from the registered one.
    loopback: '127.0.0.1',
    identity: { url: 'https://api.github.com/user', address: ['{login}'] },
    help: 'On GitHub: Settings → Developer settings → OAuth Apps → New OAuth App (github.com/settings/applications/new). Any homepage URL will do; set the Authorization callback URL to http://127.0.0.1/ (sedge comes back on another port, which GitHub allows for loopback addresses). Leave Device Flow off. Register it, then Generate a new client secret. Give sedge the client ID and the client secret: GitHub wants the secret even with PKCE.',
});

/**
 * Slack, as you: a user token, not a bot. An app on a computer signs in to Slack with PKCE and a
 * `localhost` address, and Slack lets such apps ask only for user scopes, so what uses the account
 * reads and posts as the person who signed in. Socket Mode still needs the app-level token from
 * the app's settings.
 */
export const slack = defineProvider({
    name: 'slack',
    title: 'Slack',
    authorize: 'https://slack.com/oauth/v2/authorize',
    token: 'https://slack.com/api/oauth.v2.access',
    scopeParam: 'user_scope',
    scopeSeparator: ',',
    tokenPath: 'authed_user',
    // Slack takes http only for localhost (with PKCE on), and matches the port: one fixed port.
    loopback: 'localhost',
    port: 53682,
    identity: {
        url: 'https://slack.com/api/auth.test',
        method: 'POST',
        address: ['{user} ({team})', '{user}'],
    },
    help: 'At api.slack.com/apps: Create New App → From scratch. Under OAuth & Permissions, add the redirect URL http://localhost:53682/ and turn on PKCE (it can’t be turned off again), and add the user token scopes sedge asks for (not bot scopes: Slack gives apps that sign in on a computer user tokens only, so sedge reads and posts as you). Install it to your workspace. Give sedge the client ID from Basic Information, and no secret.',
});

/** Scopes kinds commonly ask for. */
export const SCOPES = {
    gmail: 'https://mail.google.com/',
    googleCalendar: 'https://www.googleapis.com/auth/calendar.readonly',
    outlookImap: 'https://outlook.office.com/IMAP.AccessAsUser.All',
    outlookSmtp: 'https://outlook.office.com/SMTP.Send',
    /** Public and private repositories: code, issues, pull requests, Actions runs. */
    githubRepo: 'repo',
    /** Your notifications. */
    githubNotifications: 'notifications',
    /** Your profile. */
    githubReadUser: 'read:user',
    /** Slack (user scopes): post as you. */
    slackChatWrite: 'chat:write',
    /** Slack: your direct messages, including the one with yourself. */
    slackImHistory: 'im:history',
    /** Slack: public channels you're in. */
    slackChannelsHistory: 'channels:history',
    /** Slack: files shared with you. */
    slackFilesRead: 'files:read',
    /** Slack: upload files as you. */
    slackFilesWrite: 'files:write',
    /** Slack: people in the workspace. */
    slackUsersRead: 'users:read',
} as const;
