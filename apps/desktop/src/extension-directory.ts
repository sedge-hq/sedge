import { pastedSource, type ExtensionHit } from '../../../packages/core/src/extensions';

export const sorts = ['Suggested', 'Most downloaded', 'Recently updated', 'Name A–Z'] as const;
export const filters = ['All extensions', 'Not installed', '1k+ per week', 'Last 30 days'] as const;
export type Sort = (typeof sorts)[number];
export type Filter = (typeof filters)[number];

export function combineExtensions(
    existing: readonly ExtensionHit[],
    incoming: readonly ExtensionHit[],
) {
    const hits = new Map(existing.map((hit) => [hit.name, hit]));
    for (const hit of incoming) hits.set(hit.name, hit);
    return [...hits.values()];
}

export function visibleExtensions(
    hits: readonly ExtensionHit[],
    sort: Sort,
    filter: Filter,
    installed: (name: string) => boolean,
    now = Date.now(),
) {
    const date = (hit: ExtensionHit) => Date.parse(hit.date ?? '') || 0;
    const matching = hits.filter((hit) => {
        if (pastedSource(hit.name)) return true;
        switch (filter) {
            case 'Not installed':
                return !installed(hit.name);
            case '1k+ per week':
                return (hit.weekly ?? 0) >= 1000;
            case 'Last 30 days':
                return date(hit) >= now - 30 * 86_400_000;
            default:
                return true;
        }
    });
    switch (sort) {
        case 'Most downloaded':
            return matching.sort((a, b) => (b.weekly ?? 0) - (a.weekly ?? 0));
        case 'Recently updated':
            return matching.sort((a, b) => date(b) - date(a));
        case 'Name A–Z':
            return matching.sort((a, b) => a.name.localeCompare(b.name));
        default:
            return matching;
    }
}
