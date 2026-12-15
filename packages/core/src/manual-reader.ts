import type { ManualPart } from './manual';
import { findPart, searchManual } from './manual';
import { readGroups } from './manual-pages' with { type: 'macro' };

/**
 * The manual as a reader shows it (the desktop app's Manual page, through `sedge manual --json`):
 * the same parts the agents' `manual` tool and `sedge manual` search, laid out as the docs site
 * groups them, a page at a time with its outline, and search results grouped by page.
 */

/** The docs' groups (Use it, Understand it, …), from docs/meta.json at build time. */
export const MANUAL_GROUPS = readGroups();

/** Where a page is on sedge.sh. */
export const siteUrl = (id: string) => {
    const [page, anchor] = id.split('#');
    return `https://sedge.sh/docs/${page === 'index' ? '' : page}${anchor ? `#${anchor.split('/')[0]}` : ''}`;
};

const pageTitle = (parts: ReadonlyArray<ManualPart>, slug: string) =>
    findPart(parts, slug)?.title ?? slug;

/** The table of contents: each group's pages, by id and title. */
export const manualToc = (parts: ReadonlyArray<ManualPart>) =>
    MANUAL_GROUPS.map((group) => ({
        title: group.title,
        pages: group.slugs
            .filter((slug) => findPart(parts, slug))
            .map((slug) => ({ id: slug, title: pageTitle(parts, slug) })),
    }));

/**
 * One page in full, for `id` (a page or a section in it): its text, its outline (the sections,
 * by depth), the pages before and after it, and where it is on sedge.sh. `section` is the part
 * asked for, when it's a section, to scroll to.
 */
export const manualPage = (parts: ReadonlyArray<ManualPart>, id: string) => {
    const part = findPart(parts, id);
    if (!part) return null;
    const slug = part.id.split('#')[0]!;
    const page = findPart(parts, slug) ?? part;
    const order = MANUAL_GROUPS.flatMap((g) => g.slugs).filter((s) => findPart(parts, s));
    const at = order.indexOf(slug);
    const neighbour = (i: number) =>
        i >= 0 && i < order.length ? { id: order[i]!, title: pageTitle(parts, order[i]!) } : null;
    return {
        id: slug,
        title: page.title,
        full: page.full,
        // Rows have a search ID, but only headings have scroll positions.
        section: part.id === slug ? null : part.id.split('/')[0]!,
        ...(part.connector ? { connector: part.connector } : {}),
        outline: parts
            .filter((p) => p.id.startsWith(`${slug}#`) && !p.row)
            .map((p) => ({
                id: p.id,
                title: p.title.split(' › ').pop()!,
                depth: p.title.split(' › ').length - 1,
            })),
        prev: neighbour(at - 1),
        next: neighbour(at + 1),
        url: siteUrl(part.id),
    };
};

/** The best matches for `query`, grouped by page in the order of each page's best hit. */
export const manualSearchByPage = (parts: ReadonlyArray<ManualPart>, query: string, limit = 20) => {
    const groups = new Map<
        string,
        { page: string; title: string; hits: Array<{ id: string; title: string; text: string }> }
    >();
    for (const hit of searchManual(parts, query, limit)) {
        const part = findPart(parts, hit.id);
        if (!part) continue;
        const slug = part.id.split('#')[0]!.replace(/^kind:.*/, 'kinds');
        if (!groups.has(slug))
            groups.set(slug, {
                page: slug,
                title: slug === 'kinds' ? 'Installed kinds' : pageTitle(parts, slug),
                hits: [],
            });
        groups.get(slug)!.hits.push({
            id: part.id,
            // A row is its term (`debounce`); a section its own heading.
            title: part.row ? part.title.replace(/ \(.*\)$/, '') : part.title.split(' › ').pop()!,
            text: hit.line,
        });
    }
    return [...groups.values()];
};
