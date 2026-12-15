import { defineSignal, type Plugin } from '@sedge-hq/kit';
import { expect, it } from 'vitest';
import { testHost } from '../../kit/test-host';
import { bluesky, profileName } from './bluesky';
import { version, packageName } from './npm-version';
import home from './home-assistant';

function restart(kind: Plugin, settings: Record<string, string> = {}) {
    const h = testHost();
    return {
        ...h,
        async check() {
            h.statuses.length = 0;
            const run = kind.start(settings, h.host);
            try {
                await h.until(() => h.statuses.some((s) => s.startsWith('Watching')));
            } finally {
                await run.stop();
            }
        },
    };
}

it('follows original public Bluesky posts by handle without sending search words, forwarding a reply or replaying old posts', async () => {
    expect(profileName('@BSKY.app')).toBe('bsky.app');
    expect(() => profileName('https://other.example/profile/bsky.app')).toThrow('public profile');
    expect(() => profileName('https://bsky.app/profile/a.test/post/key')).toThrow();
    const entry = (id: string, text: string) => ({
        post: {
            uri: 'at://did:plc:test/app.bsky.feed.post/' + id,
            author: { handle: 'bsky.app', did: 'did:plc:test' },
            record: { text },
        },
    });
    const old = entry('1', 'Books for sale');
    const found = entry('2', 'BOOKS I loved');
    const calls: Request[] = [];
    const kind = defineSignal({
        name: 'news',
        summary: 'News',
        settings: {},
        watch: (_, kit) =>
            bluesky(
                { profile: 'https://bsky.app/profile/bsky.app?share=example', contains: 'books' },
                kit,
                async (url, init) => {
                    calls.push(new Request(url, init));
                    return Response.json({
                        feed:
                            calls.length === 1
                                ? [old]
                                : [
                                      found,
                                      found,
                                      { ...entry('3', 'books'), reason: {} },
                                      { ...entry('4', 'books'), reply: {} },
                                      entry('5', 'garden'),
                                      old,
                                  ],
                    });
                },
            ),
    });
    const h = restart(kind);
    await h.check();
    expect(h.events).toEqual([]);
    await h.check();
    await h.check();
    expect(h.events).toMatchObject([
        { details: { url: 'https://bsky.app/profile/bsky.app/post/2', text: 'BOOKS I loved' } },
    ]);
    expect(calls[0]?.url).toBe(
        'https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=bsky.app&filter=posts_no_replies&limit=100',
    );
    expect(calls[0]?.headers.get('authorization')).toBeNull();
});

it('tracks one scoped npm tag through upgrades and rollbacks without a local package manager', async () => {
    expect(packageName('https://www.npmjs.com/package/@sedge-hq/kit/v/1.0.0')).toBe(
        '@sedge-hq/kit',
    );
    expect(() => packageName('@sedge-hq/kit@1.0.0')).toThrow();
    expect(() => packageName('https://example.com/package/library')).toThrow();
    const releases = ['1.0.0', '1.0.0', '2.0.0', '1.0.0', '2.0.0'];
    const calls: string[] = [];
    const kind = defineSignal({
        name: 'updates',
        summary: 'Updates',
        settings: {},
        watch: (_, kit) =>
            version({ package: '@sedge-hq/kit', tag: 'next' }, kit, async (url) => {
                calls.push(url);
                return Response.json({
                    name: '@sedge-hq/kit',
                    version: releases.shift(),
                    scripts: { install: 'irrelevant' },
                });
            }),
    });
    const h = restart(kind);
    for (let i = 0; i < 5; i++) await h.check();
    expect(h.events.map((e) => e.details)).toMatchObject(
        ['2.0.0', '1.0.0', '2.0.0'].map((version) => ({ version })),
    );
    expect(h.events[0]?.details).toMatchObject({
        previous: '1.0.0',
        tag: 'next',
        url: 'https://www.npmjs.com/package/@sedge-hq/kit/v/2.0.0',
    });
    expect(new Set(calls)).toEqual(new Set(['https://registry.npmjs.org/%40sedge-hq%2Fkit/next']));
});

it('returns only changes to the selected Home Assistant state, keeping private attributes out of events and storage', async () => {
    const received: (string | null)[][] = [];
    const states = ['off', 'on', 'on', 'off', 'on'];
    const entity = 'binary_sensor.front_door';
    const server = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        fetch(req) {
            received.push([req.method, req.headers.get('authorization'), req.url]);
            return Response.json({
                entity_id: entity,
                state: states.shift(),
                last_changed: 'instant' + received.length,
                attributes: { latitude: 0, secret: 'private-value' },
            });
        },
    });
    const settings = { server: server.url + 'home', token: 'demo-key', entity, state: 'on' };
    try {
        expect(() =>
            home.start({ ...settings, server: 'http://example.net' }, testHost().host),
        ).toThrow('HTTPS');
        expect(() => home.start({ ...settings, entity: '../states' }, testHost().host)).toThrow(
            'entity',
        );
        const h = restart(home, settings);
        for (let i = 0; i < 5; i++) await h.check();
        expect(h.events.map((e) => e.key)).toEqual([entity + ':instant2', entity + ':instant5']);
        expect(h.events[0]?.details).toEqual({
            entity,
            previous: 'off',
            state: 'on',
            at: 'instant2',
        });
        expect(JSON.stringify([h.events, ...h.memo])).not.toMatch(/demo-key|private-value/);
        expect(received).toEqual(
            Array(5).fill(['GET', 'Bearer demo-key', server.url + 'home/api/states/' + entity]),
        );
    } finally {
        await server.stop(true);
    }
});
