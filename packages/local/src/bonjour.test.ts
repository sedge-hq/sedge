import { createSocket } from 'node:dgram';
import { once } from 'node:events';
import { it, expect } from 'vitest';
import { testHost } from '../../kit/test-host';
import { advertised, instanceName } from './bonjour';
import { presence } from './presence';

it('asks for one named printer and waits for its live SRV answer, ignoring wrong, missing or expired records', async () => {
    const server = createSocket('udp4');
    server.bind(0, '127.0.0.1');
    await once(server, 'listening');
    const destination = { address: '127.0.0.1', port: server.address().port, timeout: 250 };
    const signal = new AbortController().signal;
    const queries: Buffer[] = [];
    let available = false;
    server.on('message', (query, client) => {
        queries.push(query);
        // Echo the question, with a compressed owner and the host printer.local.
        const reply = Buffer.concat([
            query,
            Buffer.from([0xc0, 12, 0, 33, 0, 1, 0, 0, 0, 10, 0, 21, 0, 0, 0, 0, 2, 119, 7]),
            Buffer.from('printer'),
            Buffer.from([5]),
            Buffer.from('local'),
            Buffer.from([0]),
        ]);
        reply.writeUInt16BE(0x8400, 2);
        reply.writeUInt16BE(1, 6);
        const send = (packet: Buffer) => server.send(packet, client.port, client.address);
        // A truncated answer, a mismatched question and a record for a different owner.
        send(reply.subarray(0, reply.length - 1));
        const wrong = Buffer.from(reply);
        wrong[13] = 0x66;
        send(wrong);
        const other = Buffer.from(reply);
        other[query.length + 1] = 24;
        send(other);
        const loop = Buffer.from(reply);
        loop[query.length + 1] = query.length;
        send(loop);
        const expired = Buffer.from(reply);
        expired[query.length + 9] = 0;
        send(expired);
        const different = Buffer.from(reply);
        different.writeUInt16BE((query.readUInt16BE(0) + 1) % 65536, 0);
        send(different);
        if (available) send(reply);
    });
    try {
        expect(await advertised('Studio 2.0', 'AirPrint printer', signal, destination)).toBe(false);
        expect(queries[0]!.subarray(12)).toEqual(
            Buffer.concat([
                Buffer.from([10]),
                Buffer.from('Studio 2.0'),
                Buffer.from([4]),
                Buffer.from('_ipp'),
                Buffer.from([4]),
                Buffer.from('_tcp'),
                Buffer.from([5]),
                Buffer.from('local'),
                Buffer.from([0, 0, 33, 0, 1]),
            ]),
        );
        available = true;
        expect(
            await advertised('Studio 2.0', 'AirPrint printer', signal, {
                ...destination,
                timeout: 1500,
            }),
        ).toBe(true);
        expect(queries).toHaveLength(2);
        const cancel = new AbortController();
        const run = advertised('Desk', 'AirPrint printer', cancel.signal, destination);
        cancel.abort();
        expect(await run).toBe(false);
    } finally {
        server.close();
    }
});

it('does not announce that a printer disappeared when the computer itself is offline', async () => {
    const h = testHost();
    let online = true;
    let checks = 0;
    const plugin = presence({
        platform: 'win32',
        connected: () => online,
        run: async () => {
            throw new Error('unexpected ping');
        },
        lookup: async () => undefined,
        advertised: async () => {
            checks++;
            return true;
        },
    });
    const run = async () => {
        h.statuses.length = 0;
        const watch = plugin.start({ device: 'Desk', events: 'AirPrint printer', away: 0 }, h.host);
        try {
            await h.until(() => h.statuses.length > 0);
        } finally {
            await watch.stop();
        }
    };
    await run();
    online = false;
    await run();
    expect(h.statuses.at(-1)).toContain('reconnect');
    online = true;
    await run();
    expect(h.events).toEqual([]);
    expect(checks).toBe(2);
});

it('remembers the last service across restarts and never treats a different device as an arrival', async () => {
    const h = testHost();
    let here = false;
    const probes: string[] = [];
    const plugin = presence({
        platform: 'linux',
        run: async () => {
            throw new Error('Unexpected system command');
        },
        lookup: async () => {
            throw new Error('Unexpected name lookup');
        },
        advertised: async (name, service) => {
            probes.push(service + ' ' + name);
            return here;
        },
    });
    const run = async (device: string) => {
        h.statuses.length = 0;
        const watch = plugin.start({ device, events: 'AirPlay device', away: 0 }, h.host);
        try {
            await h.until(() => h.statuses.some((s) => s.startsWith(device)));
        } finally {
            await watch.stop();
        }
    };
    const name = 'Dining room';
    await run(name);
    here = true;
    await run(name);
    await run(name);
    here = false;
    await run(name);
    here = true;
    await run('Kitchen');
    expect(probes.at(-1)).toBe('AirPlay device Kitchen');
    expect(h.events.map((e) => e.details)).toEqual([
        { service: 'AirPlay device', name, device: name, event: 'joined', present: true },
        {
            service: 'AirPlay device',
            name,
            device: name,
            event: 'left',
            present: false,
            lastSeen: expect.any(String),
        },
    ]);
    expect(plugin.check({})).toContain('address');
    expect(
        plugin.check({ events: 'AirPlay device', device: ' ', mac: '01:02:03:04:05:06' }),
    ).toContain('Bonjour');
    expect(
        plugin.check({ events: 'AirPrint printer', device: 'printer', mac: '01:02:03:04:05:06' }),
    ).toContain('advertised');
    expect(plugin.check({ events: 'AirPlay device', device: 'é'.repeat(32) })).toContain('63');
    expect(instanceName('Cafe\u0301')).toEqual('Café');
});
