import { defineSignal, field, type Happening } from '@sedge-hq/kit';
import { deliveries, receiver, receiverFields } from '@sedge-hq/kit/listener';
import { createHash } from 'node:crypto';
import { SMTPServer } from 'smtp-server';
import { parse } from './account';
import { happeningOf, keepAttachments } from './mailbox';

const PORT = 2525;
const MAX = 2 * 1024 * 1024;
const reject = (responseCode: number, message: string) =>
    Object.assign(new Error(message), { responseCode });

/** Receive a device's own email notifications. Never relay, send an answer, or treat a sender as a paired user. */
export default defineSignal({
    name: 'smtp',
    summary: 'email alerts sent directly from a printer, scanner or other device on your network',
    settings: {
        ...receiverFields(PORT),
        to: field.optional(
            field.text(
                'The address your device sends to. Defaults to sedge@local.test. No mailbox or sign-in needed.',
            ),
        ),
        attachments: field.optional(
            field.flag(
                'Keep attachments in your workspace. Off by default. Each message can be up to 2 MB.',
            ),
        ),
    },
    validate(settings) {
        receiver(settings, PORT);
        const to = settings.to?.trim().toLowerCase() || 'sedge@local.test';
        if (!/^[^\s@<>]+@[^\s@<>]+$/.test(to))
            throw new Error('Enter one recipient address, like sedge@local.test.');
    },
    async *watch(settings, kit) {
        const { host, port, accepts } = receiver(settings, PORT);
        const to = settings.to?.trim().toLowerCase() || 'sedge@local.test';
        const alerts = deliveries<Happening>(kit.signal);
        const server = new SMTPServer({
            name: 'sedge.local',
            authOptional: true,
            disabledCommands: ['AUTH', 'STARTTLS'],
            logger: false,
            disableReverseLookup: true,
            size: MAX,
            rejectOversized: true,
            maxClients: 8,
            socketTimeout: 30_000,
            closeTimeout: 500,
            onConnect(session, done) {
                done(
                    accepts(session.remoteAddress)
                        ? null
                        : reject(554, 'This device is not allowed.'),
                );
            },
            onRcptTo(address, _session, done) {
                done(
                    address.address.toLowerCase() === to ? null : reject(550, 'Unknown recipient.'),
                );
            },
            onData(stream, _session, done) {
                const chunks: Buffer[] = [];
                let bytes = 0;
                stream.on('data', (chunk: Buffer) => {
                    bytes += chunk.byteLength;
                    if (bytes <= MAX) chunks.push(chunk);
                });
                stream.once('error', () => done(reject(451, 'Transfer interrupted.')));
                stream.once('end', () => {
                    if (stream.sizeExceeded || bytes > MAX)
                        return done(reject(552, 'This message is larger than 2 MB.'));
                    const accept = async () => {
                        if (kit.signal.aborted) return false;
                        const raw = Buffer.concat(chunks);
                        const mail = await parse(raw);
                        const files = settings.attachments ? await keepAttachments(mail, kit) : [];
                        return alerts.offer(
                            await happeningOf(
                                mail,
                                createHash('sha256').update(raw).digest('hex'),
                                files,
                            ),
                        );
                    };
                    const busy = reject(451, 'Could not receive this message. Try again later.');
                    void accept().then(
                        (accepted) => done(accepted ? null : busy),
                        () => done(busy),
                    );
                });
            },
        });
        server.on('error', (error) => {
            if (!server.server.listening) alerts.fail(error);
        });
        try {
            server.listen(port, host, () =>
                kit.status('Receiving email for ' + to + ' on ' + host + ':' + port),
            );
            yield* alerts;
        } finally {
            await new Promise<void>((resolve) => server.close(resolve));
        }
    },
});
