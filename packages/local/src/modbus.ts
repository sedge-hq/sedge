import { defineSignal, field, type Settings } from '@sedge-hq/kit';
import { connect } from 'node:net';
import { checkDevice, device } from './device';

const operations = { coil: 1, discrete: 2, holding: 3, input: 4 } as const;
const settings = {
    host: field.text('The private IPv4 address or .local name of your meter or sensor.'),
    address: field.number(
        'The zero-based address from the device manual. For holding register 40001, enter 0.',
    ),
    kind: field.optional(
        field.oneOf(
            ['holding', 'input', 'coil', 'discrete'],
            'What to read. Defaults to a holding register.',
        ),
    ),
    format: field.optional(
        field.oneOf(
            ['uint16', 'int16', 'uint32', 'int32', 'float32'],
            'Number format from the device manual. Defaults to an unsigned 16-bit number.',
        ),
    ),
    scale: field.optional(
        field.number('Multiply the reading by this number. For tenths of a degree use 0.1.'),
    ),
    change: field.optional(
        field.number('Smallest change to report, after scaling. Defaults to any change.'),
    ),
    unit: field.optional(field.number('Device ID from 0 to 255. Defaults to 1.')),
    port: field.optional(field.number('Modbus TCP port. Defaults to 502.')),
    swap: field.optional(field.flag('Read the low word first for 32-bit measurements.')),
    seconds: field.optional(field.number('Seconds between readings. Defaults to 30, at least 2.')),
};
type Reading = Settings<typeof settings>;

function reading(s: Reading) {
    checkDevice(s.host, s.port ?? 502);
    const { address, unit = 1, kind = 'holding', format = 'uint16', scale = 1 } = s;
    const op = operations[kind];
    const bit = op === 1 || op === 2;
    const count = !bit && format.endsWith('32') ? 2 : 1;
    if (!Number.isInteger(address) || address < 0 || address + count > 65536)
        throw new Error('Check the zero-based address in the device manual.');
    if (!Number.isInteger(unit) || unit < 0 || unit > 255)
        throw new Error('The device ID must be from 0 to 255.');
    if (!Number.isFinite(scale) || !scale) throw new Error('Use a nonzero scale.');
    const change = s.change ?? 0;
    if (!Number.isFinite(change) || change < 0)
        throw new Error('Choose a minimum change of zero or more.');
    return { address, unit, format, scale, op, bit, count };
}

/** Read one value at one address, using only the four read operations. One transaction per connection. */
export async function readValue(s: Reading, signal: AbortSignal) {
    const { address, unit, format, scale, op, bit, count } = reading(s);
    const target = await device(s.host, s.port ?? 502);
    signal.throwIfAborted();
    const request = Buffer.from([
        0,
        1,
        0,
        0,
        0,
        6,
        unit,
        op,
        address >> 8,
        address & 255,
        0,
        count,
    ]);
    const bytes = bit ? 1 : 2 * count;
    const reply = await new Promise<Buffer>((resolve, reject) => {
        const socket = connect(target, () => socket.write(request));
        const timeout = setTimeout(
            () => socket.destroy(new Error('The meter did not answer within 5 seconds.')),
            5_000,
        );
        const stop = () => {
            socket.destroy();
        };
        signal.addEventListener('abort', stop, { once: true });
        const frame = Buffer.alloc(9 + bytes);
        let read = 0;
        socket.on('data', (chunk: Buffer) => {
            if (chunk.length + read > frame.length)
                return socket.destroy(new Error('Unexpected meter reply.'));
            read += chunk.copy(frame, read);
            if (read < 9) return;
            if (frame.readUInt16BE(0) !== 1 || frame.readUInt16BE(2) !== 0 || frame[6] !== unit) {
                socket.destroy(new Error('The reply did not match this meter.'));
            } else if (frame[7] === (op | 128)) {
                socket.destroy(
                    new Error(
                        'The meter rejected this reading (code ' +
                            frame[8] +
                            '). Check the address and type.',
                    ),
                );
            } else if (
                frame[7] !== op ||
                frame.readUInt16BE(4) !== bytes + 3 ||
                frame[8] !== bytes
            ) {
                socket.destroy(
                    new Error(
                        'The meter returned a different type or length. Check the number format.',
                    ),
                );
            } else if (read === frame.length) {
                resolve(frame.subarray(9));
                socket.destroy();
            }
        });
        socket.on('error', reject);
        socket.once('close', () => {
            clearTimeout(timeout);
            signal.removeEventListener('abort', stop);
            reject(new Error('The meter disconnected before sending a complete reading.'));
        });
    });
    if (bit) return Boolean(reply[0]! & 1);
    const data =
        s.swap && count === 2 ? Buffer.concat([reply.subarray(2), reply.subarray(0, 2)]) : reply;
    const value =
        scale *
        {
            uint16: () => data.readUInt16BE(),
            int16: () => data.readInt16BE(),
            uint32: () => data.readUInt32BE(),
            int32: () => data.readInt32BE(),
            float32: () => data.readFloatBE(),
        }[format]();
    if (!Number.isFinite(value))
        throw new Error('This reading is not a number. Check the number format.');
    return Number(value.toPrecision(12));
}

export default defineSignal({
    name: 'modbus',
    summary: 'changes in a meter or sensor reading using read-only Modbus TCP',
    settings,
    validate: reading,
    async *watch(s, kit) {
        const change = s.change ?? 0;
        const signature = JSON.stringify([
            s.host,
            s.port,
            s.unit,
            s.address,
            s.kind,
            s.format,
            s.swap,
            s.scale,
        ]);
        const saved = await kit.memo.get('reading');
        const last = saved
            ? (JSON.parse(saved) as { signature: string; value: number | boolean })
            : undefined;
        let previous = last?.signature === signature ? last.value : undefined;
        while (!kit.signal.aborted) {
            const value = await readValue(s, kit.signal);
            kit.status('Latest reading: ' + value);
            if (
                previous !== value &&
                (typeof value !== 'number' ||
                    typeof previous !== 'number' ||
                    Number(Math.abs(value - previous).toPrecision(12)) >= change)
            ) {
                if (previous !== undefined)
                    yield {
                        text: 'Meter reading changed from ' + previous + ' to ' + value + '.',
                        details: { kind: s.kind ?? 'holding', address: s.address, value, previous },
                    };
                previous = value;
                await kit.memo.set('reading', JSON.stringify({ signature, value }));
            }
            await kit.sleep(1000 * Math.max(2, s.seconds ?? 30));
        }
    },
});
