import { defineSignal } from '@sedge-hq/kit';
import { expect, it } from 'vitest';
import { testHost } from '../../kit/test-host';
import statuspage, { pageOrigin, canonicalOrigin } from './statuspage';
import forecast, { coordinates, weather } from './weather';

it('keeps the Statuspage API path on a www redirect and refuses redirects to unrelated servers', () => {
    const base = 'https://githubstatus.com';
    expect(canonicalOrigin(base, 'https://www.githubstatus.com')).toBe(
        'https://www.githubstatus.com',
    );
    expect(canonicalOrigin(base, 'http://www.githubstatus.com')).toBeUndefined();
    expect(canonicalOrigin(base, 'https://www.githubstatus.com.example')).toBeUndefined();
    expect(canonicalOrigin(base, 'https://www.githubstatus.com:1234')).toBeUndefined();
});

it('reports each incident change once including recovery, without announcing previous outages or loading a pasted incident link', async () => {
    let incidents = [
        {
            id: 'one',
            name: 'Video calls',
            status: 'resolved',
            incident_updates: [{ id: 'done', body: 'Fixed' }],
        },
    ];
    const urls: string[] = [];
    const page = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        fetch(req) {
            urls.push(new URL(req.url).pathname);
            return Response.json({ incidents });
        },
    });
    const h = testHost();
    const check = async () => {
        h.statuses.length = 0;
        const run = statuspage.start({ url: page.url + 'incidents/older?share=x' }, h.host);
        try {
            await h.until(() => h.statuses.some((s) => s.startsWith('Watching')));
        } finally {
            await run.stop();
        }
    };
    try {
        await check();
        expect(h.events).toEqual([]);
        incidents.unshift({
            id: 'two',
            name: 'Chat',
            status: 'investigating',
            incident_updates: [{ id: 'opened', body: 'Messages delayed' }],
        });
        await check();
        await check();
        incidents[0]!.incident_updates.unshift({ id: 'fixed', body: 'Messages flowing again' });
        incidents[0]!.status = 'resolved';
        await check();
        expect(h.events.map((e) => e.details)).toMatchObject([
            { status: 'investigating', update: 'Messages delayed' },
            { status: 'resolved', update: 'Messages flowing again' },
        ]);
        expect([...new Set(urls)]).toEqual(['/api/v2/incidents.json']);
        expect(pageOrigin('githubstatus.com')).toBe('https://githubstatus.com');
        expect(() => pageOrigin('https://me:test@example.org/')).toThrow(/public/);
    } finally {
        await page.stop(true);
    }
});

it('uses town-level coordinates, caches forecasts and sends one alert as the rain window approaches', async () => {
    const h = testHost();
    const start = Date.parse('2026-04-12T03:00:00Z');
    const hour = 3600000;
    let now = start;
    const calls: Request[] = [];
    const get = async (url: string, init: RequestInit) => {
        calls.push(new Request(url, init));
        if (calls.length > 1) return new Response(null, { status: 304 });
        const timeseries = Array.from({ length: 13 }, (_, i) => ({
            time: new Date(start + i * hour).toISOString(),
            data: {
                instant: { details: { air_temperature: 14.5 } },
                next_1_hours: { details: { precipitation_amount: i === 4 || i === 10 ? 2 : 0 } },
            },
        }));
        return Response.json(
            { properties: { timeseries } },
            {
                headers: {
                    'last-modified': new Date(start).toUTCString(),
                    expires: new Date(start + 5 * hour).toUTCString(),
                },
            },
        );
    };
    const kind = defineSignal({
        name: 'forecast',
        summary: 'Forecast',
        settings: {},
        watch: (_, kit) => weather({ location: '51.50678,-0.1234' }, kit, get, () => now),
    });
    const check = async (at: number) => {
        now = start + at * hour;
        h.statuses.length = 0;
        const run = kind.start({}, h.host);
        try {
            await h.until(() => h.statuses.some((s) => s.includes('MET Norway')));
        } finally {
            await run.stop();
        }
    };
    await check(0);
    expect(h.events).toHaveLength(0);
    await check(2);
    await check(3);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toMatch(/\?lat=51\.51&lon=-0\.12$/);
    expect(calls[0]!.headers.get('user-agent')).toContain('sedge.sh');
    expect(h.events).toHaveLength(1);
    expect(h.events[0]!.details).toMatchObject({
        precipitationMm: 2,
        celsius: 14.5,
        condition: 'Rain or snow',
    });
    expect(JSON.stringify(h.events)).not.toContain('51.51');
    expect(h.events[0]!.text).toContain('CC BY 4.0');
    await check(6);
    await check(8);
    expect(calls[1]!.headers.get('if-modified-since')).toBe(new Date(start).toUTCString());
    expect(h.events).toHaveLength(2);
    expect(() => coordinates('91, 0')).toThrow(/latitude/);
    expect(() => coordinates('123.44, -450')).toThrow(/latitude/);
});

it('explains how to correct a forecast or status page before enabling the watch', () => {
    expect(forecast.check({ location: 'London' })).toContain('latitude');
    expect(forecast.check({ location: '-33.87, 151.21', hours: 25 })).toContain('24 hours');
    expect(
        forecast.check({
            location: '-33.87, 151.21',
            condition: 'Temperature below',
            threshold: -5,
        }),
    ).toBeUndefined();
    expect(statuspage.check({ url: 'http://www.example.org' })).toContain('HTTPS');
});
