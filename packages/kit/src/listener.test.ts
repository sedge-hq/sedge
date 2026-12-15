import { getEventListeners } from 'node:events';
import { expect, it } from 'vitest';
import { testHost } from '../test-host';
import { defineSignal } from './index';
import { deliveries, receiver } from './listener';

it('requires private addresses and an explicit sender list beyond loopback', () => {
    const local = receiver({}, 2525);
    expect(local.accepts('127.0.0.1')).toBe(true);
    expect(local.accepts('192.168.0.2')).toBe(false);
    const host = '192.168.0.9';
    const senders = ['192.168.0.2', '172.20.8.5'];
    expect(() => receiver({ host }, 2525)).toThrow('devices allowed');
    for (const h of [
        '0.0.0.0',
        '::',
        'localhost',
        '192.168.2.300',
        '172.32.4.5',
        '10.2.3.4.example',
    ]) {
        expect(() => receiver({ host: h, senders }, 2525)).toThrow('private IPv4');
        expect(() => receiver({ host, senders: [h] }, 2525)).toThrow('private IPv4');
    }
    const lan = receiver({ host, senders }, 2525);
    expect(lan.accepts('::ffff:192.168.0.2')).toBe(true);
    expect(lan.accepts('192.168.0.20')).toBe(false);
    expect(lan.accepts(undefined)).toBe(false);
});
it('limits pending deliveries, acknowledges them in order and unblocks senders on stop', async () => {
    const stop = new AbortController();
    const q = deliveries<string>(stop.signal, 2);
    const one = q.offer('one');
    const two = q.offer('two');
    expect(await q.offer('three')).toBe(false);
    const iter = q[Symbol.asyncIterator]();
    expect((await iter.next()).value).toBe('one');
    expect((await iter.next()).value).toBe('two');
    expect(await one).toBe(true);
    stop.abort();
    expect(await two).toBe(false);
    expect((await iter.next()).done).toBe(true);
});
it('releases pending deliveries on a listener error so the signal can restart', async () => {
    const q = deliveries<string>(new AbortController().signal);
    const pending = q.offer('one');
    q.fail(new Error('port in use'));
    expect(await pending).toBe(false);
    await expect(q[Symbol.asyncIterator]().next()).rejects.toThrow('port in use');
});
it('a poller can sleep thousands of times without retaining completed waits until shutdown', async () => {
    const host = testHost();
    const kind = defineSignal({
        name: 'poll',
        summary: 'poll',
        settings: {},
        async *watch(_, kit) {
            const before = getEventListeners(kit.signal, 'abort').length;
            for (let i = 0; i < 25; i++) await kit.sleep(1);
            yield { text: String(getEventListeners(kit.signal, 'abort').length - before) };
            await kit.sleep('1 minute');
        },
    });
    const task = kind.start({}, host.host);
    try {
        await host.until(() => !!host.events.length);
        expect(host.events[0]?.text).toBe('0');
    } finally {
        await task.stop();
    }
});
