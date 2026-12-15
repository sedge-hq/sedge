import { expect, it } from 'vitest';
import { testHost } from '../../kit/test-host';
import uptime from './uptime';

it('ignores edits and blips, then reports a sustained outage and recovery once across restarts', async () => {
    const h = testHost();
    let count = 0;
    let status = 200;
    const site = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        fetch(req) {
            if (new URL(req.url).pathname === '/')
                return new Response(null, { status: 302, headers: { location: '/home' } });
            return new Response('The latest headlines ' + ++count, { status });
        },
    });
    const check = async (next: number, expected: number, events?: string) => {
        status = next;
        h.statuses.length = 0;
        const watch = uptime.start(
            { url: String(site.url), ...(events ? { events } : {}) },
            h.host,
        );
        try {
            await h.until(
                () =>
                    h.statuses.some((s) => s.includes(site.url.host)) &&
                    h.events.length >= expected,
            );
        } finally {
            await watch.stop();
        }
        expect(h.events).toHaveLength(expected);
    };
    try {
        await check(200, 0);
        await check(200, 0);
        await check(502, 0);
        await check(200, 0);
        await check(503, 0);
        await check(503, 1);
        await check(502, 1);
        await check(200, 2);
        await check(200, 2);
        expect(count).toBe(9);
        expect(h.events.map((e) => e.details)).toMatchObject([
            { event: 'down', host: site.url.host, status: 503, failures: 2 },
            { event: 'up', host: site.url.host, status: 200 },
        ]);
        expect(JSON.stringify([h.events, ...h.memo.values()])).not.toContain('headlines');
        await check(404, 2, 'Recoveries only');
        await check(404, 2, 'Recoveries only');
        await check(200, 3, 'Recoveries only');
        await check(500, 3, 'Outages only');
        await check(500, 4, 'Outages only');
        await check(200, 4, 'Outages only');
        expect(h.events.slice(2).map((e) => e.details)).toMatchObject([
            { event: 'up' },
            { event: 'down' },
        ]);
    } finally {
        await site.stop(true);
    }
});

it('bounds a redirect loop and keeps redirect details out of the alert', async () => {
    const h = testHost();
    let calls = 0;
    const site = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch() {
            calls++;
            return new Response(null, {
                status: 302,
                headers: { location: '/again?ref=private-note' },
            });
        },
    });
    const run = uptime.start({ url: String(site.url), failures: 1 }, h.host);
    try {
        await h.until(() => h.events.length > 0);
        expect(calls).toBe(6);
        expect(h.events[0]?.details).toMatchObject({
            event: 'down',
            host: site.url.host,
            failures: 1,
        });
        expect(JSON.stringify([h.events, h.statuses, ...h.memo.values()])).not.toContain(
            'private-note',
        );
    } finally {
        await run.stop();
        await site.stop(true);
    }
});

it('does not turn stopping an in-flight check into an outage', async () => {
    const h = testHost();
    let started = false;
    const send = Promise.withResolvers<Response>();
    const page = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        fetch() {
            started = true;
            return send.promise;
        },
    });
    const watch = uptime.start({ url: String(page.url), failures: 1 }, h.host);
    try {
        await h.until(() => started);
        await watch.stop();
        expect(h.memo.size).toBe(0);
        expect(h.events).toEqual([]);
    } finally {
        send.resolve(new Response('ready'));
        await page.stop(true);
    }
});

it('explains which addresses and intervals work before starting a watch', () => {
    expect(uptime.check({ url: 'example.org/status' })).toBeUndefined();
    for (const url of [
        'http://example.org',
        'https://name:pass@example.org',
        'ftp://example.org',
        'https://example.org/?key=test',
        'not a url',
        'file:///tmp/example',
    ]) {
        expect(uptime.check({ url })).toContain('HTTPS');
    }
    expect(uptime.check({ url: 'example.org', minutes: 0 })).toContain('minute');
    expect(uptime.check({ url: 'example.org', failures: 1.5 })).toContain('failed');
});
