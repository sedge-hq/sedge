import { once } from 'node:events';
import { type AddressInfo, createServer } from 'node:net';
import { expect, it } from 'vitest';
import { testHost } from '../../kit/test-host';
import modbus, { readValue } from './modbus';

const fakeMeter = async () => {
    const requests: Buffer[] = [];
    const answers = new Map<number, Buffer>();
    let reply: Buffer;
    const server = createServer((socket) => {
        socket.on('error', () => socket.destroy());
        socket.once('data', (request: Buffer) => {
            requests.push(request);
            const frame = answers.get(request.readUInt16BE(8)) ?? reply;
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
        answer: (parts: number[], address?: number) => {
            const frame = Buffer.from([0, 1, 0, 0, 0, parts.length + 1, 6, ...parts]);
            if (address !== undefined) answers.set(address, frame);
            else reply = frame;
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

it('keeps each named reading independent across reordering and a failed reading', async () => {
    const meter = await fakeMeter();
    const h = testHost();
    const sample = async (addresses: string[]) => {
        h.statuses.length = 0;
        const watch = modbus.start({ ...meter.point, addresses, change: 2 }, h.host);
        try {
            await h.until(() => h.statuses.some((text) => text.includes('Address 261')));
        } finally {
            await watch.stop();
        }
    };
    const a = ['Kitchen=5', 'Patio=8'];
    const b = ['Outside=8', 'Kitchen=5'];
    try {
        meter.answer([3, 2, 0, 10]);
        meter.answer([3, 2, 0, 20], 5);
        meter.answer([3, 2, 0, 30], 8);
        await sample(a);
        meter.answer([3, 2, 0, 11]);
        meter.answer([131, 2], 5);
        meter.answer([3, 2, 0, 33], 8);
        await sample(b);
        expect(h.statuses.at(-1)).toContain('Kitchen — The meter rejected');
        meter.answer([3, 2, 0, 12]);
        meter.answer([3, 2, 0, 18], 5);
        await sample(b);
        await sample(a);
        expect(h.events.map((e) => e.details)).toEqual([
            { kind: 'holding', label: 'Outside', address: 8, previous: 30, value: 33 },
            { kind: 'holding', label: 'Address 261', address: 261, previous: 10, value: 12 },
            { kind: 'holding', label: 'Kitchen', address: 5, previous: 20, value: 18 },
        ]);
        expect(meter.requests.map((r) => r.readUInt16BE(8))).toEqual([
            261, 5, 8, 261, 8, 5, 261, 8, 5, 261, 5, 8,
        ]);
        expect(meter.requests.every((r) => r[7] === 3 && r.readUInt16BE(10) === 1)).toBe(true);
    } finally {
        meter.close();
    }
});

it('validates all additional readings before making a connection', () => {
    const point = { host: 'meter.local', address: 1, format: 'float32' };
    expect(
        modbus.check({ ...point, addresses: ['Outlet=1 coil', 'Room=65535 int16'] }),
    ).toBeUndefined();
    expect(modbus.check({ ...point, addresses: ['Outlet=1 coil int16'] })).toContain('on or off');
    expect(modbus.check({ ...point, addresses: ['Outlet=2 scale=0'] })).toContain('nonzero');
    expect(modbus.check({ ...point, addresses: ['Room=2 scale=0.1 scale=0.2'] })).toContain(
        'only once',
    );
    expect(modbus.check({ ...point, addresses: ['Room=2 change=-1'] })).toContain('minimum change');
    expect(modbus.check({ ...point, addresses: ['Room=2 float'] })).toContain('Unknown reading');
    expect(modbus.check({ ...point, addresses: ['Room=2', 'room=8'] })).toContain('different name');
    expect(modbus.check({ ...point, addresses: ['Kitchen=65535'] })).toContain('zero-based');
    expect(modbus.check({ ...point, addresses: ['A=001'] })).toContain('only once');
    expect(modbus.check({ ...point, addresses: ['not a number'] })).toContain('zero-based');
    expect(modbus.check({ ...point, addresses: Array(32).fill('4') })).toContain('at most');
});

it('uses each reading’s own kind, representation, scale and threshold on one device', async () => {
    const meter = await fakeMeter();
    const h = testHost();
    const sample = async () => {
        h.statuses.length = 0;
        const watch = modbus.start(
            {
                ...meter.point,
                change: 20,
                addresses: [
                    'Patio=9 input int16 scale=0.1 change=0.5',
                    'Light=5 coil',
                    'Roof=8 float32 swap change=1',
                ],
            },
            h.host,
        );
        try {
            await h.until(() => h.statuses.some((text) => text.includes('Roof ')));
        } finally {
            await watch.stop();
        }
    };
    try {
        meter.answer([3, 2, 0, 10]);
        meter.answer([4, 2, 255, 211], 9);
        meter.answer([1, 1, 0], 5);
        meter.answer([3, 4, 0, 0, 65, 72], 8);
        await sample();
        expect(h.events).toEqual([]);
        meter.answer([3, 2, 0, 11]);
        meter.answer([4, 2, 255, 215], 9);
        meter.answer([1, 1, 1], 5);
        meter.answer([3, 4, 0, 0, 65, 88], 8);
        await sample();
        meter.answer([4, 2, 255, 216], 9);
        await sample();
        expect(h.events.map((e) => e.details)).toEqual([
            { kind: 'coil', address: 5, label: 'Light', previous: false, value: true },
            { kind: 'holding', address: 8, label: 'Roof', previous: 12.5, value: 13.5 },
            { kind: 'input', address: 9, label: 'Patio', previous: -4.5, value: -4 },
        ]);
    } finally {
        meter.close();
    }
});

it('tracks separate baselines up to the last of 32 readings without flooding the status line', async () => {
    const meter = await fakeMeter();
    const h = testHost();
    const sample = async () => {
        h.statuses.length = 0;
        const watch = modbus.start(
            {
                ...meter.point,
                addresses: Array.from({ length: 31 }, (_, i) => 'Reading ' + i + '=' + i),
            },
            h.host,
        );
        try {
            await h.until(() => h.statuses.includes('32 of 32 readings available'));
        } finally {
            await watch.stop();
        }
    };
    try {
        meter.answer([3, 2, 0, 10]);
        await sample();
        meter.answer([3, 2, 0, 20], 30);
        await sample();
        expect(h.events.map((e) => e.details)).toEqual([
            { kind: 'holding', label: 'Reading 30', address: 30, previous: 10, value: 20 },
        ]);
    } finally {
        meter.close();
    }
});
