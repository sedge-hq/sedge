import type { Happening } from '@sedge-hq/kit';
import { describe, expect, it } from 'vitest';
import ci from './ci';
import release from './release';
import github from './github';

const fakeHost = (memo: Record<string, string>) => {
    const happened: Array<Happening> = [];
    return {
        happened,
        host: {
            status: () => {},
            memoGet: async (key: string) => memo[key],
            memoSet: async (key: string, value: string) => void (memo[key] = value),
            happened: async (h: Happening) => void happened.push(h),
            received: async () => {},
            claim: async () => false,
        },
    };
};

const until = async (check: () => boolean) => {
    for (let i = 0; i < 300 && !check(); i++) await Bun.sleep(10);
};

describe('github-ci', () => {
    it('reports runs that failed after it was connected, not the ones before', async () => {
        const asked: Array<string> = [];
        const server = Bun.serve({
            port: 0,
            fetch: (request) => {
                asked.push(
                    `${new URL(request.url).pathname}?${new URL(request.url).search} ${request.headers.get('authorization')}`,
                );
                return Response.json({
                    workflow_runs: [
                        {
                            id: 1,
                            name: 'lint',
                            html_url: 'https://gh/1',
                            head_branch: 'main',
                            conclusion: 'failure',
                            updated_at: '2026-11-01T00:00:00Z',
                        },
                        {
                            id: 2,
                            name: 'e2e',
                            display_title: 'fix the parser',
                            html_url: 'https://gh/2',
                            head_branch: 'main',
                            conclusion: 'failure',
                            updated_at: '2026-11-19T10:00:00Z',
                            actor: { login: 'ann' },
                        },
                    ],
                });
            },
        });
        const { host, happened } = fakeHost({ since: '2026-11-18T00:00:00Z' });
        const running = ci.start(
            { repo: 'me/app', branch: 'main', token: 't0k', api: server.url.origin },
            host,
        );
        await until(() => happened.length > 0);
        await running.stop();
        void server.stop(true);
        expect(happened[0]).toEqual({
            text: 'CI failed on main of me/app: e2e (fix the parser)',
            key: '2',
            details: { url: 'https://gh/2', by: 'ann' },
        });
        expect(happened.some((h) => h.key === '1')).toBe(false);
        expect(asked[0]).toContain('/repos/me/app/actions/runs');
        expect(asked[0]).toContain('branch=main');
        expect(asked[0]).toContain('Bearer t0k');
    });
});

describe('github', () => {
    it('tells you about reviews, assignments and mentions in your repos since it was connected', async () => {
        const queries: Array<string> = [];
        const server = Bun.serve({
            port: 0,
            fetch: (request) => {
                const q = new URL(request.url).searchParams.get('q') ?? '';
                queries.push(q);
                const item = {
                    number: 7,
                    title: 'Faster startup',
                    html_url: 'https://gh/pr/7',
                    updated_at: '2026-11-19T09:00:00Z',
                    user: { login: 'ann' },
                    repository_url: 'https://api.github.com/repos/me/app',
                    pull_request: {},
                };
                return Response.json({ items: q.includes('review-requested') ? [item] : [] });
            },
        });
        const { host, happened } = fakeHost({ since: '2026-11-18T00:00:00Z' });
        const running = github.start(
            { token: 't', repos: ['me/app'], api: server.url.origin },
            host,
        );
        await until(() => happened.length > 0);
        await running.stop();
        void server.stop(true);
        expect(happened[0]?.text).toBe('ann asks for your review: Faster startup (me/app#7)');
        expect(queries).toEqual([
            'is:open is:pr review-requested:@me repo:me/app updated:>2026-11-18T00:00:00Z',
            'is:open assignee:@me repo:me/app updated:>2026-11-18T00:00:00Z',
            'mentions:@me repo:me/app updated:>2026-11-18T00:00:00Z',
        ]);
    });
});

describe('signing in with a GitHub account instead of a token', () => {
    it("calls with the account's token, tells sedge when GitHub refuses it, and wants exactly one of the two", async () => {
        const seen: Array<string | null> = [];
        let refuse = false;
        const server = Bun.serve({
            port: 0,
            fetch: (request) => {
                seen.push(request.headers.get('authorization'));
                if (refuse) return Response.json({ message: 'Bad credentials' }, { status: 401 });
                return Response.json({ workflow_runs: [] });
            },
        });
        const asked: Array<[string, ReadonlyArray<string>]> = [];
        const refused: Array<string> = [];
        const { host } = fakeHost({ since: '2026-11-18T00:00:00Z' });
        const signedIn = {
            ...host,
            accessToken: async (account: string, scopes: ReadonlyArray<string>) => {
                asked.push([account, scopes]);
                return 'gho-account';
            },
            tokenRefused: (account: string) => void refused.push(account),
        };
        const login = { account: 'gh', provider: 'github', address: 'octocat' };
        const running = ci.start(
            { repo: 'me/app', account: login, api: server.url.origin },
            signedIn,
        );
        await until(() => seen.length > 0);
        await running.stop();
        expect(seen[0]).toBe('Bearer gho-account');
        // Only what the kind declared: repo, for private repositories and their Actions.
        expect(asked[0]).toEqual(['gh', ['repo']]);

        // GitHub says the token is no good (revoked): sedge is told, to ask for a new sign-in.
        refuse = true;
        const again = ci.start(
            { repo: 'me/app', account: login, api: server.url.origin },
            signedIn,
        );
        await until(() => refused.length > 0);
        await again.stop();
        void server.stop(true);
        expect(refused[0]).toBe('gh');

        expect(() => ci.start({ repo: 'me/app', token: 't', account: login }, signedIn)).toThrow(
            /either account \(an account\) or token, not both/,
        );
        expect(() => github.start({}, signedIn)).toThrow(/token or account .* is needed/);
        // Before the token is typed, a check lets it come later; given both, it says so.
        expect(github.check({})).toBeUndefined();
        expect(github.check({ account: 'gh', token: 't' })).toMatch(/not both/);
        // The kinds tell sedge an account can stand in for the token.
        expect(github.fields.find((f) => f.name === 'account')).toMatchObject({
            instead: 'token',
            account: [{ name: 'github', scopes: ['repo'] }],
        });
    });
});

it('watches a public project without signing in and ignores old releases, drafts and previews', async () => {
    const asked: Array<[string, string | null]> = [];
    const make = (id: number) => ({
        id,
        tag_name: 'v' + id,
        name: null,
        html_url: 'https://example.org/' + id,
        prerelease: false,
        draft: false,
        published_at: '2026-12-01T00:00:00Z',
    });
    let rows = [make(1)];
    const server = Bun.serve({
        port: 0,
        fetch(req) {
            asked.push([new URL(req.url).pathname, req.headers.get('authorization')]);
            return Response.json(rows);
        },
    });
    const memo: Record<string, string> = {};
    const { host, happened } = fakeHost(memo);
    const check = async () => {
        let ready = false;
        const running = release.start(
            { repo: 'https://github.com/one/app/releases/', api: server.url.origin },
            {
                ...host,
                status: (line) => {
                    if (line.includes('Watching releases')) ready = true;
                },
            },
        );
        try {
            await until(() => ready);
            expect(ready).toBe(true);
        } finally {
            await running.stop();
        }
    };
    try {
        await check();
        expect(happened).toEqual([]);
        rows = [{ ...make(4), draft: true }, { ...make(3), prerelease: true }, make(2), make(1)];
        await check();
        await check();
        expect(asked[0]).toEqual(['/repos/one/app/releases', null]);
        expect(happened.map((h) => h.details)).toMatchObject([
            { repo: 'one/app', tag: 'v2', url: 'https://example.org/2' },
        ]);
    } finally {
        void server.stop(true);
    }
});
