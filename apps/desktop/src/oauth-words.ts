// What the account screens say about OAuth providers, and the Custom… form's checks: plain logic
// with no nsh, so it is tested on its own (test/oauth-words.test.ts).

/** A provider as the daemon describes it (ProviderInfo). */
export type Provider = {
    name: string;
    title: string;
    authorize: string;
    token: string;
    scopes: string[];
    params?: Record<string, string>;
    loopback?: '127.0.0.1' | 'localhost';
    pkce?: boolean;
    clientId?: string;
    clientSecret?: string;
    help?: string;
    scopeOnRefresh?: boolean;
    refreshBefore?: number;
    lifetime?: number;
    /** A fixed loopback port (Slack), else any. */
    port?: number;
    scopeParam?: string;
    scopeSeparator?: string;
    tokenPath?: string;
    identity?: { url: string; method?: 'GET' | 'POST'; address: string[] };
};

/** The Custom… form's Advanced options, as typed. */
export type CustomAdvanced = {
    scopeParam: string;
    scopeSeparator: string;
    tokenPath: string;
    identityUrl: string;
    identityMethod: 'GET' | 'POST';
    /** Templates over the identity answer, one per line or comma (`{login}`, `{user} ({team})`). */
    identityAddress: string;
    port: string;
};
export const NO_ADVANCED: CustomAdvanced = {
    scopeParam: '',
    scopeSeparator: '',
    tokenPath: '',
    identityUrl: '',
    identityMethod: 'GET',
    identityAddress: '',
    port: '',
};

/** What to install to use a provider nothing uses yet. */
export const INSTALL_HINT: Record<string, string> = {
    google: 'Add Mail to read and send Gmail messages with this account.',
    microsoft: 'Add Mail to read and send Outlook messages with this account.',
    github: 'Use this account for GitHub updates. You can choose which repositories to follow when you add a signal.',
    slack: 'Use this account with the Slack channel.',
};
export const notUsedYet = (provider: string) =>
    INSTALL_HINT[provider] ?? 'Choose this account when you add a channel or signal.';
/**
 * What a kind does, in the words people know it by ("Mail", "Calendar", "GitHub notifications"),
 * never its kind or package name.
 */
export function featureOf(kind: string, summary = ''): string {
    const text = `${kind} ${summary}`.toLowerCase();
    const known: Array<[RegExp, string]> = [
        [/calendar/, 'Calendar'],
        [/github/, 'GitHub notifications'],
        [/slack/, 'Slack'],
        [/drive/, 'Drive'],
        [/mail|imap|gmail|outlook/, 'Mail'],
        [/telegram/, 'Telegram'],
    ];
    const hit = known.find(([re]) => re.test(text))?.[1];
    if (hit) return hit;
    const words = kind.replace(/[-_]+/g, ' ').trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
}

/** "Mail and Calendar", "Mail, Calendar and Drive". */
export const listWords = (items: readonly string[]) =>
    items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

/** What a scope lets sedge do, as a short point ("Read, send and permanently delete Gmail messages"). */
export function scopePoint(scope: string): string {
    const known: Array<[RegExp, string]> = [
        [/^(openid|email|profile)$|userinfo|read:user|user:email/, 'See your email address'],
        [/^offline_access$/, 'Stay signed in'],
        [/^https:\/\/mail\.google\.com\/?$/, 'Read, send and permanently delete Gmail messages'],
        [/gmail\.readonly$/, 'Read Gmail'],
        [/gmail\.(modify|send)$/, 'Read and send Gmail'],
        [/calendar\.readonly$/, 'See your calendars'],
        [/calendar(\.events)?$/, 'See and change your calendars'],
        [/drive\.readonly$/, 'See your Drive files'],
        [/IMAP\.AccessAsUser\.All$/, 'Read and organise Outlook mail'],
        [/SMTP\.Send$/, 'Send mail as you'],
        [/Calendars\.Read/, 'See your Outlook calendars'],
        [/^notifications$/, 'Read your GitHub notifications'],
        [/^repo$/, 'Read and change public and private repositories'],
        [/^chat:write/, 'Post messages'],
        [/^files:read$/, 'Read shared files'],
        [/^files:write$/, 'Upload files'],
        [/^im:history$/, 'Read direct messages'],
        [/history$/, 'Read messages'],
    ];
    return known.find(([re]) => re.test(scope))?.[1] ?? scope.replace(/^https?:\/\/[^/]+\//, '');
}

/**
 * The permissions as short points: "See your email address · Read, send and permanently delete Gmail messages · Stay
 * signed in". Every account sedge keeps stays signed in (it refreshes its tokens).
 */
export function permissionPoints(scopes: readonly string[]): string {
    const points = [...new Set(scopes.map(scopePoint))].filter((p) => p !== 'Stay signed in');
    const first: string[] = points.filter((p) => p === 'See your email address');
    return [...first, ...points.filter((p) => !first.includes(p)), 'Stay signed in'].join(' · ');
}

/**
 * The redirect to register with the service: the daemon listens on the loopback address on a
 * port it picks each time and comes back to its root (packages/oauth/src/flow.ts), so services
 * that take any port on loopback (Google's desktop apps, Microsoft, GitHub) take this.
 */
export const redirectFor = (host: '127.0.0.1' | 'localhost' = '127.0.0.1', port?: number) =>
    `http://${host}${port ? `:${port}` : ''}/`;

/** An endpoint the daemon may send you to: https, or http on this machine only. */
export function endpointProblem(url: string, what: string): string | null {
    let parsed: URL;
    try {
        parsed = new URL(url.trim());
    } catch {
        return `The ${what} isn't a URL.`;
    }
    if (parsed.protocol === 'https:') return null;
    if (parsed.protocol === 'http:' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(parsed.hostname))
        return null;
    return `The ${what} must use https (http only for localhost).`;
}

/** The Custom… form as a provider, or what's wrong with it. */
export function customProvider(form: {
    name: string;
    title: string;
    authorize: string;
    token: string;
    scopes: string;
    pkce: boolean;
    loopback: '127.0.0.1' | 'localhost';
    params: Array<{ key: string; value: string }>;
    advanced?: CustomAdvanced;
}): { provider: Provider } | { problem: string } {
    const adv = form.advanced ?? NO_ADVANCED;
    if (!/^[a-z0-9][a-z0-9-]*$/.test(form.name.trim()))
        return {
            problem: 'The name is lowercase letters, digits and dashes (it names the service).',
        };
    if (!form.title.trim()) return { problem: 'Give the service a title, as people know it.' };
    const problem =
        endpointProblem(form.authorize, 'authorize URL') ??
        endpointProblem(form.token, 'token URL');
    if (problem) return { problem };
    const port = adv.port.trim() ? Number(adv.port.trim()) : undefined;
    if (port !== undefined && !(Number.isInteger(port) && port > 0 && port < 65536))
        return { problem: 'The port is a whole number from 1 to 65535.' };
    if (adv.identityUrl.trim()) {
        const bad = endpointProblem(adv.identityUrl, 'identity URL');
        if (bad) return { problem: bad };
    }
    const address = adv.identityAddress
        .split(/[\n,]+/)
        .map((a) => a.trim())
        .filter(Boolean);
    if (adv.identityUrl.trim() && !address.length)
        return { problem: 'Say which fields of the identity answer name you, like {login}.' };
    const params = Object.fromEntries(
        form.params.filter((p) => p.key.trim()).map((p) => [p.key.trim(), p.value]),
    );
    return {
        provider: {
            name: form.name.trim(),
            title: form.title.trim(),
            authorize: form.authorize.trim(),
            token: form.token.trim(),
            scopes: form.scopes.split(/[\s,]+/).filter(Boolean),
            pkce: form.pkce,
            loopback: form.loopback,
            ...(Object.keys(params).length ? { params } : {}),
            ...(adv.scopeParam.trim() ? { scopeParam: adv.scopeParam.trim() } : {}),
            ...(adv.scopeSeparator ? { scopeSeparator: adv.scopeSeparator } : {}),
            ...(adv.tokenPath.trim() ? { tokenPath: adv.tokenPath.trim() } : {}),
            ...(port ? { port } : {}),
            ...(adv.identityUrl.trim()
                ? {
                      identity: {
                          url: adv.identityUrl.trim(),
                          method: adv.identityMethod,
                          address,
                      },
                  }
                : {}),
        },
    };
}
