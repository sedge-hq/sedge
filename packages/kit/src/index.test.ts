import { describe, expect, it } from 'vitest';
import type { Host } from './effect';
import {
    account,
    defineChannel,
    defineSignal,
    field,
    type Happening,
    type Provider,
    secret,
} from './index';

/** A stand-in for the daemon's side of the plugin boundary. */
const fakeHost = () => {
    const happened: Array<Happening> = [];
    const received: Array<unknown> = [];
    const statuses: Array<string> = [];
    const memo = new Map<string, string>();
    const host: Host = {
        status: (line) => statuses.push(line),
        memoGet: async (key) => memo.get(key),
        memoSet: async (key, value) => void memo.set(key, value),
        happened: async (h) => void happened.push(h),
        received: async (e) => void received.push(e),
        claim: async (code) => code === 'right',
    };
    return { host, happened, received, statuses };
};

const until = async (check: () => boolean, ms = 2000) => {
    for (let waited = 0; !check(); waited += 10) {
        if (waited > ms) throw new Error('timed out');
        await Bun.sleep(10);
    }
};

describe('defineSignal', () => {
    it('keeps an optional secret secret, so it goes to the keychain and not the config', () => {
        const kind = defineSignal({
            name: 'broker',
            summary: 'messages',
            settings: {
                url: field.text('where'),
                password: field.optional(secret('a password')),
            },
            every: '1 minute',
            check: () => [],
        });
        expect(kind.fields.map((f) => [f.name, f.secret, f.optional])).toEqual([
            ['url', false, false],
            ['password', true, true],
        ]);
    });

    it('checks on a schedule, with secrets as plain strings, and reports what each check finds', async () => {
        const seen: Array<string> = [];
        let round = 0;
        const kind = defineSignal({
            name: 'ci',
            summary: 'failing runs',
            settings: { repo: field.text('owner/name'), token: secret('a token') },
            every: '10 millis',
            check: async ({ repo, token }) => {
                seen.push(`${repo} ${token}`);
                round++;
                return [{ text: `round ${round}`, key: String(round) }];
            },
        });
        const { host, happened } = fakeHost();
        const running = kind.start({ repo: 'me/app', token: 's3cret' }, host);
        await until(() => happened.length >= 3);
        await running.stop();
        expect(seen[0]).toBe('me/app s3cret');
        expect(happened.slice(0, 3).map((h) => h.text)).toEqual(['round 1', 'round 2', 'round 3']);
    });

    it('takes what a pushing source yields, and stops it', async () => {
        let stopped = false;
        const kind = defineSignal({
            name: 'feed',
            summary: 'a feed',
            settings: {},
            watch: async function* (_settings, kit) {
                yield { text: 'first' };
                yield { text: 'second' };
                await kit.sleep('1 minute');
                stopped = kit.signal.aborted;
            },
        });
        const { host, happened } = fakeHost();
        const running = kind.start({}, host);
        await until(() => happened.length === 2);
        await running.stop();
        await until(() => stopped);
        expect(happened.map((h) => h.text)).toEqual(['first', 'second']);
    });
});

describe('defineChannel', () => {
    it('connects, hands sedge what the user sends, delivers replies, and reconnects after a failure', async () => {
        let connects = 0;
        const delivered: Array<string> = [];
        const kind = defineChannel({
            name: 'chat',
            summary: 'a chat',
            settings: { token: secret('a token') },
            connect: async ({ token }, kit) => {
                connects++;
                const attempt = connects;
                return {
                    listen: async () => {
                        await kit.receive({
                            type: 'message',
                            from: 'me',
                            text: `hello ${attempt} (${token})`,
                            key: String(attempt),
                        });
                        if (attempt === 1) {
                            await kit.sleep(200);
                            throw new Error('connection dropped');
                        }
                        await kit.sleep('1 minute');
                    },
                    deliver: async (reply) => void delivered.push(reply.text),
                    invite: (code) => `https://chat.example/pair?code=${code}`,
                };
            },
        });
        const { host, received, statuses } = fakeHost();
        const running = kind.start({ token: 't' }, host);
        await running.deliver!({ text: 'hi' });
        expect(await running.invite!('abc')).toBe('https://chat.example/pair?code=abc');
        await until(() => received.length >= 1);
        expect(received[0]).toEqual({ _tag: 'Message', from: 'me', text: 'hello 1 (t)', key: '1' });
        // The first connection dropped: sedge says so, and connects again ten seconds later.
        await until(() => statuses.some((s) => s.includes('connection dropped')));
        await running.stop();
        expect(delivered).toEqual(['hi']);
    });
});

describe('actions', () => {
    const kind = () =>
        defineSignal({
            name: 'lamp',
            summary: 'a lamp',
            settings: { token: secret('a token') },
            every: '1 hour',
            check: () => [],
            actions: {
                switch: {
                    description: 'Switch the lamp.',
                    input: {
                        state: field.oneOf(['on', 'off'], 'on or off'),
                        level: field.optional(field.number('0 to 100')),
                    },
                    run: ({ state, level }, { token }) =>
                        `${state}${level === undefined ? '' : ` at ${level}`} with ${token}`,
                },
            },
        });

    it('are described for the agent, and run with the settings', async () => {
        const plugin = kind();
        expect(plugin.actions).toEqual([
            {
                name: 'switch',
                description: 'Switch the lamp.',
                fields: [
                    {
                        name: 'state',
                        description: 'on or off',
                        secret: false,
                        optional: false,
                        choices: ['on', 'off'],
                    },
                    {
                        name: 'level',
                        description: '0 to 100',
                        secret: false,
                        optional: true,
                        input: 'number',
                    },
                ],
            },
        ]);
        const running = plugin.start({ token: 't0k' }, fakeHost().host);
        expect(await running.act!('switch', { state: 'on', level: 40 })).toBe('on at 40 with t0k');
        await running.stop();
    });

    it('refuse input that doesn’t fit, and actions that don’t exist, with a reason', async () => {
        const running = kind().start({ token: 't0k' }, fakeHost().host);
        await expect(running.act!('switch', { state: 'dim' })).rejects.toThrow(/doesn't fit/);
        await expect(running.act!('explode', {})).rejects.toThrow(
            /no action "explode"; there are: switch/,
        );
        await running.stop();
    });
});

describe('account', () => {
    const provider: Provider = {
        name: 'google',
        title: 'Google',
        authorize: 'https://accounts.example/auth',
        token: 'https://accounts.example/token',
        scopes: ['openid', 'mail'],
    };

    it('tells sedge the providers and scopes, and gives the kind tokens through the daemon, never the sign-in itself', async () => {
        let token: (() => Promise<string>) | undefined;
        const kind = defineSignal({
            name: 'inbox',
            summary: 'mail',
            settings: { login: field.optional(account('Your account', [provider])) },
            every: '1 minute',
            check: async ({ login }) => {
                token = login?.token;
                return [{ text: `${login?.name} ${login?.provider} ${login?.address}`, key: 'k' }];
            },
        });
        expect(kind.fields).toEqual([
            {
                name: 'login',
                description: 'Your account',
                secret: false,
                optional: true,
                account: [provider],
            },
        ]);
        expect(kind.check({ login: 'work' })).toBeUndefined();
        const { host, happened } = fakeHost();
        const asked: Array<unknown> = [];
        const running = kind.start(
            { login: { account: 'work', provider: 'google', address: 'me@home.test' } },
            { ...host, accessToken: async (name, scopes) => (asked.push([name, scopes]), 'tok') },
        );
        await until(() => happened.length === 1);
        await running.stop();
        expect(happened[0]?.text).toBe('work google me@home.test');
        expect(await token!()).toBe('tok');
        expect(asked).toEqual([['work', ['openid', 'mail']]]);
    });

    it('says to update sedge when the daemon is too old to sign in', async () => {
        let token: (() => Promise<string>) | undefined;
        const kind = defineSignal({
            name: 'inbox',
            summary: 'mail',
            settings: { login: account('Your account', [provider]) },
            every: '1 minute',
            check: ({ login }) => {
                token = login.token;
                return [];
            },
        });
        const running = kind.start({ login: 'work' }, fakeHost().host);
        await until(() => token !== undefined);
        await running.stop();
        await expect(token!()).rejects.toThrow(/too old to sign in/);
    });
});

describe('defineWorkflow', () => {
    it('asks for its settings and builds the graph from the answers, decoded', async () => {
        const { defineWorkflow, field, isWorkflowTemplate } = await import('./index');
        const template = defineWorkflow({
            name: 'ci-pager',
            summary: 'Page on outages',
            settings: {
                signal: field.text('The CI signal'),
                quiet: field.optional(field.number('Minutes between pages')),
            },
            build: ({ signal, quiet }) => ({
                nodes: {
                    start: { type: 'start', signal },
                    hush: { type: 'throttle', every: `${quiet ?? 10}m` },
                },
                edges: [{ from: 'start', to: 'hush' }],
            }),
        });
        expect(isWorkflowTemplate(template)).toBe(true);
        expect(isWorkflowTemplate({ sedge: 1 })).toBe(false);
        expect(template.fields.map((f) => [f.name, f.optional])).toEqual([
            ['signal', false],
            ['quiet', true],
        ]);
        expect(template.build({ signal: 'ci', quiet: 30 }).nodes).toEqual({
            start: { type: 'start', signal: 'ci' },
            hush: { type: 'throttle', every: '30m' },
        });
        // What isn't given is refused before anything is built.
        expect(() => template.build({})).toThrow();
    });

    it("hands on a contact's message as theirs, and what it only watches as an event", async () => {
        const kind = defineChannel({
            name: 'mine',
            summary: 'your own account',
            settings: {},
            connect: async (_, kit) => ({
                listen: async () => {
                    await kit.receive({
                        type: 'message',
                        from: 'sam',
                        text: 'free Friday?',
                        contact: { name: 'Sam', trusted: true },
                    });
                    await kit.happened({ text: 'Mum in Family: dinner at 7' });
                    await kit.sleep('1 minute');
                },
                deliver: async () => undefined,
                invite: (code) => code,
            }),
        });
        const { host, received, happened } = fakeHost();
        const running = kind.start({}, host);
        await until(() => received.length >= 1 && happened.length >= 1);
        expect(received[0]).toEqual({
            _tag: 'Message',
            from: 'sam',
            text: 'free Friday?',
            contact: { name: 'Sam', trusted: true },
        });
        expect(happened[0]).toMatchObject({ text: 'Mum in Family: dinner at 7' });
        await running.stop();
    });
});

it('rejects incompatible inputs before asking for credentials, and checks again on restart', () => {
    const signal = defineSignal({
        name: 'temperature',
        summary: 'temperature alerts',
        settings: {
            minimum: field.number('Low'),
            maximum: field.number('High'),
            token: secret('Access token'),
        },
        validate({ minimum, maximum, token }) {
            if (minimum > maximum) throw new Error('Raise the upper limit.');
            if (JSON.stringify(token).includes('private'))
                throw new Error('Expected token to be redacted.');
        },
        every: '5 minutes',
        check: () => [],
    });
    const invalid = { minimum: 20, maximum: 15 };
    expect(signal.check(invalid)).toBe('Raise the upper limit.');
    expect(signal.check({ minimum: 10, maximum: 15, token: 'private' })).toBeUndefined();
    expect(() => signal.start({ ...invalid, token: 'private' }, fakeHost().host)).toThrow(
        'Raise the upper limit.',
    );
});
