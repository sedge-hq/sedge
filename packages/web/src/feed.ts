import { defineSignal, field } from '@sedge-hq/kit';
import { publications } from './publications';
import { accountSetting, refusedIf, tokenOf } from './request';
import { decode, pageText } from './text';

interface Item {
    readonly id: string;
    readonly title: string;
    readonly link: string | undefined;
}

const tag = (block: string, name: string) => {
    const match = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(block);
    return match ? decode(match[1]!).trim() : undefined;
};

/** JSON Feed keeps the ID even if a publisher changes an article's address. */
const jsonFeed = (text: string): Item[] => {
    const data = JSON.parse(text) as { version?: unknown; items?: unknown };
    if (
        !Array.isArray(data?.items) ||
        typeof data.version !== 'string' ||
        !/^https:\/\/jsonfeed\.org\/version\/1(?:\.1)?\/?$/.test(data.version)
    )
        throw new Error('Expected a JSON Feed v1 or v1.1 address.');
    return data.items.flatMap((item: Record<string, unknown>) => {
        if (typeof item?.id !== 'string' || !item.id.trim()) return [];
        const title =
            [item.title, item.summary, item.content_text].find(
                (s): s is string => typeof s === 'string' && !!s.trim(),
            ) ?? (typeof item.content_html === 'string' ? pageText(item.content_html) : '');
        const link = [item.url, item.external_url].find(
            (s): s is string => typeof s === 'string' && /^https?:\/\//i.test(s),
        );
        return [
            {
                id: item.id,
                title: title.trim().split('\n')[0]?.slice(0, 300) || '(untitled)',
                link,
            },
        ];
    });
};

function xmlFeed(xml: string) {
    const root = xml
        .trimStart()
        .replace(/^(?:(?:<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>)\s*)+/i, '');
    return /^<(?:rss|feed|rdf:RDF)(?:\s|\/?>)/i.test(root);
}

/** RSS items, Atom entries and JSON Feed articles in the publisher's order. */
export const parseFeed = (xml: string): Array<Item> => {
    if (xml.trimStart().startsWith('{')) return jsonFeed(xml.trimStart());
    if (!xmlFeed(xml))
        throw new Error('No feed found. Try the site’s RSS, Atom or JSON Feed link.');
    const rss = [...xml.matchAll(/<item\b[\s\S]*?<\/item>/gi)].map(([block]) => {
        const link = tag(block, 'link');
        return {
            id: tag(block, 'guid') ?? link ?? tag(block, 'title') ?? '',
            title: tag(block, 'title') ?? '(untitled)',
            link,
        };
    });
    const atom = [...xml.matchAll(/<entry\b[\s\S]*?<\/entry>/gi)].map(([block]) => {
        const link = /<link\b[^>]*href=["']([^"']+)["']/i.exec(block)?.[1];
        return {
            id: tag(block, 'id') ?? link ?? '',
            title: tag(block, 'title') ?? '(untitled)',
            link,
        };
    });
    return [...rss, ...atom].filter((item) => item.id);
};

/** Read what a publisher advertises. Don't pass credentials to a discovered endpoint.
 * A site may list its posts, comments and individual tags. Prefer its first feed. */
function publishedFeed(html: string, page: URL) {
    let feed: URL | undefined;
    let base = page;
    new HTMLRewriter()
        .on('base[href]', {
            element(el) {
                const href = decode(el.getAttribute('href')!);
                if (URL.canParse(href, page.href)) base = new URL(href, page);
            },
        })
        .on('link[href][rel][type]', {
            element(el) {
                if (
                    feed ||
                    !el.getAttribute('rel')!.toLowerCase().split(/\s+/).includes('alternate')
                )
                    return;
                if (
                    !/^application\/(?:atom\+xml|rss\+xml|feed\+json)(?:\s*;|$)/i.test(
                        el.getAttribute('type')!.trim(),
                    )
                )
                    return;
                const href = decode(el.getAttribute('href')!).trim();
                if (!href || !URL.canParse(href, base.href)) return;
                const target = new URL(href, base);
                target.hash = '';
                if (
                    target.origin === page.origin &&
                    !target.username &&
                    !target.password &&
                    target.href !== page.href
                )
                    feed = target;
            },
        })
        .transform(html);
    return feed;
}

function address(link: string) {
    if (!URL.canParse(link)) throw new Error('Paste the website or feed link, including https://.');
    const url = new URL(link);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password)
        throw new Error('Use a website or feed link without a username or password.');
    url.hash = '';
    return url;
}

export default defineSignal({
    name: 'feed',
    summary: 'new posts on an RSS, Atom or JSON Feed',
    settings: {
        url: field.text(
            'Paste a website or a link to its RSS, Atom or JSON Feed. Private feeds need the direct link.',
        ),
        account: accountSetting(false),
        minutes: field.optional(field.number('How often to look, in minutes. Default: 30.')),
    },
    validate({ url, minutes }) {
        address(url);
        if (minutes !== undefined && (!Number.isFinite(minutes) || minutes <= 0))
            throw new Error('Choose a positive number of minutes between checks.');
    },
    async *watch({ url, account, minutes }, kit) {
        const page = address(url);
        let discovered: URL | undefined;
        while (!kit.signal.aborted) {
            const token = await tokenOf({ account });
            const read = async (target: URL, direct: boolean) => {
                const response = await fetch(target, {
                    signal: AbortSignal.any([kit.signal, AbortSignal.timeout(30_000)]),
                    redirect: direct && !token ? 'follow' : 'error',
                    headers: {
                        'user-agent': 'sedge',
                        ...(token ? { authorization: `Bearer ${token}` } : {}),
                    },
                });
                if (!response.ok) {
                    await response.body?.cancel();
                    refusedIf(response.status, { account });
                    throw new Error(
                        'Couldn’t read the feed (HTTP ' + response.status + '). Check the link.',
                    );
                }
                return { body: await response.text(), location: new URL(response.url) };
            };
            let result = await read(discovered ?? page, !discovered);
            if (
                !discovered &&
                !account &&
                !xmlFeed(result.body) &&
                !result.body.trimStart().startsWith('{')
            ) {
                const candidate = publishedFeed(result.body, result.location);
                if (candidate) {
                    result = await read(candidate, false);
                    discovered = candidate;
                }
            }
            const items = parseFeed(result.body);
            yield* publications(
                kit,
                items.map((item) => ({
                    text: 'New on ' + result.location.host + ': ' + item.title,
                    key: item.id,
                    details: { url: item.link },
                })),
            );
            kit.status(items.length + ' posts on ' + result.location.host);
            await kit.sleep(Math.max(10, (minutes ?? 30) * 60_000));
        }
    },
});
