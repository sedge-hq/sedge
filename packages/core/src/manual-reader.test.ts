import { describe, expect, it } from 'vitest';
import { manualParts } from './manual';
import { manualPage, manualSearchByPage, manualToc, siteUrl } from './manual-reader';

const parts = manualParts();

describe('the manual as a reader shows it', () => {
    it('groups the pages as the docs site does', () => {
        const toc = manualToc(parts);
        expect(toc[0]!.title).toBeNull();
        expect(toc[0]!.pages[0]!.id).toBe('index');
        expect(toc.map((g) => g.title)).toContain('Use it');
        expect(toc.find((g) => g.title === 'Use it')!.pages.map((p) => p.id)).toContain('desktop');
    });

    it('opens a section on its whole page, with the outline and the pages around it', () => {
        const page = manualPage(parts, 'desktop#install')!;
        expect(page.id).toBe('desktop');
        expect(page.section).toBe('desktop#install');
        expect(page.outline.map((o) => o.id)).toContain('desktop#macos');
        expect(page.outline.find((o) => o.id === 'desktop#macos')!.depth).toBe(2);
        expect(page.prev?.id).toBe('mcp-and-skills');
        expect(page.url).toBe('https://sedge.sh/docs/desktop#install');
        expect(manualPage(parts, 'index')!.prev).toBeNull();
    });

    it('groups search results by page, each with its matching line', () => {
        const results = manualSearchByPage(parts, 'throttle a noisy signal');
        expect(results[0]!.page).toBe('channels-and-signals');
        expect(results[0]!.hits[0]!.text.toLowerCase()).toMatch(/throttle|signal/);
        expect(
            results[0]!.hits.some(
                (h) => h.title.includes('debounce') || h.title.includes('throttle'),
            ),
        ).toBe(true);
    });

    it('points at the page on sedge.sh', () => {
        expect(siteUrl('index')).toBe('https://sedge.sh/docs/');
        expect(siteUrl('channels-and-signals#signals')).toBe(
            'https://sedge.sh/docs/channels-and-signals#signals',
        );
    });

    it('opens the section containing a matched setting instead of jumping to the page title', () => {
        const page = manualPage(parts, 'configuration#limits/limits.dailycost')!;
        expect(page.section).toBe('configuration#limits');
        expect(page.outline.some((h) => h.id === page.section)).toBe(true);
    });

    it('offers the matching connector and readable label on a help result', () => {
        const first = manualSearchByPage(parts, 'Zulip')[0]!.hits[0]!;
        expect(first.title).toBe('Zulip');
        expect(first.text).toContain('privately');
        expect(manualPage(parts, first.id)).toMatchObject({
            section: 'channels-and-signals#channels',
            url: 'https://sedge.sh/docs/channels-and-signals#channels',
            connector: 'zulip',
        });
    });
});
