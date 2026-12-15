import { createTransport } from 'nodemailer';
import { expect, it } from 'vitest';
import { testHost } from '../../kit/test-host';
import smtp from './smtp';

it('accepts only local device mail to the chosen recipient, never relays or pairs and saves attachments only on request', async () => {
    const probe = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() });
    const port = probe.port!;
    await probe.stop(true);
    const h = testHost();
    const from = 'scanner@local.test';
    const to = 'desk@local.test';
    const connection = createTransport({
        host: '127.0.0.1',
        port,
        secure: false,
        ignoreTLS: true,
        connectionTimeout: 2000,
    });
    for (const attachments of [false, true]) {
        h.statuses.length = 0;
        const run = smtp.start({ port, to, attachments }, h.host);
        try {
            await h.until(() => h.statuses.some((line) => line.includes('Receiving email')));
            if (!attachments) {
                await expect(
                    connection.sendMail({ from, to: 'other@local.test', text: 'ignored' }),
                ).rejects.toThrow(/550|recipient/);
                await expect(
                    connection.sendMail({ from, to, text: 'x'.repeat(2 * 1024 * 1024 + 5) }),
                ).rejects.toThrow(/552|large|size/i);
            }
            await connection.sendMail({
                from,
                to,
                subject: 'Scan complete',
                text: 'job 42',
                attachments: [{ filename: 'scan.txt', content: 'Document' }],
            });
            expect(h.events.at(-1)?.details).toMatchObject({
                from,
                subject: 'Scan complete',
                text: 'job 42',
            });
            expect(h.files).toHaveLength(attachments ? 1 : 0);
            expect(h.events.at(-1)?.files?.length ?? 0).toBe(attachments ? 1 : 0);
        } finally {
            await run.stop();
        }
    }
    connection.close();
    expect(h.events).toHaveLength(2);
    expect(h.messages).toEqual([]);
    expect(h.claims).toEqual([]);
    expect(new TextDecoder().decode(h.files[0]!.data)).toBe('Document');
}, 12_000);

it('points out invalid port and recipient settings before turning the receiver on', () => {
    expect(smtp.check({ to: 'printer' })).toContain('recipient');
    expect(smtp.check({ port: 70000 })).toContain('port');
    expect(smtp.check({})).toBeUndefined();
});
