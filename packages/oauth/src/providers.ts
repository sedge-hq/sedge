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

/** Scopes kinds commonly ask for. */
export const SCOPES = {
    gmail: 'https://mail.google.com/',
    googleCalendar: 'https://www.googleapis.com/auth/calendar.readonly',
    outlookImap: 'https://outlook.office.com/IMAP.AccessAsUser.All',
    outlookSmtp: 'https://outlook.office.com/SMTP.Send',
} as const;
