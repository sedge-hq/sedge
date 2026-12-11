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
