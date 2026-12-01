import { type Account, account, field } from '@sedge-hq/kit';

/** An account signed in to with any OAuth provider, the user's own included, whose token is sent. */
export const accountSetting = (orToken: boolean) =>
    field.optional(
        account(
            `An account signed in to with sedge (sign_in), with any OAuth 2 provider, your own included: its current token is sent as "Authorization: Bearer <token>"${orToken ? ', or wherever {token} appears. Instead of token, not with it' : ''}.`,
            [],
            { any: true },
        ),
    );

/** The token to send: the account's (fresh each time), the one given, or none. */
export const tokenOf = async (s: {
    readonly token?: string | undefined;
    readonly account?: Account | undefined;
}) => {
    if (s.token !== undefined && s.account)
        throw new Error('Give a token or an account, not both.');
    return s.account ? s.account.token() : s.token;
};

/** A 401 for an account's token: sedge refreshes it next time, or asks you to sign in again. */
export const refusedIf = (status: number, s: { readonly account?: Account | undefined }) => {
    if (status === 401) s.account?.refused();
};

/** `{token}` in an address, a header or a body stands for the token, so it stays out of the config. */
export const withToken = (text: string, token: string | undefined) =>
    token === undefined ? text : text.replaceAll('{token}', token);

/**
 * The headers to send: "Name: value" lines, then the token as a bearer header unless it already
 * appears somewhere (`{token}` in the address, a header or the body).
 */
export const headersFor = (
    lines: ReadonlyArray<string> | undefined,
    token: string | undefined,
    elsewhere: ReadonlyArray<string | undefined> = [],
): Record<string, string> => {
    const headers: Record<string, string> = { 'user-agent': 'sedge' };
    for (const line of lines ?? []) {
        const colon = line.indexOf(':');
        if (colon <= 0) throw new Error(`A header is "Name: value"; "${line}" isn't.`);
        headers[line.slice(0, colon).trim().toLowerCase()] = withToken(
            line.slice(colon + 1).trim(),
            token,
        );
    }
    const placed = [...(lines ?? []), ...elsewhere].some((text) => text?.includes('{token}'));
    if (token !== undefined && !placed && !headers.authorization) {
        headers.authorization = `Bearer ${token}`;
    }
    return headers;
};

/** Text as JSON when it is JSON, else as it is. */
export const parsed = (text: string): unknown => {
    if (!/^\s*[[{"]|^\s*-?\d|^\s*(true|false|null)\s*$/.test(text)) return text;
    try {
        return JSON.parse(text) as unknown;
    } catch {
        return text;
    }
};

/** Cuts text to `max` characters, saying so. */
export const clip = (text: string, max: number) =>
    text.length > max ? `${text.slice(0, max)}… (${text.length - max} more characters)` : text;

/** Hands what a callback receives to an async iterator, until `signal` aborts or `fail` is called. */
export const queue = <A>(signal: AbortSignal) => {
    const items: Array<A> = [];
    let wake: (() => void) | undefined;
    let failure: Error | undefined;
    let ended = false;
    const poke = () => {
        wake?.();
        wake = undefined;
    };
    signal.addEventListener('abort', poke);
    return {
        push: (item: A) => {
            items.push(item);
            poke();
        },
        fail: (error: Error) => {
            failure = error;
            poke();
        },
        end: () => {
            ended = true;
            poke();
        },
        async *[Symbol.asyncIterator](): AsyncGenerator<A> {
            while (!signal.aborted) {
                const item = items.shift();
                if (item !== undefined) {
                    yield item;
                    continue;
                }
                if (failure) throw failure;
                if (ended) return;
                await new Promise<void>((resolve) => (wake = resolve));
            }
        },
    };
};
