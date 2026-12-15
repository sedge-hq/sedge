import {
    GOOGLE_EXCHANGE_TITLE,
    GOOGLE_EXCHANGE_NOTICE,
    GOOGLE_EXCHANGE_ACCESS,
    GMAIL_NOTICE,
    GOOGLE_REVIEW_ACCESS,
    GOOGLE_REVIEW_NOTICE,
    permissionPoints,
} from '@sedge-hq/core';
import { confirmChange } from './chat-permissions';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import type { AccountInfo, KindInfo, ProviderInfo } from '@sedge-hq/protocol';
import { Effect } from 'effect';
import { Type } from 'typebox';
import type { Daemon } from './client';
import { askSecret } from './secret-dialog';

type WithDaemon = <A, E>(use: (daemon: Daemon['Service']) => Effect.Effect<A, E>) => Promise<A>;

/** A tool's answer; `failed` marks one that didn't do what it was asked, so the chat shows ✗. */
const text = (value: string, failed = false) => ({
    content: [{ type: 'text' as const, text: value }],
    details: undefined,
    ...(failed ? { isError: true } : {}),
});

/**
 * Why a sign-in needs the user's own app registration, and what to register: for the model to help
 * them make one (and call sign_in again) rather than read it as the user saying no.
 */
export const needsClientId = (
    provider: Pick<ProviderInfo, 'title' | 'help' | 'loopback' | 'port' | 'scopes'>,
    why: string,
) =>
    [
        `Not signed in: ${provider.title} needs a client ID from the user's own app registration with it (sedge has no registration of its own there yet), and ${why}.`,
        provider.help ??
            `Register an app with ${provider.title} (a desktop or native app if it asks, with the authorization-code flow) that may ${provider.scopes.join(', ') || 'what sign-in needs'}.`,
        `Its redirect URI: http://${provider.loopback ?? '127.0.0.1'}${provider.port ? `:${provider.port}` : ''}/${provider.port ? '' : ' (sedge comes back on a free port, which services allow on a loopback address)'}.`,
        'Help the user make one if they want to, then call sign_in again: they are asked for the client ID (and a secret, if it has one) in a field, never in the chat.',
    ].join(' ');

const message = (error: unknown) =>
    error && typeof error === 'object' && 'message' in error
        ? String(error.message)
        : String(error);

/** Opens a page in the default browser; false when there's no way to here. */
export const openBrowser = (url: string) => {
    const command =
        process.platform === 'darwin'
            ? ['open', url]
            : process.platform === 'win32'
              ? ['rundll32', 'url.dll,FileProtocolHandler', url]
              : ['xdg-open', url];
    try {
        Bun.spawn(command, { stdout: 'ignore', stderr: 'ignore' }).unref();
        return true;
    } catch {
        return false;
    }
};

/**
 * The provider to sign in with, as the given kinds (or every installed kind that takes it) need
 * it: its endpoints, and the scopes they ask for together.
 */
export const providerFor = (
    kinds: ReadonlyArray<KindInfo>,
    provider: string,
    forKinds?: ReadonlyArray<string>,
): { readonly provider: ProviderInfo; readonly kinds: ReadonlyArray<string> } | undefined => {
    const matches = kinds.flatMap((kind) =>
        !forKinds || forKinds.includes(kind.name)
            ? kind.fields.flatMap((field) =>
                  (field.account ?? [])
                      .filter((p) => p.name === provider)
                      .map((p) => ({ kind: kind.name, provider: p })),
              )
            : [],
    );
    const first = matches[0];
    if (
        !first ||
        matches.some(
            ({ provider: p }) =>
                p.authorize !== first.provider.authorize ||
                p.token !== first.provider.token ||
                p.clientId !== first.provider.clientId ||
                p.identity?.url !== first.provider.identity?.url,
        )
    )
        return undefined;
    return {
        provider: {
            ...first.provider,
            scopes: [...new Set(matches.flatMap((m) => m.provider.scopes))],
        },
        kinds: [...new Set(matches.map((m) => m.kind))],
    };
};

const describeAccount = (account: AccountInfo) =>
    `- ${account.name}: ${account.title}${account.address ? ` (${account.address})` : ''} · ${permissionPoints(account.scopes, account.provider)}${account.googleExchange ? ' · sign-in and renewal via auth.sedge.sh' : ''} · used by ${account.usedBy.join(', ') || 'nothing yet'}${account.problem ? `; ${account.problem}` : ''}`;

/**
 * Accounts in the TUI: signing in to Google, Microsoft and other OAuth providers. The browser does
 * the signing in; the daemon keeps the refresh token in the keychain, and the conversation never
 * sees a token. One account serves every connection that names it.
 */
export const registerAccountTools = (pi: ExtensionAPI, withDaemon: WithDaemon) => {
    pi.registerTool({
        name: 'accounts',
        label: 'Accounts',
        description:
            'The accounts signed in to with OAuth (Google, Microsoft, GitHub, Slack …): their provider, address, and which channels and signals use each. Kinds with a sign-in setting take an account name there.',
        promptSnippet: 'List the accounts signed in to (Google, Microsoft …)',
        parameters: Type.Object({}),
        execute: async () => {
            const accounts = await withDaemon(({ client }) => client.Accounts());
            return text(
                accounts.length > 0
                    ? accounts.map(describeAccount).join('\n')
                    : 'No accounts yet. sign_in adds one.',
            );
        },
    });

    pi.registerTool({
        name: 'sign_in',
        label: 'Sign in',
        description:
            "Sign in to an account with Google, Microsoft, GitHub, Slack or another provider a kind takes, in the user's browser, so channels and signals can use it (by naming the account in their sign-in setting). For any other OAuth 2 service, give custom: its endpoints and scopes, with the user's own client ID; kinds that take any provider's account can use it. Signing in to an existing account again adds what new kinds need and fixes one the provider signed out. Pass the kinds it's for, to ask for only what they need.",
        promptSnippet:
            'Sign in to a Google, Microsoft, GitHub, Slack or other OAuth account for mail, repository updates or messaging.',
        promptGuidelines: [
            'Sign in before connecting a kind whose sign-in setting needs an account, and name that account in the setting.',
            'Use the for list to request just the connectors the user wants. Omit it for basic Google, Microsoft or GitHub sign-in. Adding a connector later can require a second sign-in.',
            'Never ask for passwords, tokens or sign-in codes in the chat. The browser handles sign-in. Sedge asks privately for any required client details.',
        ],
        parameters: Type.Object({
            name: Type.String({
                description: 'Name for the account: lowercase, like "google" or "work-microsoft".',
            }),
            provider: Type.String({
                description:
                    'The provider: google, microsoft, github, slack, …, or a short lowercase name of your choosing with custom.',
            }),
            for: Type.Optional(
                Type.Array(Type.String(), {
                    description:
                        'Choose only the kinds the user wants, like mailbox or github. Without this, Google, Microsoft and GitHub start with basic sign-in.',
                }),
            ),
            custom: Type.Optional(
                Type.Object(
                    {
                        title: Type.String({ description: 'The service as people know it.' }),
                        authorize: Type.String({ description: 'Its authorization endpoint.' }),
                        token: Type.String({ description: 'Its token endpoint.' }),
                        scopes: Type.Array(Type.String(), {
                            description: 'The scopes to ask for, as the service names them.',
                        }),
                        params: Type.Optional(
                            Type.Record(Type.String(), Type.String(), {
                                description: 'More parameters for its sign-in page.',
                            }),
                        ),
                        loopback: Type.Optional(
                            Type.Union([Type.Literal('127.0.0.1'), Type.Literal('localhost')], {
                                description:
                                    'The host the browser comes back to, as registered with the service. Default: 127.0.0.1.',
                            }),
                        ),
                        port: Type.Optional(
                            Type.Number({
                                description:
                                    'A fixed port to come back to, when the service matches the registered redirect URI exactly. Default: any free port.',
                            }),
                        ),
                        pkce: Type.Optional(
                            Type.Boolean({
                                description: 'PKCE; on unless the service refuses it.',
                            }),
                        ),
                        scopeParam: Type.Optional(
                            Type.String({
                                description: 'The sign-in parameter for scopes (scope).',
                            }),
                        ),
                        scopeSeparator: Type.Optional(
                            Type.String({ description: 'Between scopes (a space).' }),
                        ),
                        tokenPath: Type.Optional(
                            Type.String({
                                description:
                                    'Where the token sits in the token answer, when not at its top.',
                            }),
                        ),
                        identity: Type.Optional(
                            Type.Object(
                                {
                                    url: Type.String(),
                                    method: Type.Optional(
                                        Type.Union([Type.Literal('GET'), Type.Literal('POST')]),
                                    ),
                                    address: Type.Array(Type.String()),
                                },
                                {
                                    description:
                                        'For a service without an ID token: an address that says who signed in, asked with the token, and templates over its JSON answer ({email}, {login}); the first that fills wins.',
                                },
                            ),
                        ),
                    },
                    {
                        description:
                            "A provider no installed kind names: any OAuth 2 service with an authorization-code flow, with the user's own client ID. Its account can be used by kinds that take any provider's account (web-value's account, for one). Give it again, the same, to sign in to that account again.",
                    },
                ),
            ),
        }),
        execute: async (_id, params, signal, _update, ctx) => {
            const kinds = await withDaemon(({ client }) => client.Kinds());
            const anyKinds = kinds
                .filter((kind) => kind.fields.some((f) => f.anyProvider))
                .map((kind) => kind.name);
            const basic =
                !params.for?.length && ['google', 'microsoft', 'github'].includes(params.provider);
            let found: ReturnType<typeof providerFor> = params.custom
                ? {
                      provider: { name: params.provider, ...params.custom },
                      kinds: params.for ?? anyKinds,
                  }
                : basic
                  ? undefined
                  : providerFor(kinds, params.provider, params.for);
            if (!found && !params.for?.length) {
                const defaults = await withDaemon(({ client }) => client.AccountProviders());
                const provider = defaults.find((p) => p.name === params.provider);
                if (provider) found = { provider, kinds: [] };
            }
            if (!found) {
                return text(
                    `No installed kind${params.for ? ` among ${params.for.join(', ')}` : ''} signs in with "${params.provider}". Those that do: ${[...new Set(kinds.flatMap((k) => k.fields.flatMap((f) => (f.account ?? []).map((p) => p.name))))].join(', ') || 'none'}.${anyKinds.length > 0 ? ` For another OAuth 2 service, give custom (its endpoints and scopes); ${anyKinds.join(', ')} take any provider's account.` : ''}`,
                );
            }
            const { provider } = found;
            const existing = params.custom
                ? undefined
                : (await withDaemon(({ client }) => client.Accounts())).find(
                      (a) => a.name === params.name,
                  );
            const scopes = [...new Set([...(existing?.scopes ?? []), ...provider.scopes])];
            const gmail = scopes.includes('https://mail.google.com/');
            const canShare =
                !!provider.googleExchange &&
                !params.custom &&
                (!existing || existing.googleExchange === provider.googleExchange) &&
                (provider.googleExchange === 'review' ? gmail : !gmail) &&
                scopes.every(
                    (s) => s === 'openid' || s === 'email' || s === 'https://mail.google.com/',
                );
            let useGoogleExchange = false;
            let bringClient = false;
            if (canShare) {
                if (ctx.hasUI === false)
                    return text(
                        'Choose a Google sign-in method from an interactive chat or Connectors › Accounts.',
                        true,
                    );
                const methods = [
                    'Use Sedge’s sign-in service',
                    'Use my own Google registration',
                    'Cancel',
                ];
                const choice = await ctx.ui.select(
                    [
                        GOOGLE_EXCHANGE_TITLE,
                        gmail ? GOOGLE_REVIEW_NOTICE : GOOGLE_EXCHANGE_NOTICE,
                        gmail ? GOOGLE_REVIEW_ACCESS : GOOGLE_EXCHANGE_ACCESS,
                        'Your own registration connects directly to Google.',
                        'How this works · https://auth.sedge.sh/google',
                    ].join('\n'),
                    methods,
                );
                if (!choice || !methods.slice(0, 2).includes(choice))
                    return text('Sign-in cancelled.');
                useGoogleExchange = choice === methods[0];
                bringClient = !useGoogleExchange;
            }
            const ok =
                canShare ||
                (await confirmChange(
                    pi,
                    ctx,
                    `Sign in to ${provider.title} as the account "${params.name}"?`,
                    [
                        `For: ${found.kinds.join(', ') || 'your service account'}`,
                        ...(params.custom
                            ? [
                                  `Signs in at: ${provider.authorize}`,
                                  `Tokens from: ${provider.token}`,
                              ]
                            : []),
                        permissionPoints(scopes, provider.name),
                        ...(gmail && !useGoogleExchange ? [GMAIL_NOTICE] : []),
                        'Your browser opens for you to sign in. sedge keeps the sign-in in your keychain and never shows the conversation a token.',
                    ].join('\n'),
                ));
            if (!ok) return text('The user declined; nothing was signed in to.');

            const start = (client?: { clientId: string; clientSecret?: string }) =>
                withDaemon(({ client: rpc }) =>
                    rpc
                        .StartSignIn({
                            name: params.name,
                            provider,
                            ...client,
                            ...(useGoogleExchange && provider.googleExchange
                                ? { useGoogleExchange: provider.googleExchange }
                                : {}),
                            ...(found.kinds.length ? { for: [...found.kinds] } : {}),
                        })
                        .pipe(Effect.result),
                );
            let started = bringClient ? undefined : await start();
            if (
                !started ||
                (started._tag === 'Failure' && message(started.failure).startsWith('No client ID'))
            ) {
                if (ctx.hasUI === false)
                    return text(
                        needsClientId(provider, 'it needs to be entered in an interactive chat'),
                        true,
                    );
                ctx.ui.notify(
                    started
                        ? message(started.failure)
                        : (provider.help ?? 'Use your own Google Desktop app.'),
                    'info',
                );
                const clientId = await ctx.ui.input(
                    `${provider.title} client ID`,
                    'From your own app registration (see above)',
                );
                if (!clientId?.trim())
                    return text(needsClientId(provider, 'none was given when asked'), true);
                const clientSecret = await askSecret(
                    ctx,
                    `${provider.title} client secret`,
                    provider.name === 'github'
                        ? 'Leave this blank for GitHub Device Flow. Enter the secret for a browser redirect.'
                        : provider.name === 'google'
                          ? 'Enter the secret from your Google Desktop app. It stays in your credential store.'
                          : 'Enter a secret if your registration has one. Esc skips this field.',
                    provider.name !== 'google',
                );
                if (provider.name === 'google' && !clientSecret)
                    return text(
                        'Google sign-in cancelled. Use the private field for the Desktop client secret.',
                        true,
                    );
                started = await start({
                    clientId: clientId.trim(),
                    ...(clientSecret ? { clientSecret } : {}),
                });
            }
            if (started._tag === 'Failure')
                return text(`Not signed in: ${message(started.failure)}`, true);
            const { id, url, userCode } = started.success;
            const cancel = () =>
                void withDaemon(({ client }) => client.CancelSignIn({ id })).catch(() => undefined);
            if (signal?.aborted || (userCode && ctx.hasUI === false)) {
                cancel();
                return text(
                    signal?.aborted
                        ? 'Stopped.'
                        : 'Sign in from Connectors or an interactive sedge chat to see the GitHub code.',
                    true,
                );
            }
            const opened = openBrowser(url);
            ctx.ui.notify(
                userCode
                    ? `Enter ${userCode} at ${url} to sign in. Only use this code on GitHub.`
                    : opened
                      ? `Sign in to ${provider.title} in your browser. If it didn't open: ${url}`
                      : `Open this to sign in to ${provider.title}: ${url}`,
                'info',
            );
            signal?.addEventListener('abort', cancel, { once: true });
            const finished = await withDaemon(({ client }) =>
                client.FinishSignIn({ id }).pipe(Effect.result),
            ).finally(() => signal?.removeEventListener('abort', cancel));
            if (signal?.aborted) return text('Stopped.');
            if (finished._tag === 'Failure')
                return text(`Not signed in: ${message(finished.failure)}`, true);
            const account = finished.success;
            return text(
                `Signed in to ${account.title}${account.address ? ` as ${account.address}` : ''}; the account is "${account.name}".${account.usedBy.length > 0 ? ` Restarted what uses it: ${account.usedBy.join(', ')}.` : ' Name it in a sign-in setting when connecting.'}`,
            );
        },
    });

    pi.registerTool({
        name: 'sign_out',
        label: 'Sign out',
        description: 'Forget an account and its sign-in. Disconnect what uses it first.',
        parameters: Type.Object({ name: Type.String() }),
        execute: async (_id, params, _signal, _update, ctx) => {
            const ok = await confirmChange(
                pi,
                ctx,
                `Sign out of the account "${params.name}"?`,
                'sedge forgets it and deletes its sign-in from your keychain.',
            );
            if (!ok) return text('The user declined; nothing changed.');
            const done = await withDaemon(({ client }) =>
                client.SignOut({ name: params.name }).pipe(Effect.result),
            );
            return text(
                done._tag === 'Failure'
                    ? `Not signed out: ${message(done.failure)}`
                    : `Signed out of "${params.name}".`,
            );
        },
    });
};
