import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/shared';
import { source } from '@/lib/source';

export const dynamic = 'force-static';

// Use the same URLs as the manual. The installer, Markdown exports, search data and
// social previews duplicate or accompany those pages and don't belong in search.
export default function sitemap(): MetadataRoute.Sitemap {
    return [
        '/',
        ...source
            .getPages()
            .map((page) => page.url)
            .sort(),
    ].map((path) => ({
        url: new URL(path, siteUrl).href,
    }));
}
