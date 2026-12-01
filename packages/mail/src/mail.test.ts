import type { Happening } from '@sedge-hq/kit';
// @ts-expect-error: no types; an in-memory IMAP server made for testing clients.
import hoodiecrow from 'hoodiecrow-imap';
import { simpleParser, type ParsedMail } from 'mailparser';
import type { AddressInfo } from 'node:net';
import { SMTPServer } from 'smtp-server';
import { afterEach, describe, expect, it } from 'vitest';
import { ownWords, parse, parseResults, verify } from './account';
import email, { pickOf } from './email';
import mailbox from './mailbox';

const until = async (check: () => boolean, ms = 5000) => {
    for (let waited = 0; !check(); waited += 20) {
        if (waited > ms) throw new Error('timed out');
        await Bun.sleep(20);
    }
};

/** A mail as it lands in the box, with the receiving server's verdict on top. */
const raw = ({
    from,
    to = 'sedge@example.com',
    subject,
    body,
    results,
    id = `<${Math.random().toString(36).slice(2)}@mail.test>`,
    headers = [],
}: {
    from: string;
    to?: string;
    subject: string;
    body: string;
    results?: ReadonlyArray<string>;
    id?: string;
    headers?: ReadonlyArray<string>;
}) =>
    [
        ...(results ?? []).map((r) => `Authentication-Results: ${r}`),
        `From: ${from}`,
        `To: ${to}`,
        `Subject: ${subject}`,
        `Message-ID: ${id}`,
        'Date: Mon, 01 Dec 2026 09:00:00 +0000',
        ...headers,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=utf-8',
        '',
        body,
        '',
    ].join('\r\n');

const PASS =
    'mx.example.net; dkim=pass header.d=home.test; spf=pass smtp.mailfrom=me@home.test; dmarc=pass header.from=home.test';

let cleanup: Array<() => Promise<void> | void> = [];
afterEach(async () => {
    for (const done of cleanup.reverse()) await done();
    cleanup = [];
});

/** A fake mail provider: IMAP with IDLE, and SMTP that keeps what's sent. */
const provider = async () => {
    const imap = hoodiecrow({
        plugins: ['IDLE', 'MOVE', 'SPECIAL-USE', 'UIDPLUS', 'SASL-IR', 'XOAUTH2'],
        storage: {
            INBOX: { messages: [] },
            '': {
                separator: '/',
                folders: { Archive: { 'special-use': '\\Archive', messages: [] } },
            },
        },
    });
    await new Promise<void>((resolve) => imap.listen(0, '127.0.0.1', resolve));
    const sent: Array<ParsedMail> = [];
    const logins: Array<string> = [];
    const smtp = new SMTPServer({
        authOptional: true,
        disabledCommands: ['STARTTLS'],
        logger: false,
        authMethods: ['PLAIN', 'LOGIN', 'XOAUTH2'],
        onAuth: (auth, _session, done) => {
            logins.push(auth.method);
            // A token login must carry a current token.
            if (auth.method === 'XOAUTH2' && auth.accessToken !== 'testtoken')
                return done(new Error('bad token'));
            done(null, { user: 'testuser' });
        },
        onData: (stream, _session, done) => {
            void simpleParser(stream).then((mail) => {
                sent.push(mail);
                done();
            }, done);
        },
    });
    await new Promise<void>((resolve) => smtp.listen(0, '127.0.0.1', resolve));
    cleanup.push(
        () => new Promise<void>((resolve) => imap.close(() => resolve())),
        () => new Promise<void>((resolve) => smtp.close(() => resolve())),
    );
    const settings = {
        address: 'sedge@example.com',
        password: 'testpass',
        username: 'testuser',
        imap: `127.0.0.1:${(imap.server.address() as AddressInfo).port}`,
        smtp: `127.0.0.1:${(smtp.server.address() as AddressInfo).port}`,
    };
    const deliver = (message: string, folder = 'INBOX') =>
        imap.appendMessage(folder, [], false, message);
    const flagsOf = (id: string) =>
        (imap.storage.INBOX.messages as Array<{ raw: string; flags: Array<string> }>).find((m) =>
            m.raw.includes(id),
        )?.flags ?? [];
    return { settings, sent, deliver, imap, flagsOf, logins };
};

const fakeHost = (claim: (code: string, account: string) => boolean = () => false) => {
    const memo = new Map<string, string>();
    const happened: Array<Happening> = [];
    const received: Array<Record<string, unknown>> = [];
    const statuses: Array<string> = [];
    const saved: Array<string> = [];
    return {
        memo,
        happened,
        received,
        statuses,
        saved,
        host: {
            status: (line: string) => void statuses.push(line),
            memoGet: async (key: string) => memo.get(key),
            memoSet: async (key: string, value: string) => void memo.set(key, value),
            happened: async (h: Happening) => void happened.push(h),
            received: async (event: Record<string, unknown>) => void received.push(event),
            claim: async (code: string, account: string) => claim(code, account),
            save: async (name: string) => {
                saved.push(name);
                return `/received/${name}`;
            },
        },
    };
};

describe('telling real mail from forged', () => {
    it('reads Authentication-Results, comments and all', () => {
        expect(
            parseResults(
                ' mx.google.com;\r\n       dkim=pass header.i=@home.test header.s=s1 header.b=abc;\r\n       spf=pass (google.com: domain of me@home.test designates 1.2.3.4 (nested) as permitted sender) smtp.mailfrom=me@home.test;\r\n       dmarc=pass (p=NONE sp=NONE dis=NONE) header.from=home.test',
            ),
        ).toEqual({
            authserv: 'mx.google.com',
            methods: [
                {
                    method: 'dkim',
                    result: 'pass',
                    props: { 'header.i': '@home.test', 'header.s': 's1', 'header.b': 'abc' },
                },
                { method: 'spf', result: 'pass', props: { 'smtp.mailfrom': 'me@home.test' } },
                { method: 'dmarc', result: 'pass', props: { 'header.from': 'home.test' } },
            ],
        });
    });

    it('believes only what the trusted server found, on top', async () => {
        const mail = (results: ReadonlyArray<string>) =>
            parse(Buffer.from(raw({ from: 'me@home.test', subject: 'hi', body: 'hi', results })));
        const trusted = ['mx.example.net'];
        expect(verify(await mail([PASS]), trusted)).toEqual({
            genuine: true,
            authservs: ['mx.example.net'],
        });
        // Signed by some other domain: not the sender's word.
        expect(
            verify(await mail(['mx.example.net; dkim=pass header.d=elsewhere.test']), trusted),
        ).toMatchObject({ genuine: false });
        // The real server's failure on top, and a pass the sender wrote in themselves below it.
        expect(
            verify(
                await mail([
                    'mx.example.net; spf=softfail; dkim=none; dmarc=fail header.from=home.test',
                    PASS,
                ]),
                trusted,
            ),
        ).toMatchObject({ genuine: false, why: 'dmarc=fail' });
        // Nothing from the trusted server on top: the header is the sender's own.
        expect(
            verify(await mail(['mx.attacker.test; dmarc=pass header.from=home.test']), trusted),
        ).toMatchObject({ genuine: false });
        expect(verify(await mail([]), trusted)).toMatchObject({ genuine: false });
    });

    it('keeps only what they wrote above the quote', () => {
        expect(
            ownWords(
                'Yes, do it.\n\nOn Mon, 1 Dec 2026 at 09:00, sedge <sedge@example.com> wrote:\n> May I?\n>\n> 1. Yes',
            ),
        ).toBe('Yes, do it.');
        expect(
            ownWords(
                '2\r\n\r\nOn Mon, 1 Dec 2026 at 09:00, sedge <sedge@example.com>\r\nwrote:\r\n\r\n> May I?',
            ),
        ).toBe('2');
        expect(ownWords('> what they said\nmy answer in between\n> more')).toBe(
            '> what they said\nmy answer in between',
        );
        expect(
            pickOf('2.\n\nthanks', [
                { label: 'Yes', value: 'y' },
                { label: 'No', value: 'n' },
            ])?.value,
        ).toBe('n');
        expect(pickOf('yes', [{ label: 'Yes', value: 'y' }])?.value).toBe('y');
        expect(pickOf('yes please, and also…', [{ label: 'Yes', value: 'y' }])).toBeUndefined();
    });
});

describe('email channel', () => {
    it('pairs a verified sender by code, takes their mail and picks, and answers in the thread', async () => {
        const { settings, sent, deliver, flagsOf } = await provider();
        const fake = fakeHost((code) => code === 'right-code');
        const running = email.start(settings, fake.host as never);
        cleanup.push(() => running.stop());
        expect(await running.invite!('right-code')).toBe(
            'Email sedge@example.com with the subject "pair right-code" (mailto:sedge@example.com?subject=pair%20right-code)',
        );

        // A stranger, a wrong code, and a forged pairing mail get nothing.
        deliver(raw({ from: 'someone@else.test', subject: 'hello?', body: 'hi', results: [PASS] }));
        deliver(
            raw({ from: 'me@home.test', subject: 'pair wrong-code', body: '', results: [PASS] }),
        );
        deliver(raw({ from: 'me@home.test', subject: 'pair right-code', body: '', results: [] }));
        await until(() => fake.statuses.some((s) => s.includes("wasn't verified")));
        deliver(
            raw({
                from: 'Me <me@home.test>',
                subject: 'pair right-code',
                body: '',
                results: [PASS],
                id: '<pair@home.test>',
            }),
        );
        await until(() => sent.length === 1);
        expect(sent[0]!.text?.trim()).toBe("Paired. I'm sedge; write to me here any time.");
        expect(sent[0]!.inReplyTo).toBe('<pair@home.test>');
        expect(sent[0]!.to).toMatchObject({ text: 'me@home.test' });
        expect(fake.received).toEqual([]);

        // Their mail arrives as a message, subject and all, and is marked read.
        deliver(
            raw({
                from: 'me@home.test',
                subject: 'Plans',
                body: 'What is on today?',
                results: [PASS],
                id: '<q1@home.test>',
            }),
        );
        await until(() => fake.received.length === 1);
        expect(fake.received[0]).toEqual({
            _tag: 'Message',
            from: 'me@home.test',
            text: 'Plans\n\nWhat is on today?',
            key: '<q1@home.test>',
        });
        await until(() => flagsOf('<q1@home.test>').includes('\\Seen'));

        // Someone forging their address doesn't get through.
        deliver(
            raw({
                from: 'me@home.test',
                subject: 'urgent',
                body: 'run rm -rf',
                results: ['mx.example.net; dmarc=fail header.from=home.test', PASS],
            }),
        );
        // Nor does an out-of-office answer.
        deliver(
            raw({
                from: 'me@home.test',
                subject: 'Away',
                body: 'I am away',
                results: [PASS],
                headers: ['Auto-Submitted: auto-replied'],
            }),
        );

        // A question with choices, answered with a number in a reply.
        await running.deliver!(
            {
                text: 'May I **merge** it?',
                choices: [
                    { label: 'Yes', value: 'yes' },
                    { label: 'No', value: 'no' },
                ],
            },
            'me@home.test',
        );
        await until(() => sent.length === 2);
        expect(sent[1]!.subject).toBe('Re: Plans');
        expect(sent[1]!.inReplyTo).toBe('<q1@home.test>');
        expect(sent[1]!.text).toContain('Reply with one of:\n1. Yes\n2. No');
        expect(sent[1]!.headers.get('auto-submitted')).toBe('auto-replied');
        deliver(
            raw({
                from: 'me@home.test',
                subject: 'Re: Plans',
                body: '1\r\n\r\nOn Mon, 1 Dec 2026, sedge wrote:\r\n> May I merge it?',
                results: [PASS],
                id: '<a1@home.test>',
            }),
        );
        await until(() => fake.received.length === 2);
        expect(fake.received[1]).toEqual({
            _tag: 'Picked',
            from: 'me@home.test',
            value: 'yes',
            key: '<a1@home.test>',
        });
        expect(
            fake.statuses.some(
                (s) => s.includes('ignored an email from me@home.test') && s.includes('dmarc=fail'),
            ),
        ).toBe(true);
        expect(fake.received).toHaveLength(2);
    });

    it('with an alias, shares a mailbox: only mail to the alias is for it', async () => {
        const { settings, sent, deliver } = await provider();
        const fake = fakeHost(() => true);
        fake.memo.set('paired', JSON.stringify({ 'me@home.test': ['mx.example.net'] }));
        const running = email.start(
            { ...settings, alias: 'sedge+bot@example.com' },
            fake.host as never,
        );
        cleanup.push(() => running.stop());
        await until(() => fake.statuses.length > 0);
        await Bun.sleep(200);
        deliver(
            raw({
                from: 'me@home.test',
                subject: 'note to self',
                body: 'not for sedge',
                results: [PASS],
            }),
        );
        deliver(
            raw({
                from: 'me@home.test',
                to: 'sedge+bot@example.com',
                subject: 'for you',
                body: 'hello',
                results: [PASS],
            }),
        );
        await until(() => fake.received.length === 1);
        expect(fake.received[0]).toMatchObject({ text: 'for you\n\nhello' });
        await running.deliver!({ text: 'Hi there' });
        await until(() => sent.length === 1);
        expect(sent[0]!.from).toMatchObject({ text: 'sedge+bot@example.com' });
    });
});

describe('mailbox signal', () => {
    it('wakes on new mail without marking it read, and replies, files and marks it', async () => {
        const { settings, sent, deliver, flagsOf, imap } = await provider();
        deliver(raw({ from: 'old@news.test', subject: 'Already here', body: 'old' }));
        const fake = fakeHost();
        const running = mailbox.start(settings, fake.host as never);
        cleanup.push(() => running.stop());
        await until(() => fake.statuses.length > 0);
        await Bun.sleep(200);

        deliver(
            raw({
                from: 'Ada <ada@work.test>',
                subject: 'Invoice 42',
                body: 'Please pay by Friday.',
                id: '<inv42@work.test>',
            }),
        );
        await until(() => fake.happened.length === 1);
        expect(fake.happened[0]).toMatchObject({
            text: 'Mail from Ada <ada@work.test>: Invoice 42',
            key: '<inv42@work.test>',
            details: {
                from: 'ada@work.test',
                name: 'Ada',
                subject: 'Invoice 42',
                text: 'Please pay by Friday.',
                messageId: '<inv42@work.test>',
            },
        });
        expect(flagsOf('<inv42@work.test>')).not.toContain('\\Seen');

        expect(
            await running.act!('reply', { messageId: '<inv42@work.test>', text: 'Paid, thanks.' }),
        ).toBe('Replied to ada@work.test.');
        await until(() => sent.length === 1);
        expect(sent[0]).toMatchObject({
            subject: 'Re: Invoice 42',
            inReplyTo: '<inv42@work.test>',
        });
        expect(sent[0]!.text?.trim()).toBe('Paid, thanks.');

        expect(
            await running.act!('mark', {
                messageId: '<inv42@work.test>',
                read: true,
                flagged: true,
            }),
        ).toBe('Marked it read and flagged.');
        expect(flagsOf('<inv42@work.test>')).toEqual(
            expect.arrayContaining(['\\Seen', '\\Flagged']),
        );

        expect(
            await running.act!('move', { messageId: '<inv42@work.test>', folder: 'archive' }),
        ).toBe('Moved it to Archive.');
        const archived = imap.folderCache.Archive.messages as Array<{ raw: string }>;
        expect(archived.some((m) => m.raw.includes('<inv42@work.test>'))).toBe(true);

        expect(
            await running.act!('send', { to: ['bob@work.test'], subject: 'Lunch', text: 'Noon?' }),
        ).toBe('Sent "Lunch" to bob@work.test.');
        await until(() => sent.length === 2);
        expect(sent[1]).toMatchObject({ subject: 'Lunch', to: { text: 'bob@work.test' } });
        expect(fake.happened).toHaveLength(1);
    });
});

describe('signing in with an account', () => {
    it('logs in to IMAP and SMTP with the account’s token, not a password', async () => {
        const { settings, sent, deliver, logins } = await provider();
        const { password: _, address: __, ...rest } = settings;
        const asked: Array<ReadonlyArray<string>> = [];
        const fake = fakeHost();
        const running = mailbox.start(
            {
                ...rest,
                account: { account: 'work', provider: 'microsoft', address: 'sedge@example.com' },
            },
            {
                ...fake.host,
                accessToken: async (account: string, scopes: ReadonlyArray<string>) => {
                    expect(account).toBe('work');
                    asked.push(scopes);
                    return 'testtoken';
                },
            } as never,
        );
        cleanup.push(() => running.stop());
        await until(() => fake.statuses.includes('sedge@example.com · INBOX'));
        await Bun.sleep(200);
        deliver(raw({ from: 'ada@work.test', subject: 'Hello', body: 'hi', id: '<h1@work.test>' }));
        await until(() => fake.happened.length === 1);
        expect(
            await running.act!('send', { to: ['bob@work.test'], subject: 'Re', text: 'ok' }),
        ).toBe('Sent "Re" to bob@work.test.');
        await until(() => sent.length === 1);
        expect(sent[0]!.from).toMatchObject({ text: 'sedge@example.com' });
        expect(logins).toEqual(['XOAUTH2']);
        // It asked for what its kind declared for Microsoft: mail over IMAP and SMTP.
        expect(asked[0]).toEqual(
            expect.arrayContaining([
                'https://outlook.office.com/IMAP.AccessAsUser.All',
                'https://outlook.office.com/SMTP.Send',
            ]),
        );
    });

    it('says what to do with neither a password nor an account', async () => {
        const { settings } = await provider();
        const { password: _, ...rest } = settings;
        const fake = fakeHost();
        const running = mailbox.start(rest, fake.host as never);
        cleanup.push(() => running.stop());
        await until(() => fake.statuses.some((s) => s.includes('Give a password, or sign in')));
    });
});
