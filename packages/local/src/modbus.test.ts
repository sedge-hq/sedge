import { once } from 'node:events';
import { type AddressInfo, createServer } from 'node:net';
import { expect, it } from 'vitest';
import { testHost } from '../../kit/test-host';
import modbus, { readValue } from './modbus';

const fakeMeter = async () => {
    const requests: Buffer[] = [];
    let reply: Buffer;
    const server = createServer((socket) => {
        socket.on('error', () => socket.destroy());
        socket.once('data', (request: Buffer) => {
            requests.push(request);
            const frame = reply;
            socket.write(frame.subarray(0, 5));
            setTimeout(() => socket.end(frame.subarray(5)), 5);
        });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return {
        point: {
            host: '127.0.0.1',
            port: (server.address() as AddressInfo).port,
            unit: 6,
            address: 261,
        },
        requests,
        answer: (parts: number[]) => {
            reply = Buffer.from([0, 1, 0, 0, 0, parts.length + 1, 6, ...parts]);
        },
        close: () => server.close(),
    };
};

it('only requests the chosen value, decodes split frames and rejects wrong or partial replies', async () => {
    const meter = await fakeMeter();
    const signal = new AbortController().signal;
    const p = meter.point;
    try {
        meter.answer([4, 4, 0, 0, 65, 72]);
        expect(
            await readValue({ ...p, kind: 'input', format: 'float32', swap: true }, signal),
        ).toBe(12.5);
        expect([...meter.requests[0]!]).toEqual([0, 1, 0, 0, 0, 6, 6, 4, 1, 5, 0, 2]);
        meter.answer([3, 2, 255, 211]);
        expect(await readValue({ ...p, format: 'int16', scale: 0.1 }, signal)).toBe(-4.5);
        meter.answer([1, 1, 1]);
        expect(await readValue({ ...p, kind: 'coil' }, signal)).toBe(true);
        meter.answer([2, 1, 0]);
        expect(await readValue({ ...p, kind: 'discrete' }, signal)).toBe(false);
        await expect(readValue(p, signal)).rejects.toThrow(/type|reply|complete/);
        meter.answer([131, 2]);
        await expect(readValue(p, signal)).rejects.toThrow(/rejected/);
        meter.answer([3, 2, 0]);
        await expect(readValue(p, signal)).rejects.toThrow(/length|complete/);
        await expect(
            readValue({ ...p, address: 65535, format: 'float32' }, signal),
        ).rejects.toThrow(/address/);
        await expect(readValue({ ...p, host: '192.0.2.1' }, signal)).rejects.toThrow(
            /private IPv4/,
        );
        expect(meter.requests.map((b) => b[7])).toEqual([4, 3, 1, 2, 3, 3, 3]);
    } finally {
        meter.close();
    }
});
it('baselines once, accumulates small changes across restarts and stays silent on steady readings', async () => {
    const meter = await fakeMeter();
    const h = testHost();
    try {
        for (const sample of [30, 31, 32, 32]) {
            meter.answer([3, 2, 0, sample]);
            h.statuses.length = 0;
            const running = modbus.start({ ...meter.point, scale: 0.1, change: 0.2 }, h.host);
            try {
                await h.until(() => h.statuses.some((s) => s.includes('Latest reading')));
                if (sample === 32) await h.until(() => h.events.length > 0);
            } finally {
                await running.stop();
            }
        }
        expect(h.events.map((e) => e.details)).toEqual([
            { kind: 'holding', address: 261, value: 3.2, previous: 3 },
        ]);
    } finally {
        meter.close();
    }
});

it('catches an invalid device and a reading that spans the last register before saving', () => {
    expect(modbus.check({ host: 'example.org', address: 1 })).toContain('private IPv4');
    expect(modbus.check({ host: 'meter.local', address: 65535, format: 'float32' })).toContain(
        'zero-based',
    );
    expect(modbus.check({ host: 'meter.local', address: 65535, format: 'uint16' })).toBeUndefined();
});
