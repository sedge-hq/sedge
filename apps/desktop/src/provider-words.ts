// AI model providers by the names people know them by: "ChatGPT", not "OpenAI", and first the few most
// people have an account with. pi's names are its own ("OpenAI Codex"). No NSH imports, so the tests
// can run it.

type Method = { type: 'oauth' | 'api_key'; subscription?: boolean };
type Provider = {
    id: string;
    name: string;
    methods: ReadonlyArray<Method>;
    models: number;
    signedIn?: { type: string };
};

/** The ones to show first, with the name people look for and who makes it. */
const KNOWN: Record<string, { name: string; maker?: string; also?: string }> = {
    anthropic: { name: 'Claude', maker: 'Anthropic' },
    openai: { name: 'ChatGPT', maker: 'OpenAI', also: 'gpt' },
    google: { name: 'Gemini', maker: 'Google' },
    'github-copilot': { name: 'GitHub Copilot', maker: 'GitHub and Microsoft' },
    openrouter: {
        name: 'OpenRouter',
        maker: 'Model catalog',
        also: 'many models with one account',
    },
};
/** pi keeps its first ChatGPT login beside the one that replaced it. */
const OLD_CHATGPT = 'openai-codex';

export const FEATURED = Object.keys(KNOWN);

/** Known by another name, but not to most people. */
KNOWN.azure = { name: 'Microsoft Foundry (Azure)', maker: 'Microsoft' };

export const providerName = (p: { id: string; name: string }): string =>
    KNOWN[p.id]?.name ?? (p.id === OLD_CHATGPT ? 'ChatGPT (older sign-in)' : p.name);

/** Under the name: who makes it, and what you need. */
export const providerLine = (p: Provider): string => {
    const needs = p.methods.map((m) =>
        m.type === 'api_key' ? 'an API key' : m.subscription ? 'your plan' : 'your account',
    );
    return [
        KNOWN[p.id]?.maker ?? (p.id === OLD_CHATGPT ? 'OpenAI' : ''),
        p.signedIn
            ? ''
            : needs.length
              ? `with ${needs.join(' or ')}`
              : 'with a key from the environment only',
        p.models ? `${p.models} ${p.models === 1 ? 'model' : 'models'}` : '',
    ]
        .filter(Boolean)
        .join(' · ');
};

/** What a button for a way to sign in says. */
export const methodName = (m: Method): string => (m.type === 'api_key' ? 'API key' : 'Sign in');

/** Whether what's typed names this provider, by any of its names. */
export const providerMatches = (p: { id: string; name: string }, query: string): boolean => {
    const q = query.trim().toLowerCase();
    const known = KNOWN[p.id];
    return (
        !q ||
        [p.id, p.name, providerName(p), known?.maker, known?.also]
            .join(' ')
            .toLowerCase()
            .includes(q)
    );
};

/** The known ones first, in their order, then the rest by name. */
export const byFamiliarity = (
    a: { id: string; name: string },
    b: { id: string; name: string },
): number => {
    const rank = (p: { id: string }) => (FEATURED.includes(p.id) ? FEATURED.indexOf(p.id) : 99);
    return rank(a) - rank(b) || providerName(a).localeCompare(providerName(b));
};

/** What to try when a sign-in fails: the provider whose other login reaches the same account. */
export const otherWay = (id: string): string | null => (id === 'openai' ? OLD_CHATGPT : null);
