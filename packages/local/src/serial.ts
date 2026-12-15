import { defineSignal, field, type Happening, type Kit } from '@sedge-hq/kit';
import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { run } from './run';

const rates = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200, 230400];
const LIMIT = 8192;

/** Accept only physical serial port names. Exclude terminals, pseudo-terminals and ordinary files. */
export const serialName = (port: string, platform: NodeJS.Platform) => {
    if (platform === 'win32' && /^COM[1-9]\d{0,3}$/i.test(port)) return port.toUpperCase();
    if (platform === 'darwin' && /^\/dev\/(?:cu|tty)\.[\w.-]+$/.test(port))
        return port.replace('/tty.', '/cu.');
    if (platform === 'linux' && /^\/dev\/(?:tty(?:USB|ACM|S|AMA)|rfcomm)\d+$/.test(port))
        return port;
    throw new Error(
        'Choose a serial port like COM3 on Windows, /dev/cu.usbmodem1 on Mac or /dev/ttyUSB0 on Linux.',
    );
};

/** Buffer at most one line. Discard a whole oversized line, including its tail on the next read. */
export async function* readLines(
    chunks: AsyncIterable<Uint8Array>,
    prefix = '',
    changes = false,
): AsyncGenerator<Happening> {
    const decoder = new TextDecoder();
    let partial = '',
        previous = '',
        skipping = false;
    for await (const bytes of chunks) {
        const parts = decoder.decode(bytes, { stream: true }).split(/[\r\n]/);
        for (const [i, piece] of parts.entries()) {
            if (partial.length + piece.length > LIMIT) skipping = true;
            if (!skipping) partial += piece;
            if (i === parts.length - 1) break;
            const line = skipping ? '' : partial.trim();
            partial = '';
            skipping = false;
            if (!line || !line.startsWith(prefix) || (changes && previous === line)) continue;
            previous = line;
            let data: unknown;
            if (line.startsWith('{') || line.startsWith('[')) {
                try {
                    data = JSON.parse(line);
                } catch {
                    /* Plain text is valid too. */
                }
            }
            yield { text: line, details: { line, ...(data === undefined ? {} : { data }) } };
        }
    }
}

// Read raw bytes from the system's serial API. No shell, stdin, commands from the device or writes to the port.
const reader = String.raw`
$ErrorActionPreference = "Stop"
$port = New-Object System.IO.Ports.SerialPort
$port.PortName = $env:SEDGE_PORT
$port.BaudRate = [int]$env:SEDGE_RATE
$bytes = New-Object byte[] 4096
$out = [Console]::OpenStandardOutput()
try {
    $port.Open()
    while ($port.IsOpen) {
        $n = $port.Read($bytes, 0, $bytes.Length)
        if ($n -gt 0) { $out.Write($bytes, 0, $n); $out.Flush() }
    }
} finally {
    $port.Dispose()
}
`;

async function* windows(port: string, baud: number, kit: Kit) {
    const child = Bun.spawn(
        ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', reader],
        {
            env: { ...process.env, SEDGE_PORT: port, SEDGE_RATE: String(baud) },
            stdin: 'ignore',
            stdout: 'pipe',
            stderr: 'ignore',
            signal: kit.signal,
        },
    );
    kit.status('Reading ' + port + ' at ' + baud + ' baud');
    try {
        yield* child.stdout;
        if (!kit.signal.aborted)
            throw new Error(
                'Cannot read ' +
                    port +
                    '. Check the port, speed and whether another app is using it.',
            );
    } finally {
        child.kill();
        await child.exited;
    }
}

export async function* unixBytes(path: string, baud: number, kit: Kit) {
    const file = await open(
        path,
        constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOCTTY | constants.O_NOFOLLOW,
    );
    const stty = (...args: string[]) =>
        run(['stty', process.platform === 'darwin' ? '-f' : '-F', path, ...args]);
    let restore = '';
    try {
        if (!(await file.stat()).isCharacterDevice()) throw new Error('Choose a serial device.');
        const state = await stty('-g');
        if (state.code !== 0 || !state.out.trim())
            throw new Error('Cannot read the serial port settings.');
        restore = state.out.trim();
        if (
            (
                await stty(
                    String(baud),
                    'raw',
                    '-echo',
                    'cs8',
                    '-parenb',
                    '-cstopb',
                    'clocal',
                    'min',
                    '1',
                    'time',
                    '0',
                )
            ).code !== 0
        )
            throw new Error('Cannot set the speed of this serial port.');
        kit.status('Reading ' + path + ' at ' + baud + ' baud');
        const buffer = Buffer.alloc(4096);
        while (!kit.signal.aborted) {
            try {
                const { bytesRead } = await file.read(buffer, 0, buffer.byteLength, null);
                if (!bytesRead) throw new Error('Serial device disconnected.');
                yield buffer.subarray(0, bytesRead);
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== 'EAGAIN') throw error;
                await kit.sleep(100);
            }
        }
    } finally {
        if (restore) await stty(restore);
        await file.close();
    }
}

const byId = (raw: string) =>
    process.platform === 'linux' && /^\/dev\/serial\/by-id\/[^/]+$/.test(raw);

export default defineSignal({
    name: 'serial',
    summary: 'lines and JSON readings from a USB sensor, microcontroller or other serial device',
    settings: {
        port: field.text('Serial port, like COM3, /dev/cu.usbmodem1 or /dev/ttyUSB0.'),
        baud: field.optional(
            field.number('Bits per second from the device manual. Defaults to 9600 (8N1).'),
        ),
        prefix: field.optional(field.text('Only report lines that begin with this text.')),
        changes: field.optional(field.flag('Skip consecutive identical lines.')),
    },
    validate(s) {
        const raw = s.port.trim();
        if (!byId(raw)) serialName(raw, process.platform);
        const baud = s.baud ?? 9600;
        if (!rates.includes(baud))
            throw new Error('Choose one of these port speeds: ' + rates.join(', ') + '.');
    },
    async *watch(s, kit) {
        const baud = s.baud ?? 9600;
        const raw = s.port.trim();
        const port = serialName(byId(raw) ? await realpath(raw) : raw, process.platform);
        const source =
            process.platform === 'win32' ? windows(port, baud, kit) : unixBytes(port, baud, kit);
        yield* readLines(source, s.prefix, s.changes);
    },
});
