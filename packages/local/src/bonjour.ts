import { randomBytes } from 'node:crypto';
import { createSocket } from 'node:dgram';

export const services = {
    'AirPrint printer': '_ipp',
    'Secure printer': '_ipps',
    'AirPlay device': '_airplay',
    'Google Cast device': '_googlecast',
} as const;

export type Service = keyof typeof services;

export function instanceName(name: string) {
    const instance = name.trim().normalize('NFC');
    if (!instance || Buffer.byteLength(instance) > 63 || /\p{Cc}/u.test(instance))
        throw new Error('Enter the exact Bonjour name of one device, up to 63 bytes.');
    return instance;
}

// RFC 6762 §5.1, RFC 6763 §5. Ask for one named service, never a list of nearby devices.
// Keep dots inside the first label, e.g. "Studio 2.0".
function question(name: string, service: Service) {
    const labels = [instanceName(name), services[service], '_tcp', 'local'];
    const header = Buffer.alloc(12);
    randomBytes(2).copy(header);
    header.writeUInt16BE(1, 4);
    const query = Buffer.concat([
        header,
        ...labels.flatMap((text) => [Buffer.from([Buffer.byteLength(text)]), Buffer.from(text)]),
        Buffer.from([0, 0, 33, 0, 1]), // end of name, SRV, IN
    ]);
    return { query, labels };
}

/** Read an owner name with DNS compression. Follow only backward pointers and bound
 * both label data and pointer hops. The next field starts after the first pointer. */
function readName(packet: Buffer, at: number) {
    const labels: string[] = [];
    let end: number | undefined;
    let bytes = 0;
    for (let i = 0; i < 128 && at < packet.length; i++) {
        const length = packet[at++]!;
        if (!length) return { labels, end: end ?? at };
        if ((length & 192) === 192) {
            if (at >= packet.length) return;
            const target = ((length & 63) << 8) | packet[at]!;
            if (target < 12 || target >= at - 1) return;
            end ??= at + 1;
            at = target;
        } else {
            bytes += length + 1;
            if (length > 63 || bytes > 254 || at + length > packet.length) return;
            labels.push(packet.toString('utf8', at, at + length).normalize('NFC'));
            at += length;
        }
    }
}

function answers(packet: Buffer, { query, labels }: ReturnType<typeof question>) {
    if (
        packet.length < 12 ||
        packet.readUInt16BE(0) !== query.readUInt16BE(0) ||
        (packet.readUInt16BE(2) & 0xfa0f) !== 0x8000 ||
        packet.readUInt16BE(4) !== 1
    )
        return false;
    const matches = (name: string[]) =>
        name.length === labels.length &&
        name.every((part, i) => part.toLowerCase() === labels[i]!.toLowerCase());
    const q = readName(packet, 12);
    if (
        !q ||
        !matches(q.labels) ||
        q.end + 4 > packet.length ||
        packet.readUInt32BE(q.end) !== 0x00210001
    )
        return false;
    let at = q.end + 4;
    for (let i = 0; i < packet.readUInt16BE(6); i++) {
        const rr = readName(packet, at);
        if (!rr || rr.end + 10 > packet.length) return false;
        const data = rr.end + 10;
        at = data + packet.readUInt16BE(rr.end + 8);
        if (at > packet.length) return false;
        if (
            !matches(rr.labels) ||
            packet.readUInt16BE(rr.end) !== 33 ||
            (packet.readUInt16BE(rr.end + 2) & 0x7fff) !== 1 ||
            !packet.readUInt32BE(rr.end + 4) ||
            at - data < 8 ||
            !packet.readUInt16BE(data + 4)
        )
            continue;
        const target = readName(packet, data + 6);
        if (target?.labels.length && target.end === at) return true;
    }
    return false;
}

/** Legacy unicast reply to an ephemeral port, so the OS can keep its own Bonjour socket.
 * The advertised host and port are never contacted or added to the event. */
export function advertised(
    name: string,
    service: Service,
    signal: AbortSignal,
    destination = { address: '224.0.0.251', port: 5353, timeout: 2_000 },
) {
    signal.throwIfAborted();
    const q = question(name, service);
    return new Promise<boolean>((resolve, reject) => {
        const socket = createSocket('udp4');
        let done = false;
        const finish = (found: boolean, error?: unknown) => {
            if (done) return;
            done = true;
            signal.removeEventListener('abort', stop);
            clearTimeout(timer);
            socket.close();
            if (error) reject(error);
            else resolve(found);
        };
        const stop = () => finish(false);
        const timer = setTimeout(stop, destination.timeout);
        signal.addEventListener('abort', stop, { once: true });
        socket.on('error', (err) => finish(false, err));
        socket.on('message', (packet, source) => {
            if (source.port === destination.port && answers(packet, q)) finish(true);
        });
        socket.bind(0, () => {
            if (done) return;
            try {
                socket.setMulticastTTL(255);
                socket.send(q.query, destination.port, destination.address, (err) => {
                    if (err) finish(false, err);
                });
            } catch (error) {
                finish(false, error);
            }
        });
    });
}
