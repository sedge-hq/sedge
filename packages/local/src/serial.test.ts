import { expect, it } from 'vitest';
import { readLines, serialName } from './serial';

it('accepts a physical serial port on each platform and never treats an ordinary file or terminal as one', () => {
    expect(serialName('com15', 'win32')).toBe('COM15');
    expect(serialName('/dev/tty.usbmodem42', 'darwin')).toBe('/dev/cu.usbmodem42');
    expect(serialName('/dev/ttyACM0', 'linux')).toBe('/dev/ttyACM0');
    for (const value of [
        'COM0',
        'COM5;',
        '/dev/tty',
        '/dev/ttys001',
        '/dev/pts/1',
        '/tmp/other',
        '/dev/cu.1/other',
        '/dev/ttyUSB0/../file',
    ]) {
        for (const os of ['linux', 'darwin', 'win32'] as const)
            expect(() => serialName(value, os)).toThrow(/serial port/);
    }
});

it('frames split UTF-8 and CRLF, keeps JSON fields and skips oversized, duplicate and unfinished lines', async () => {
    async function* chunks() {
        const raw = Buffer.from(
            'first\r\n  first\n{"room":"22°C"}\r\n' + 'x'.repeat(9000) + 'tail\nend\rincomplete',
        );
        for (let i = 0; i < raw.length; i++) yield raw.subarray(i, i + 1);
    }
    const events = [];
    for await (const event of readLines(chunks(), '', true)) events.push(event);
    expect(events.map((e) => e.text)).toEqual(['first', '{"room":"22°C"}', 'end']);
    expect(events[1]?.details).toMatchObject({ data: { room: '22°C' } });
    const filtered = [];
    for await (const event of readLines(chunks(), 'fi')) filtered.push(event.text);
    expect(filtered).toEqual(['first', 'first']);
});
