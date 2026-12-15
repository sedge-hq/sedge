import { type Account, account, field, type Kit, secret } from '@sedge-hq/kit';
import { github as githubProvider, SCOPES } from '@sedge-hq/oauth';

export const DEFAULT_API = 'https://api.github.com';

/** How both signals sign in: a pasted token, or a GitHub account signed in to in the browser. */
export const auth = (token: string) => ({
    token: field.optional(secret(`${token} Leave it out when you give an account instead.`)),
    account: field.optional(
        account(
            'A GitHub account signed in to with sedge (sign_in), instead of a token. It can read your repositories, private ones too.',
            [githubProvider([SCOPES.githubRepo])],
            { instead: 'token' },
        ),
    ),
});

/** The token to call with: the pasted one, or the account's. */
export interface Auth {
    readonly token?: string | undefined;
    readonly account?: Account | undefined;
}

/**
 * A GitHub REST call with the token, through the kit's `signal`. Anything but a 2xx throws, with
 * the status; a 401 for an account tells sedge its token was refused.
 */
export const github =
    (kit: Kit, auth: Auth, api = DEFAULT_API, publicRead = false) =>
    async <A>(path: string): Promise<A> => {
        const token = auth.account ? await auth.account.token() : auth.token;
        if (!token && !publicRead)
            throw new Error('Give a token, or a GitHub account to sign in with.');
        const response = await fetch(`${api.replace(/\/$/, '')}${path}`, {
            headers: {
                accept: 'application/vnd.github+json',
                ...(token ? { authorization: `Bearer ${token}` } : {}),
                'x-github-api-version': '2022-11-28',
                'user-agent': 'sedge',
            },
            redirect: 'error',
            signal: AbortSignal.any([kit.signal, AbortSignal.timeout(30_000)]),
        });
        if (!response.ok) {
            if (response.status === 401) auth.account?.refused();
            const body = await response.text().catch(() => '');
            throw new Error(
                `${response.status} ${response.statusText}${body ? `: ${body.slice(0, 200)}` : ''}`,
            );
        }
        return (await response.json()) as A;
    };

/**
 * When this signal was first connected. Only what happens after it is reported: connecting one
 * shouldn't flood you with last month's failures.
 */
export const since = async (kit: Kit) => {
    const saved = await kit.memo.get('since');
    if (saved) return saved;
    const now = new Date().toISOString();
    await kit.memo.set('since', now);
    return now;
};
