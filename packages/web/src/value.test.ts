import type { Happening } from '@sedge-hq/kit';
import { describe, expect, it } from 'vitest';
import { numeric, pickHtml, pickJson } from './pick';
import value from './value';

const fakeHost = () => {
    const memo = new Map<string, string>();
    const happened: Array<Happening> = [];
    const statuses: Array<string> = [];
    return {
        happened,
        statuses,
        host: {
            status: (line: string) => void statuses.push(line),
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
/** Answers each request with the next response, then the last one again. */
interface Seen {
    readonly method: string;
    readonly url: string;
    readonly headers: Headers;
    readonly body: string;
}
const serve = (answers: Array<() => Response>, seen: Array<Seen> = []) => {
    let i = 0;
    return Bun.serve({
        port: 0,
        fetch: async (request) => {
            seen.push({
                method: request.method,
                url: request.url,
                headers: request.headers,
                body: await request.text(),
            });
            return answers[Math.min(i++, answers.length - 1)]!();
        },
    });
};
const html = (body: string) => () =>
    new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8' } });
const json = (body: unknown) => () => Response.json(body);
const fast = 0.0002;

describe('numbers in text', () => {
    it('reads prices and counts as numbers, and leaves the rest as text', () => {
        expect(numeric('$1,299.00')).toBe(1299);
        expect(numeric(' 42 ')).toBe(42);
        expect(numeric('-3.5')).toBe(-3.5);
        expect(numeric('12,99 €')).toBe(12.99);
        expect(numeric('1.299,00 €')).toBe(1299);
        expect(numeric('1 299,50')).toBe(1299.5);
        expect(numeric('EUR 15')).toBe(15);
        expect(numeric('45%')).toBe(45);
        expect(numeric('1.2k')).toBe('1.2k');
        expect(numeric('In stock')).toBe('In stock');
        expect(numeric('3 left')).toBe('3 left');
        expect(numeric('1 2 3')).toBe('1 2 3');
        expect(numeric('1,2,3')).toBe('1,2,3');
    });
});

describe('picking a value', () => {
    it('reads the first element a selector matches, its text or an attribute', () => {
        const page = `<html><head><meta itemprop="price" content="19.99"></head><body>
            <div class="price"><span>$1,299</span>.00</div><div class="price">$5</div>
            <ul id="stock"><li>Red: 0</li><li>Green: <b>3 &amp; more</b></li></ul></body></html>`;
        expect(
            pickHtml(page, [
                '.price',
                'meta[itemprop="price"]@content',
                '#stock li:nth-child(2)',
                '.missing',
            ]),
        ).toEqual(['$1,299.00', '19.99', 'Green: 3 & more', undefined]);
    });

    it('says which selector it can’t use', () => {
        expect(() => pickHtml('<p>x</p>', ['li:last-child'])).toThrow(
            /Can't use the selector "li:last-child"/,
        );
    });

    it('follows a path into JSON', () => {
        const data = { data: { items: [{ price: 3 }, { price: 4 }] }, rates: { 'EUR.x': 2 } };
        expect(pickJson(data, 'data.items[1].price')).toBe(4);
        expect(pickJson(data, '$.data.items[0].price')).toBe(3);
        expect(pickJson(data, 'rates["EUR.x"]')).toBe(2);
        expect(pickJson(data, 'data.nothing.here')).toBeUndefined();
    });
});

describe('web-value', () => {
    it('learns the price first, then reports a change with the new and old value as numbers', async () => {
        const server = serve([
            html('<p class="price">$1,399.00</p>'),
            html('<p class="price">$1,399.00</p>'),
            html('<p class="price">$1,299.00</p>'),
        ]);
        const { host, happened } = fakeHost();
        const running = value.start(
            { url: server.url.href, select: '.price', minutes: fast },
            host,
        );
        await until(() => happened.length > 0);
        await running.stop();
        void server.stop(true);
        expect(happened).toEqual([
            {
                text: `${server.url.host} .price changed: 1399 → 1299.`,
                details: {
                    event: 'changed',
                    url: server.url.href,
                    value: 1299,
                    previous: 1399,
                },
            },
        ]);
    });

    it('POSTs a GraphQL query with the token, and reports only the fields that changed', async () => {
        const seen: Array<Seen> = [];
        const answer = (count: number, status: string) =>
            json({ data: { repo: { stars: count, status } } });
        const server = serve([answer(10, 'ok'), answer(10, 'ok'), answer(12, 'ok')], seen);
        const { host, happened } = fakeHost();
        const running = value.start(
            {
                url: server.url.href,
                body: '{"query": "{ repo { stars status } }"}',
                fields: ['stars = data.repo.stars', 'status = data.repo.status'],
                headers: ['X-Client: sedge-test'],
                token: 'abc',
                minutes: fast,
            },
            host,
        );
        await until(() => happened.length > 0);
        await running.stop();
        void server.stop(true);
        expect(seen[0]?.method).toBe('POST');
        expect(seen[0]?.headers.get('authorization')).toBe('Bearer abc');
        expect(seen[0]?.headers.get('x-client')).toBe('sedge-test');
        expect(seen[0]?.headers.get('content-type')).toBe('application/json');
        expect(JSON.parse(seen[0]!.body)).toEqual({ query: '{ repo { stars status } }' });
        expect(happened[0]).toEqual({
            text: `${server.url.host} changed: stars 10 → 12.`,
            details: {
                event: 'changed',
                url: server.url.href,
                value: { stars: 12, status: 'ok' },
                previous: { stars: 10, status: 'ok' },
                changed: ['stars'],
            },
        });
    });

    it('puts the token where {token} is, and not in an Authorization header too', async () => {
        const seen: Array<Seen> = [];
        const server = serve([json({ n: 1 })], seen);
        const { host, statuses } = fakeHost();
        const running = value.start(
            {
                url: `${server.url.href}?key={token}`,
                select: 'n',
                headers: ['X-Api-Key: {token}'],
                token: 'k1',
                minutes: fast,
            },
            host,
        );
        await until(() => statuses.length > 0);
        await running.stop();
        void server.stop(true);
        expect(new URL(seen[0]!.url).searchParams.get('key')).toBe('k1');
        expect(seen[0]?.headers.get('x-api-key')).toBe('k1');
        expect(seen[0]?.headers.get('authorization')).toBeNull();
    });

    it("sends a signed-in account's current token as a Bearer header, and says when it's refused", async () => {
        const seen: Array<Seen> = [];
        const server = serve(
            [json({ n: 1 }), json({ n: 1 }), () => new Response('expired', { status: 401 })],
            seen,
        );
        const { host } = fakeHost();
        const asked: Array<[string, ReadonlyArray<string>]> = [];
        const refused: Array<string> = [];
        let issued = 0;
        const running = value.start(
            {
                url: server.url.href,
                select: 'n',
                // Signed in to the user's own OAuth service: any provider will do.
                account: { account: 'acme', provider: 'acme' },
                minutes: fast,
            },
            {
                ...host,
                accessToken: async (account: string, scopes: ReadonlyArray<string>) => {
                    asked.push([account, scopes]);
                    return `acme-${++issued}`;
                },
                tokenRefused: (account: string) => void refused.push(account),
            },
        );
        await until(() => refused.length > 0);
        await running.stop();
        void server.stop(true);
        // A fresh token for each look: a refreshed one is used as soon as there is one.
        expect(seen.map((s) => s.headers.get('authorization')).slice(0, 3)).toEqual([
            'Bearer acme-1',
            'Bearer acme-2',
            'Bearer acme-3',
        ]);
        // The account's own scopes: the kind names none.
        expect(asked[0]).toEqual(['acme', []]);
        expect(refused[0]).toBe('acme');
        expect(value.fields.find((f) => f.name === 'account')).toMatchObject({
            account: [],
            anyProvider: true,
        });
    });

    it('takes a token or an account, not both', async () => {
        const { host, statuses } = fakeHost();
        const running = value.start(
            {
                url: 'http://127.0.0.1:9/',
                token: 'k1',
                account: { account: 'acme', provider: 'acme' },
                minutes: fast,
            },
            { ...host, accessToken: async () => 'acme-1' },
        );
        await until(() => statuses.length > 0);
        await running.stop();
        expect(statuses[0]).toMatch(/Give a token or an account, not both/);
    });

    it('says the site is down after the failures in a row, once, and when it is back', async () => {
        const down = () => new Response('nope', { status: 503 });
        const server = serve([
            json({ ok: 1 }),
            down,
            down,
            down,
            down,
            down,
            json({ ok: 1 }),
            json({ ok: 1 }),
        ]);
        const { host, happened } = fakeHost();
        const running = value.start(
            { url: server.url.href, select: 'ok', failures: 3, minutes: fast },
            host,
        );
        await until(() => happened.length >= 2);
        await Bun.sleep(50);
        await running.stop();
        void server.stop(true);
        expect(happened.map((h) => (h.details as { event: string }).event)).toEqual(['down', 'up']);
        expect(happened[0]?.text).toBe(
            `${server.url.host} is down: 503 Service Unavailable (3 failed looks in a row).`,
        );
        expect(happened[1]?.details).toMatchObject({ event: 'up', value: 1 });
    });
});
