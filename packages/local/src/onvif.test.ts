import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { testHost } from '../../kit/test-host';
import onvif, { readSoap } from './onvif';

const envelope = (inside: string) =>
    '<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://www.w3.org/2005/08/addressing" xmlns:t="urn:test"><s:Body>' +
    inside +
    '</s:Body></s:Envelope>';
const notice = (topic: string, op: string) =>
    '<t:NotificationMessage><t:Topic>tns:Sensor/' +
    topic +
    '</t:Topic><t:Message><t:Message UtcTime="2026-01-15T13:34:11Z" PropertyOperation="' +
    op +
    '"><t:Source><t:SimpleItem Name="Channel" Value="Door &amp; garden"/></t:Source><t:Data><t:SimpleItem Name="Active" Value="true"/></t:Data></t:Message></t:Message></t:NotificationMessage>';

it('keeps camera event metadata, filters topics and initial state, and ends the pull subscription on pause', async () => {
    const h = testHost();
    const calls: { path: string; body: string }[] = [];
    const camera = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        async fetch(req) {
            const body = await req.text();
            const url = new URL(req.url);
            calls.push({ path: url.pathname + url.search, body });
            if (url.pathname === '/onvif/device_service')
                return new Response(
                    envelope('<t:Events><t:XAddr>' + url.origin + '/events</t:XAddr></t:Events>'),
                );
            if (url.pathname === '/events')
                return new Response(
                    envelope(
                        '<t:SubscriptionReference><a:Address>/pull?subscription=2&amp;item=3</a:Address><a:ReferenceParameters><t:SubscriptionId>ab&amp;c</t:SubscriptionId></a:ReferenceParameters></t:SubscriptionReference>',
                    ),
                );
            return new Response(
                envelope(
                    body.includes('Unsubscribe')
                        ? '<t:UnsubscribeResponse/>'
                        : '<t:PullMessagesResponse>' +
                              notice('Doorbell', 'Initialized') +
                              notice('Other', 'Changed') +
                              notice('Doorbell', 'Changed') +
                              '</t:PullMessagesResponse>',
                ),
            );
        },
    });
    const password = 'camera-test-only';
    const task = onvif.start(
        {
            host: '127.0.0.1',
            port: camera.port,
            topics: ['bell'],
            user: 'Test & account',
            password,
        },
        h.host,
    );
    try {
        await h.until(() => h.events.length > 0);
    } finally {
        await task.stop();
        try {
            await h.until(() => calls.at(-1)?.body.includes('Unsubscribe') ?? false);
        } finally {
            await camera.stop(true);
        }
    }
    expect(calls.map((c) => c.path)).toEqual([
        '/onvif/device_service',
        '/events',
        '/pull?subscription=2&item=3',
        '/pull?subscription=2&item=3',
    ]);
    const seen = new Set<string>();
    for (const { body } of calls) {
        expect(body).not.toContain(password);
        expect(body).toContain('Test &amp; account');
        const nonce = /<wsse:Nonce [^>]+>([^<]+)/.exec(body)![1]!;
        const created = /<u:Created>([^<]+)/.exec(body)![1]!;
        expect(body).toContain(
            createHash('sha1')
                .update(Buffer.from(nonce, 'base64'))
                .update(created)
                .update(password)
                .digest('base64'),
        );
        seen.add(nonce);
    }
    expect(seen.size).toBe(calls.length);
    expect(calls[2]!.body).toContain('IsReferenceParameter="true">ab&amp;c');
    expect(h.events).toHaveLength(1);
    expect(h.events[0]?.details).toMatchObject({
        topic: 'Sensor/Doorbell',
        data: { Active: 'true' },
        source: { Channel: 'Door & garden' },
    });
    expect(h.messages).toEqual([]);
});

it('does not send the account to a different endpoint or put the XML response into status messages', async () => {
    const h = testHost();
    const calls: string[] = [];
    const camera = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch(req) {
            calls.push(req.url);
            return new Response(
                envelope('<t:Events><t:XAddr>http://other.invalid/events</t:XAddr></t:Events>'),
            );
        },
    });
    const task = onvif.start(
        { host: '127.0.0.1', port: camera.port, user: 'reader', password: 'for-the-test' },
        h.host,
    );
    try {
        await h.until(() => h.statuses.some((s) => s.includes('another address')));
        expect(calls).toHaveLength(1);
        expect(h.statuses.join(' ')).not.toMatch(/other\.invalid|for-the-test/);
    } finally {
        await task.stop();
        await camera.stop(true);
    }
    expect(() => readSoap('<!DOCTYPE Envelope><Envelope/>')).toThrow(/Unexpected camera/);
    expect(() => readSoap(envelope('<s:Fault>raw response</s:Fault>'))).toThrow(/declined/);
});
