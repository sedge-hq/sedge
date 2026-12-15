import { once } from 'node:events';
import { connect } from 'node:net';
import { createInterface } from 'node:readline';
import { expect, it } from 'vitest';
import { testHost } from '../../kit/test-host';
import ftp from './ftp';

it('receives only complete, authenticated passive uploads and closes pending transfers on pause', async () => {
    const host = '127.0.0.1';
    const probe = Bun.serve({ hostname: host, port: 0, fetch: () => new Response() });
    const port = probe.port!;
    await probe.stop(true);
    const h = testHost();
    const task = ftp.start({ port, password: 'for-the-test', megabytes: 1 }, h.host);
    let stopped = false;
    try {
        await h.until(() => h.statuses.some((s) => s.includes('Receiving uploads')));
        const socket = connect(port, host);
        const lines = createInterface({ input: socket, crlfDelay: Infinity })[
            Symbol.asyncIterator
        ]();
        const send = async (command: string, code: number) => {
            if (command) socket.write(command + '\r\n');
            const { value } = await lines.next();
            expect(value).toMatch(new RegExp('^' + code + ' '));
            return String(value);
        };
        const dataPort = async () => {
            const reply = await send('EPSV', 229);
            const data = connect(Number(reply.split('|')[3]), host);
            data.on('error', () => {});
            await once(data, 'connect');
            return data;
        };
        await send('', 220);
        await send('USER sedge', 331);
        await send('PASS other', 530);
        await send('STOR a.jpg', 530);
        await send('PASS for-the-test', 230);
        await send('PORT 127,0,0,1,2,3', 502);
        await send('LIST', 502);
        await send('RETR a.jpg', 502);
        await send('TYPE I', 200);
        await send('PASV', 227);
        await send('STOR ../outside.jpg', 553);
        const big = await dataPort();
        await send('STOR too-large.jpg', 150);
        big.end(Buffer.alloc(1024 * 1024 + 5));
        await send('', 426);
        const text = await send('PASV', 227);
        const fields = text
            .slice(text.indexOf('(') + 1, -1)
            .split(',')
            .map(Number);
        expect(fields.slice(0, 4)).toEqual([127, 0, 0, 1]);
        const file = connect(fields[4]! * 256 + fields[5]!, host);
        await once(file, 'connect');
        await send('STOR /scan a.pdf', 150);
        const content = Buffer.from('scanner bytes\r\n\u0000');
        file.end(content);
        await send('', 226);
        expect(h.files).toEqual([{ name: 'scan a.pdf', data: content }]);
        expect(h.events).toHaveLength(1);
        expect(h.events[0]).toMatchObject({
            details: { name: 'scan a.pdf', size: content.length },
            files: [{ path: '/received/scan a.pdf' }],
        });
        expect(h.messages).toEqual([]);
        expect(JSON.stringify([h.events, h.statuses])).not.toContain('for-the-test');
        const unfinished = await dataPort();
        await send('STOR interrupted.jpg', 150);
        unfinished.write('partial');
        const closed = once(socket, 'close');
        await task.stop();
        stopped = true;
        await closed;
        await h.until(() => unfinished.destroyed);
        expect(h.events).toHaveLength(1);
        expect(h.files).toHaveLength(1);
    } finally {
        if (!stopped) await task.stop();
    }
}, 10_000);

it('explains which senders to allow before creating a network inbox or requesting its password', () => {
    expect(ftp.check({ host: '192.168.1.7' })).toContain('allowed to send');
    expect(ftp.check({ host: '192.168.1.7', senders: ['192.168.1.25'] })).toBeUndefined();
    expect(ftp.check({ megabytes: 51 })).toContain('50 MB');
});
