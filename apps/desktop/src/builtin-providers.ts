import { featureOf, type Provider } from './oauth-words';

export type Found = { provider: Provider; usedBy: string[] };
type Kind = { name: string; summary: string; fields: { account?: Provider[] }[] };

/** Installed connectors add their requirements to the service described by the daemon.
 * A registration belongs to its original endpoints, even when names are the same. */
export function mergeProviders(builtins: Provider[], kinds: Kind[]): Found[] {
    const by = new Map<string, Found>();
    for (const p of builtins)
        by.set(p.name, { provider: { ...p, scopes: [...p.scopes] }, usedBy: [] });
    for (const kind of kinds)
        for (const field of kind.fields)
            for (const p of field.account ?? []) {
                const found = by.get(p.name) ?? { provider: { ...p, scopes: [] }, usedBy: [] };
                if (!found.usedBy.length) {
                    const original = found.provider;
                    const same = original.authorize === p.authorize && original.token === p.token;
                    found.provider = { ...p, scopes: same ? original.scopes : [] };
                }
                found.provider.scopes = [...new Set([...found.provider.scopes, ...p.scopes])];
                const feature = featureOf(kind.name, kind.summary);
                if (!found.usedBy.includes(feature)) found.usedBy.push(feature);
                by.set(p.name, found);
            }
    return [...by.values()].sort(
        (a, b) => Number(b.usedBy.length > 0) - Number(a.usedBy.length > 0),
    );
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
