// The Manual page's reading, as data: a page cut into its sections (so the reader can scroll to
// one), where a link goes, and which words of a search result to highlight. No NSH imports, so the
// tests can run it.

import { plainLine } from './plain';
import { searchConnectors } from './official-kinds';

/** Preserve a task like "low battery" for the setup form, but never send someone
 * to a different service if they picked a lower result in the manual. */
export function connectorSearch(kind: string, words: string) {
    const query = words.trim();
    return query && searchConnectors(query)[0]?.name === kind ? query : kind;
}

/** The anchor a heading gets, as the docs' links and the manual's ids use it (core manual.ts). */
export const anchorOf = (heading: string) =>
    heading
        .toLowerCase()
        .replace(/[^\p{L}\p{N} _-]/gu, '')
        .replace(/ /g, '-');

/** The page's Markdown without its frontmatter. */
export const withoutFrontmatter = (markdown: string) =>
    markdown.replace(/^---\n[\s\S]*?\n---\n+/, '');

/**
 * The page cut at its `##` and `###` headings (not inside code blocks): the part before the first
 * one has the page's id, each section `page#anchor`.
 */
export function sectionsOf(
    markdown: string,
    page: string,
): Array<{ id: string; markdown: string }> {
    const out: Array<{ id: string; lines: string[] }> = [{ id: page, lines: [] }];
    let fenced = false;
    for (const line of withoutFrontmatter(markdown).split('\n')) {
        if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
        const heading = !fenced && /^#{2,3} (.+)$/.exec(line);
        if (heading) out.push({ id: `${page}#${anchorOf(heading[1]!.trim())}`, lines: [] });
        out.at(-1)!.lines.push(line);
    }
    return out
        .map((s) => ({ id: s.id, markdown: s.lines.join('\n').trim() }))
        .filter((s) => s.markdown);
}

/** Where a link in a page goes: another docs page (or a section of one), or outside the app. */
export function linkTarget(
    url: string,
    page: string,
): { kind: 'docs'; id: string } | { kind: 'external'; url: string } {
    if (/^[a-z][a-z0-9+.-]*:/i.test(url)) {
        // The docs on sedge.sh are the same pages: read them here.
        const site = /^https:\/\/sedge\.sh\/docs\/?([^#?]*)(#.*)?$/.exec(url);
        if (site) return { kind: 'docs', id: `${site[1] || 'index'}${site[2] ?? ''}` };
        return { kind: 'external', url };
    }
    if (url.startsWith('#')) return { kind: 'docs', id: `${page}${url}` };
    const [path = '', hash = ''] = url.split('#');
    const slug =
        path
            .replace(/^\.\//, '')
            .replace(/\.mdx?$/, '')
            .replace(/\/$/, '') || page;
    return { kind: 'docs', id: hash ? `${slug}#${hash}` : slug };
}

/** `text` in pieces, the words of `query` (three letters or more) marked to highlight. */
export function highlight(text: string, query: string): Array<{ text: string; hit: boolean }> {
    const words = query
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length >= 3)
        .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    if (!words.length) return [{ text, hit: false }];
    const pattern = new RegExp(`(${words.join('|')})`, 'gi');
    return text
        .split(pattern)
        .filter(Boolean)
        .map((piece) => ({ text: piece, hit: pattern.test(piece) && !(pattern.lastIndex = 0) }));
}

/** A search hit's line, cleaned of Markdown for a snippet. */
export const snippet = (line: string, max = 160) => {
    const plain = plainLine(line);
    return plain.length > max ? `${plain.slice(0, max - 1)}…` : plain;
};
