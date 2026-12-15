import { GMAIL_SCOPE, canShareGoogle } from '../../../packages/core/src/account-words';
import { featureOf, type Provider } from './oauth-words';

export type Feature = { key: string; title: string; scopes: string[]; kinds: string[] };
export type Found = {
    provider: Provider;
    usedBy: string[];
    basic?: Provider;
    features?: Feature[];
};
type Saved = { scopes: string[]; googleExchange?: Provider['googleExchange'] };

type Kind = { name: string; summary: string; fields: { account?: Provider[] }[] };

/** Installed connectors add their requirements to the service described by the daemon.
 * A registration belongs to its original endpoints, even when names are the same. */
export function mergeProviders(builtins: Provider[], kinds: Kind[]): Found[] {
    const by = new Map<string, Found>();
    for (const p of builtins) {
        const hasBasic = ['github', 'google', 'microsoft'].includes(p.name);
        by.set(p.name, {
            provider: { ...p, scopes: [...p.scopes] },
            usedBy: [],
            ...(hasBasic ? { basic: p, features: [] } : {}),
        });
    }
    for (const kind of kinds)
        for (const field of kind.fields)
            for (const p of field.account ?? []) {
                let found: Found = by.get(p.name) ?? { provider: { ...p, scopes: [] }, usedBy: [] };
                const original = found.provider;
                const same =
                    original.authorize === p.authorize &&
                    original.token === p.token &&
                    original.identity?.url === p.identity?.url &&
                    original.clientId === p.clientId;
                // Never blend a connector's private registration with a built-in one.
                if (!same) {
                    if (found.usedBy.length) continue;
                    found = { provider: { ...p, scopes: [] }, usedBy: [] };
                }
                found.provider.scopes = [...new Set([...found.provider.scopes, ...p.scopes])];
                const feature = featureOf(kind.name, kind.summary);
                if (!found.usedBy.includes(feature)) found.usedBy.push(feature);
                if (found.basic && found.features) {
                    const extra = [
                        ...new Set(p.scopes.filter((s) => !found.basic!.scopes.includes(s))),
                    ].sort();
                    if (extra.length) {
                        const key = JSON.stringify(extra);
                        const prior = found.features.find((f) => f.key === key);
                        if (prior) {
                            if (!prior.kinds.includes(kind.name)) prior.kinds.push(kind.name);
                        } else {
                            const title =
                                p.name === 'github' && extra.includes('repo')
                                    ? 'Private repositories'
                                    : feature;
                            found.features.push({ key, title, scopes: extra, kinds: [kind.name] });
                        }
                    }
                }
                by.set(p.name, found);
            }
    // Mail can be connected after sign-in, even on a fresh install.
    const google = by.get('google');
    if (
        google?.basic?.googleExchange === 'shared' &&
        google.features &&
        !google.features.some((f) => f.scopes.includes(GMAIL_SCOPE))
    ) {
        const scopes = [GMAIL_SCOPE];
        google.features.push({
            key: JSON.stringify(scopes),
            title: 'Mail',
            scopes,
            kinds: ['email', 'mailbox'],
        });
    }
    return [...by.values()].sort(
        (a, b) => Number(b.usedBy.length > 0) - Number(a.usedBy.length > 0),
    );
}

/** Installed features are choices, never implied consent. A renewal keeps prior grants.
 * A personal Google registration stays direct when shared sign-in becomes available. */
export function accountRequest(found: Found, selected: readonly string[], existing?: Saved) {
    const base = found.basic ?? found.provider;
    const extras = (found.features ?? []).filter((feature) => selected.includes(feature.key));
    const scopes = [
        ...new Set([
            ...base.scopes,
            ...(existing?.scopes ?? []),
            ...extras.flatMap((f) => f.scopes),
        ]),
    ];
    const via =
        base.googleExchange &&
        (!existing || existing.googleExchange === base.googleExchange) &&
        canShareGoogle(base.googleExchange, scopes)
            ? base.googleExchange
            : undefined;
    const { googleExchange: _offer, ...provider } = base;
    const kinds = [...new Set(extras.flatMap((feature) => feature.kinds))];
    return {
        provider: { ...provider, scopes },
        ...(kinds.length ? { for: kinds } : {}),
        ...(via ? { useGoogleExchange: via } : {}),
    };
}

/** Name alone is not enough. A basic profile cannot read mail or private repositories. */
export function accountAccess(
    account: { provider: string; scopes: string[] },
    field: { account?: Provider[]; anyProvider?: boolean },
): 'ready' | 'missing' | 'other' {
    const matched = field.account?.find((p) => p.name === account.provider);
    if (!matched) return field.anyProvider ? 'ready' : 'other';
    return matched.scopes.every((s) => account.scopes.includes(s)) ? 'ready' : 'missing';
}

/** Offer an editable name that can't overwrite an existing account. */
export function newAccountName(
    provider: string,
    accounts: ReadonlyArray<{ name: string }>,
): string {
    const base =
        provider
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .slice(0, 34)
            .replace(/^-+|-+$/g, '') || 'account';
    const used = new Set(accounts.map((a) => a.name));
    if (!used.has(base)) return base;
    let n = 2;
    while (used.has(base + '-' + n)) n++;
    return base + '-' + n;
}
