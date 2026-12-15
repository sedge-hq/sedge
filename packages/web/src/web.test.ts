import type { Happening } from '@sedge-hq/kit';
import { describe, expect, it } from 'vitest';
import feed, { parseFeed } from './feed';
import page from './page';
import { pageText } from './text';

const fakeHost = () => {
    const memo = new Map<string, string>();
    const happened: Array<Happening> = [];
    return {
        happened,
        host: {
            status: () => {},
            memoGet: async (key: string) => memo.get(key),
            memoSet: async (key: string, value: string) => void memo.set(key, value),
            happened: async (h: Happening) => void happened.push(h),
            received: async () => {},
            claim: async () => false,
        },
    };
};
const until = async (check: () => boolean) => {
    for (let i = 0; i < 300 && !check(); i++) await Bun.sleep(10);
};
/** Serves each body in turn, then the last one again. */
const serve = (bodies: Array<string>) => {
    let i = 0;
    return Bun.serve({
        port: 0,
        fetch: () => new Response(bodies[Math.min(i++, bodies.length - 1)]),
    });
};

describe('web-page', () => {
    it('learns the page first, then tells you what was added when it changes', async () => {
        const server = serve([
            '<html><head><title>x</title><script>track()</script></head><body><h1>Status</h1><p>All systems normal</p></body></html>',
            '<html><body><h1>Status</h1><p>All systems normal</p><p>Degraded: API &amp; webhooks</p></body></html>',
        ]);
        const { host, happened } = fakeHost();
        const running = page.start({ url: server.url.href, minutes: 0.0002 }, host);
        await until(() => happened.length > 0);
        await running.stop();
        void server.stop(true);
        expect(happened).toHaveLength(1);
        expect(happened[0]?.text).toBe(
            `${server.url.href} changed: 1 line added, 0 removed.\nNew:\n+ Degraded: API & webhooks`,
        );
    });

    it('stays quiet about changes that don’t mention what you asked for', async () => {
        const server = serve(['<p>Price: 10</p>', '<p>Price: 12</p>', '<p>Price: 9, sale</p>']);
        const { host, happened } = fakeHost();
        const running = page.start(
            { url: server.url.href, minutes: 0.0002, contains: 'SALE' },
            host,
        );
        await until(() => happened.length > 0);
        await running.stop();
        void server.stop(true);
        expect(happened.map((h) => h.text.split('\n').at(-1))).toEqual(['+ Price: 9, sale']);
    });

    it('reads text without scripts, styles or markup', () => {
        expect(pageText('<style>a{}</style><div>One<br>Two &lt;3</div><li>Three</li>')).toBe(
            'One\nTwo <3\nThree',
        );
    });
});

describe('feed', () => {
    it('reads RSS and Atom', () => {
        expect(
            parseFeed(
                '<rss><item><title>A &amp; B</title><link>https://x/a</link><guid>a1</guid></item></rss>',
            ),
        ).toEqual([{ id: 'a1', title: 'A & B', link: 'https://x/a' }]);
        expect(
            parseFeed(
                '<feed><entry><title><![CDATA[Release 2]]></title><link href="https://x/r2"/><id>tag:r2</id></entry></feed>',
            ),
        ).toEqual([{ id: 'tag:r2', title: 'Release 2', link: 'https://x/r2' }]);
    });

    it('learns what’s posted first, then tells you about each new post once', async () => {
        const item = (id: string) =>
            `<item><title>Post ${id}</title><link>https://blog/${id}</link><guid>${id}</guid></item>`;
        const server = serve([
            `<rss>${item('1')}${item('2')}</rss>`,
            `<rss>${item('3')}${item('1')}${item('2')}</rss>`,
        ]);
        const { host, happened } = fakeHost();
        const running = feed.start({ url: server.url.href, minutes: 0.0002 }, host);
        await until(() => happened.length > 0);
        await Bun.sleep(50);
        await running.stop();
        void server.stop(true);
        expect(happened).toEqual([
            {
                text: `New on ${server.url.host}: Post 3`,
                key: '3',
                details: { url: 'https://blog/3' },
            },
        ]);
    });
});

it('reads a JSON Feed by stable ID even when an entry has only HTML or no URL', () => {
    expect(
        parseFeed(
            JSON.stringify({
                version: 'https://jsonfeed.org/version/1.1',
                items: [
                    {
                        id: 'a',
                        content_html: '<p>Look &amp; see</p>',
                        url: 'https://blog.example/new',
                    },
                    { id: 'b', summary: 'Second entry' },
                    null,
                    { title: 'no ID' },
                ],
            }),
        ),
    ).toEqual([
        { id: 'a', title: 'Look & see', link: 'https://blog.example/new' },
        { id: 'b', title: 'Second entry', link: undefined },
    ]);
    expect(() => parseFeed('{"items":[]}')).toThrow('JSON Feed');
});

it('does not wake twice for one JSON article repeated in a feed', async () => {
    const json = (ids: string[]) =>
        JSON.stringify({
            version: 'https://jsonfeed.org/version/1',
            items: ids.map((id) => ({ id, title: id })),
        });
    const server = serve([json(['old']), json(['fresh', 'fresh', 'old'])]);
    const { host, happened } = fakeHost();
    const running = feed.start({ url: server.url.href, minutes: 0.0002 }, host);
    try {
        await until(() => happened.length > 0);
        expect(happened.map((h) => h.key)).toEqual(['fresh']);
    } finally {
        await running.stop();
        void server.stop(true);
    }
});

it('discovers the feed on a public website once, skips other hosts and ignores already published posts', async () => {
    const host = fakeHost();
    const requests: string[] = [];
    let otherRead = false;
    const other = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch() {
            otherRead = true;
            return new Response('nothing');
        },
    });
    const blog = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch(request) {
            const path = request.url.slice(request.url.indexOf('/', 8));
            requests.push(path);
            if (path === '/articles')
                return new Response(
                    '<html><head><link type="application/rss+xml" rel="alternate" href="' +
                        other.url +
                        '">' +
                        '<link type="application/atom+xml; charset=utf-8" rel="ALTERNATE" href="/posts?a=1&amp;b=2"></head></html>',
                );
            if (path !== '/posts?a=1&b=2') return new Response('missing', { status: 404 });
            const latest =
                requests.length > 2 ? '<entry><id>new</id><title>Today</title></entry>' : '';
            return new Response(
                '<?xml version="1.0"?>\n<!-- daily --><feed><entry><id>old</id></entry>' +
                    latest +
                    '</feed>',
            );
        },
    });
    const run = feed.start({ url: blog.url + 'articles', minutes: 0.0002 }, host.host);
    try {
        await until(() => host.happened.length > 0);
        expect(host.happened.map((h) => h.key)).toEqual(['new']);
        expect(requests.slice(0, 3)).toEqual(['/articles', '/posts?a=1&b=2', '/posts?a=1&b=2']);
        expect(otherRead).toBe(false);
        expect(() => parseFeed('<html><head></head></html>')).toThrow('No feed found');
    } finally {
        await run.stop();
        await blog.stop(true);
        await other.stop(true);
    }
});
