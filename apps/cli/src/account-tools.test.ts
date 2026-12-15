import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { registerAccountTools } from './account-tools';

type Tool = { name: string; execute: (...args: unknown[]) => Promise<unknown> };

/** sign_in against a daemon that has no client ID for the provider, the way X is today. */
function signIn() {
    const tools: Tool[] = [];
    const pi = { registerTool: (tool: Tool) => tools.push(tool) };
    const started: unknown[] = [];
    const daemon = {
        Kinds: () => Effect.succeed([]),
        StartSignIn: (input: { clientId?: string }) => {
            started.push(input);
            return input.clientId
                ? Effect.fail(new Error('stop here'))
                : Effect.fail(
                      new Error(
                          'No client ID for X: sedge has none of its own yet, so give one of yours.',
                      ),
                  );
        },
    };
    const withDaemon = (use: (d: { client: typeof daemon }) => Effect.Effect<unknown, unknown>) =>
        Effect.runPromise(use({ client: daemon }) as Effect.Effect<never>);
    registerAccountTools(pi as never, withDaemon as never);
    const tool = tools.find((t) => t.name === 'sign_in')!;
    const params = {
        name: 'x',
        provider: 'x',
        custom: {
            title: 'X',
            authorize: 'https://x.com/i/oauth2/authorize',
            token: 'https://api.x.com/2/oauth2/token',
            scopes: ['tweet.read', 'tweet.write'],
        },
    };
    const run = (typed: string | undefined) =>
        tool.execute('call', params, undefined, undefined, {
            ui: {
                confirm: async () => true,
                notify: () => undefined,
                input: async () => typed,
                custom: async () => undefined,
            },
        }) as Promise<{ content: Array<{ text: string }>; isError?: boolean }>;
    return { run, started };
}

describe('sign_in without a client ID', () => {
    it('tells the model what the user needs to register, instead of that they cancelled', async () => {
        const { run } = signIn();
        const result = await run(undefined);
        const said = result.content[0]!.text;
        expect(result.isError).toBe(true);
        expect(said).not.toMatch(/cancel/i);
        expect(said).toContain("X needs a client ID from the user's own app registration");
        expect(said).toContain('tweet.read, tweet.write');
        expect(said).toContain('http://127.0.0.1/');
        expect(said).toContain('call sign_in again');
    });

    it('signs in with the client ID the user types', async () => {
        const { run, started } = signIn();
        await run('abc123 ');
        expect(started.at(-1)).toMatchObject({ clientId: 'abc123' });
    });
});

describe('choosing access in a chat', () => {
    const google = {
        name: 'google',
        title: 'Google',
        authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
        token: 'https://oauth2.googleapis.com/token',
        scopes: ['openid', 'email'],
        googleExchange: 'testing',
    };
    const remaining = (scope: string) => ({
        ...google,
        googleExchange: undefined,
        scopes: [...google.scopes, scope],
    });
    const installed = [
        { name: 'mailbox', fields: [{ account: [remaining('https://mail.google.com/')] }] },
        {
            name: 'calendar',
            fields: [{ account: [remaining('https://www.googleapis.com/auth/calendar.readonly')] }],
        },
    ];
    async function choose(
        option: number,
        forKinds?: string[],
        interactive = true,
        review: boolean | 'shared' | 'fresh' = false,
    ) {
        const tools: Tool[] = [];
        const prompts: string[] = [];
        const started: unknown[] = [];
        const client = {
            Kinds: () =>
                Effect.succeed(
                    review === 'fresh'
                        ? []
                        : review
                          ? [
                                {
                                    name: 'mailbox',
                                    fields: [
                                        {
                                            account: [
                                                {
                                                    ...remaining('https://mail.google.com/'),
                                                    googleExchange:
                                                        review === 'shared' ? 'shared' : 'review',
                                                },
                                            ],
                                        },
                                    ],
                                },
                            ]
                          : installed,
                ),
            Accounts: () => Effect.succeed([]),
            AccountProviders: () =>
                Effect.succeed([
                    typeof review === 'string' ? { ...google, googleExchange: 'shared' } : google,
                ]),
            StartSignIn: (input: unknown) => {
                started.push(input);
                return Effect.fail(new Error('stop before browser'));
            },
        };
        const daemon = (use: (d: { client: typeof client }) => Effect.Effect<unknown, unknown>) =>
            Effect.runPromise(use({ client }) as Effect.Effect<never>);
        registerAccountTools(
            { registerTool: (tool: Tool) => tools.push(tool) } as never,
            daemon as never,
        );
        await tools
            .find((t) => t.name === 'sign_in')!
            .execute(
                'sign-in',
                { name: 'home', provider: 'google', for: forKinds },
                undefined,
                undefined,
                {
                    hasUI: interactive,
                    ui: {
                        confirm: async (_title: string, detail: string) => {
                            prompts.push(detail);
                            return true;
                        },
                        select: async (title: string, options: string[]) => {
                            prompts.push(title);
                            return options[option];
                        },
                        notify: () => undefined,
                        input: async () => undefined,
                    },
                },
            );
        return { prompts: prompts.join(' '), started };
    }
    it('keeps basic sign-in separate and explains the hosted route before any request', async () => {
        const hosted = await choose(0);
        expect(hosted.prompts).toContain('auth.sedge.sh');
        expect(hosted.prompts).toContain('automatic renewal');
        expect(hosted.started).toMatchObject([
            { provider: { scopes: ['openid', 'email'] }, useGoogleExchange: 'testing' },
        ]);
        expect((await choose(1)).started).toEqual([]);
        expect((await choose(2)).started).toEqual([]);
        expect((await choose(0, undefined, false)).started).toEqual([]);
    });
    it('adds only the requested feature and explains the full mail permission, including deletion', async () => {
        const mail = await choose(0, ['mailbox']);
        expect(mail.prompts).toContain('permanently delete');
        expect(mail.prompts).toContain('model');
        expect(mail.started).toMatchObject([
            {
                provider: { scopes: ['openid', 'email', 'https://mail.google.com/'] },
                for: ['mailbox'],
            },
        ]);
        expect(mail.started[0]).not.toHaveProperty('useGoogleExchange');
    });
    it('offers shared Google sign-in and optional Mail before and after installing the connector', async () => {
        for (const mode of ['fresh', 'shared'] as const) {
            const basic = await choose(0, undefined, true, mode);
            expect(basic.started).toMatchObject([
                { provider: { scopes: ['openid', 'email'] }, useGoogleExchange: 'shared' },
            ]);
            expect(basic.prompts).not.toContain('permanently delete');
            const mail = await choose(0, ['mailbox'], true, mode);
            expect(mail.prompts).toContain('automatic renewal');
            expect(mail.prompts).toContain('permanently delete');
            expect(mail.prompts).toContain('model');
            expect(mail.started).toMatchObject([
                {
                    provider: { scopes: ['openid', 'email', 'https://mail.google.com/'] },
                    useGoogleExchange: 'shared',
                    for: ['mailbox'],
                },
            ]);
            expect((await choose(2, ['mailbox'], true, mode)).started).toEqual([]);
            expect((await choose(0, ['mailbox'], false, mode)).started).toEqual([]);
        }
    });

    it('presents the full mail warning before a reviewer opts in and lets them cancel', async () => {
        const mail = await choose(0, ['mailbox'], true, true);
        expect(mail.prompts).toContain('automatic renewal');
        expect(mail.prompts).toContain('permanently delete');
        expect(mail.prompts).not.toContain('requires a Google Desktop app of your own');
        expect(mail.started[0]).toHaveProperty('useGoogleExchange', 'review');
        expect((await choose(2, ['mailbox'], true, true)).started).toEqual([]);
        expect((await choose(0, ['mailbox'], false, true)).started).toEqual([]);
    });
});
