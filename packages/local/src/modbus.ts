import { defineSignal, field, type Settings } from '@sedge-hq/kit';
import { connect } from 'node:net';
import { checkDevice, device } from './device';

const operations = { coil: 1, discrete: 2, holding: 3, input: 4 } as const;
const formats = ['uint16', 'int16', 'uint32', 'int32', 'float32'] as const;
const settings = {
    host: field.text('The private IPv4 address or .local name of your meter or sensor.'),
    address: field.number(
        'The zero-based address from the device manual. For holding register 40001, enter 0.',
    ),
    addresses: field.optional(
        field.list(
            'Add up to 31 readings, separated by commas. They inherit the settings below unless you specify their own, like Kitchen=5, Patio=8 input int16 scale=0.1.',
        ),
    ),
    kind: field.optional(
        field.oneOf(
            ['holding', 'input', 'coil', 'discrete'],
            'What to read. Defaults to a holding register.',
        ),
    ),
    format: field.optional(
        field.oneOf(
            [...formats],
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

/** Each extra point inherits the form's settings. A label and overrides are optional.
 * For example, "Kitchen=5 input int16 scale=0.1 change=0.5, Front door=8 coil". */
function extraReading(s: Reading, raw: string) {
    const item = raw.trim();
    const match = /^(?:(?!\d+\s+[a-zA-Z]+=)([^=,]{1,48})=\s*)?(\d{1,5})(?:\s+(.+))?$/u.exec(item);
    if (!match || (match[1] && !match[1].trim()))
        throw new Error('Use a zero-based address like 5, or give it a label like Kitchen=5.');
    const point = { ...s, address: Number(match[2]) };
    const seen = new Set<string>();
    function claim(option: string) {
        if (seen.has(option)) throw new Error('Set ' + option + ' only once per reading.');
        seen.add(option);
    }
    for (const option of match[3]?.split(/\s+/) ?? []) {
        const kind = Object.keys(operations).find((k) => k === option);
        const format = formats.find((f) => f === option);
        const number = /^(scale|change)=([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)$/i.exec(
            option,
        );
        if (kind) {
            claim('kind');
            point.kind = kind as keyof typeof operations;
        } else if (format) {
            claim('format');
            point.format = format;
        } else if (option === 'swap' || option === 'noswap') {
            claim('swap');
            point.swap = option === 'swap';
        } else if (number) {
            const key = number[1]!.toLowerCase();
            claim(key);
            if (key === 'scale') point.scale = Number(number[2]);
            else point.change = Number(number[2]);
        } else
            throw new Error(
                'Unknown reading option. Try Kitchen=5 input int16 scale=0.1 change=0.5.',
            );
    }
    if ((point.kind === 'coil' || point.kind === 'discrete') && [...seen].some((k) => k !== 'kind'))
        throw new Error('A coil or discrete input is on or off. Leave out its number options.');
    return { point, label: match[1]?.trim() };
}

function measurements(s: Reading) {
    if ((s.addresses?.length ?? 0) > 31) throw new Error('Add at most 31 more readings.');
    const points = [
        { point: s, label: undefined },
        ...(s.addresses ?? []).map((item) => extraReading(s, item)),
    ];
    const keys = new Set<string>();
    const labels = new Set<string>();
    return points.map(({ point, label }) => {
        const { op, address } = reading(point);
        const key = op + '/' + address;
        if (keys.has(key)) throw new Error('Use each address only once per kind of reading.');
        keys.add(key);
        const fallback = points.some((p) => p.point !== point && p.point.address === address)
            ? (point.kind ?? 'holding') + ' ' + address
            : 'Address ' + address;
        const name = label ?? (points.length === 1 ? 'Meter reading' : fallback);
        if (labels.has(name.toLowerCase())) throw new Error('Give each reading a different name.');
        labels.add(name.toLowerCase());
        // Leave the signature compatible with single and same-format groups.
        const signature = JSON.stringify([
            point.host,
            point.port,
            point.unit,
            address,
            point.kind,
            point.format,
            point.swap,
            point.scale,
        ]);
        return { point, signature, label: name };
    });
}

type Measurement = { signature: string; value?: number | boolean };

export default defineSignal({
    name: 'modbus',
    summary: 'changes in a meter or sensor reading using read-only Modbus TCP',
    settings,
    validate: measurements,
    async *watch(s, kit) {
        const points = measurements(s);
        let saved = await kit.memo.get('reading');
        // Older versions saved a single measurement. Reordering or relabelling readings
        // must never compare one sensor with another.
        const stored = saved ? (JSON.parse(saved) as Measurement | Measurement[]) : [];
        const prior = new Map(
            (Array.isArray(stored) ? stored : [stored]).map((r) => [r.signature, r.value]),
        );
        const state: Measurement[] = points.map(({ signature }) => {
            const value = prior.get(signature);
            return value === undefined ? { signature } : { signature, value };
        });
        while (!kit.signal.aborted) {
            const latest: string[] = [];
            const failures: string[] = [];
            for (const [i, { point, label }] of points.entries()) {
                if (kit.signal.aborted) return;
                let value: number | boolean;
                try {
                    value = await readValue(point, kit.signal);
                } catch (error) {
                    if (kit.signal.aborted) return;
                    failures.push(
                        label +
                            ' — ' +
                            (error instanceof Error ? error.message : 'Reading unavailable'),
                    );
                    continue;
                }
                latest.push(points.length === 1 ? 'Latest reading: ' + value : label + ' ' + value);
                const previous = state[i]!.value;
                if (
                    previous === value ||
                    (typeof previous === 'number' &&
                        typeof value === 'number' &&
                        Number(Math.abs(value - previous).toPrecision(12)) < (point.change ?? 0))
                )
                    continue;
                if (previous !== undefined)
                    yield {
                        text: label + ' changed from ' + previous + ' to ' + value + '.',
                        details: {
                            kind: point.kind ?? 'holding',
                            address: point.address,
                            value,
                            previous,
                            ...(points.length > 1 ? { label } : {}),
                        },
                    };
                state[i]!.value = value;
            }
            if (!latest.length) throw new Error(failures[0]);
            const next = JSON.stringify(points.length === 1 ? state[0] : state);
            if (saved !== next) {
                await kit.memo.set('reading', next);
                saved = next;
            }
            if (points.length <= 4) kit.status([...failures, ...latest].join(' · '));
            else
                kit.status(
                    latest.length +
                        ' of ' +
                        points.length +
                        ' readings available' +
                        (failures.length ? ' · ' + failures[0] : ''),
                );

            await kit.sleep(1000 * Math.max(2, s.seconds ?? 30));
        }
    },
});
