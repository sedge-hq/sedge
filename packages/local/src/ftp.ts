import { defineSignal, field, type Happening, type Kit, secret } from '@sedge-hq/kit';
import { deliveries, receiver, receiverFields } from '@sedge-hq/kit/listener';
import { timingSafeEqual } from 'node:crypto';
import { createServer, type Socket } from 'node:net';

const PORT = 2121;
const TIMEOUT = 30_000;

const passwordMatches = (value: string, password: string) => {
    const bytes = Buffer.from(value);
    const expected = Buffer.from(password);
    return bytes.length === expected.length && timingSafeEqual(bytes, expected);
};

/** A passive data connection belongs to this one sender, for one upload. Never dial out. */
const passive = async (host: string, peer: string) => {
    const pending = Promise.withResolvers<Socket | undefined>();
    let data: Socket | undefined;
    const server = createServer((socket) => {
        if (data || socket.remoteAddress !== peer) {
            socket.destroy();
            return;
        }
        data = socket;
        socket.pause();
        socket.on('error', () => socket.destroy());
        server.close();
        pending.resolve(socket);
    });
    const close = () => {
        clearTimeout(timeout);
        server.close();
        data?.destroy();
        pending.resolve(undefined);
    };
    const timeout = setTimeout(close, TIMEOUT);
    server.on('error', close);
    const opened = Promise.withResolvers<void>();
    server.once('error', opened.reject);
    server.listen(0, host, opened.resolve);
    await opened.promise;
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Could not open a passive port.');
    return {
        port: address.port,
        close,
        read: async (max: number) => {
            const socket = await pending.promise;
            if (!socket || socket.destroyed) return undefined;
            let count = 0;
            const chunks: Buffer[] = [];
            for await (const chunk of socket) {
                const bytes = chunk as Buffer;
                count += bytes.length;
                if (count > max) return undefined;
                chunks.push(bytes);
            }
            if (!socket.readableEnded || !count) return undefined;
            return Buffer.concat(chunks, count);
        },
    };
};

interface Inbox {
    host: string;
    password: string;
    max: number;
    kit: Kit;
    offer: (event: Happening) => Promise<boolean>;
}

/** Enough FTP for a scanner or a photo drop. There is no directory tree, download or delete operation. */
async function conversation(control: Socket, { host, password, max, kit, offer }: Inbox) {
    const say = (line: string) => {
        control.write(line + '\r\n');
    };
    let slot: Awaited<ReturnType<typeof passive>> | undefined;
    let user = false;
    let authenticated = false;
    let failures = 0;
    let buffer = '';
    const closed = () => slot?.close();
    control.on('close', closed);
    control.setTimeout(TIMEOUT, () => control.destroy());
    control.setEncoding('utf8');
    say('220 Sedge upload inbox');
    try {
        for await (const input of control) {
            buffer += String(input);
            if (buffer.length > 4096) break;
            const lines = buffer.split(/\r?\n/);
            buffer = lines.pop()!;
            for (const line of lines) {
                if (control.destroyed || kit.signal.aborted) return;
                const at = line.indexOf(' ');
                const command = (at < 0 ? line : line.slice(0, at)).toUpperCase();
                const value = at < 0 ? '' : line.slice(at + 1);
                if (command === 'QUIT') {
                    control.end('221 Goodbye\r\n');
                    return;
                }
                if (command === 'USER') {
                    slot?.close();
                    slot = undefined;
                    authenticated = false;
                    user = value === 'sedge';
                    say('331 Password required');
                } else if (command === 'PASS') {
                    authenticated = user && passwordMatches(value, password);
                    say(authenticated ? '230 Signed in' : '530 Sign-in failed');
                    if (!authenticated && ++failures >= 3) return;
                } else if (command === 'NOOP') say('200 OK');
                else if (command === 'FEAT') say('211-Extensions\r\n EPSV\r\n UTF8\r\n211 End');
                else if (command === 'SYST') say('215 UNIX Type: L8');
                else if (!authenticated) say('530 Sign in first');
                else if (command === 'PWD') say('257 "/"');
                else if (command === 'CWD' && ['/', '.'].includes(value)) say('250 OK');
                else if (
                    (command === 'TYPE' && /^(I|A)$/i.test(value)) ||
                    (command === 'OPTS' && /^UTF8 ON$/i.test(value))
                )
                    say('200 OK');
                else if (command === 'PASV' || command === 'EPSV') {
                    slot?.close();
                    slot = await passive(host, control.remoteAddress!);
                    if (control.destroyed || kit.signal.aborted) return;
                    const port = slot.port;
                    say(
                        command === 'EPSV'
                            ? '229 Entering Extended Passive Mode (|||' + port + '|)'
                            : '227 Entering Passive Mode (' +
                                  [...host.split('.'), port >> 8, port & 255].join(',') +
                                  ')',
                    );
                } else if (command === 'STOR') {
                    if (!slot) {
                        say('425 Use passive mode first');
                        continue;
                    }
                    const name = value.replace(/^\//, '');
                    if (
                        !name.trim() ||
                        name.length > 180 ||
                        /[/\\:\p{Cc}]/u.test(name) ||
                        name === '.' ||
                        name === '..'
                    ) {
                        slot.close();
                        slot = undefined;
                        say('553 Choose a filename without folders');
                        continue;
                    }
                    say('150 Ready for upload');
                    const bytes = await slot.read(max).catch(() => undefined);
                    slot.close();
                    slot = undefined;
                    if (!bytes || control.destroyed || kit.signal.aborted) {
                        say('426 Upload interrupted, empty or too large');
                        continue;
                    }
                    try {
                        const path = await kit.save(name, bytes);
                        const accepted = await offer({
                            text: 'Received ' + name + ' by FTP.',
                            details: { name, size: bytes.length },
                            files: [{ path, name }],
                        });
                        say(accepted ? '226 Upload complete' : '451 Inbox unavailable');
                    } catch {
                        say('451 Could not save the upload');
                    }
                } else say('502 Uploads in passive mode only');
            }
        }
    } finally {
        slot?.close();
        if (!control.writableEnded) control.destroy();
    }
}

export default defineSignal({
    name: 'ftp',
    summary: 'new files uploaded by a scanner or other device using passive FTP',
    settings: {
        ...receiverFields(PORT),
        password: secret(
            'Choose a password only for this inbox. Set the device to passive FTP with username sedge. FTP sends the password and files unencrypted.',
        ),
        megabytes: field.optional(
            field.number('Largest file to accept in MB, from 1 to 50. Defaults to 10.'),
        ),
    },
    validate(settings) {
        receiver(settings, PORT);
        const limit = settings.megabytes ?? 10;
        if (!Number.isInteger(limit) || limit < 1 || limit > 50)
            throw new Error('Choose a file limit from 1 to 50 MB.');
    },
    async *watch(settings, kit) {
        const { host, port, accepts } = receiver(settings, PORT);
        const limit = settings.megabytes ?? 10;
        if (!settings.password.trim() || /[\r\n]/.test(settings.password))
            throw new Error('Choose a dedicated inbox password.');
        const uploads = deliveries<Happening>(kit.signal);
        const clients = new Set<Socket>();
        const server = createServer((control) => {
            if (!accepts(control.remoteAddress) || clients.size >= 4) {
                control.destroy();
                return;
            }
            clients.add(control);
            control.on('close', () => clients.delete(control));
            control.on('error', () => control.destroy());
            void conversation(control, {
                host,
                password: settings.password,
                max: limit * 1024 * 1024,
                kit,
                offer: uploads.offer,
            }).catch(() => control.destroy());
        });
        server.on('error', uploads.fail);
        try {
            server.listen(port, host, () =>
                kit.status('Receiving uploads on ' + host + ':' + port + ' as sedge'),
            );
            yield* uploads;
        } finally {
            for (const client of clients) client.destroy();
            server.close();
        }
    },
});
