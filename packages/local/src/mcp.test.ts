import type { Happening, McpServers } from '@sedge-hq/kit';
import { describe, expect, it } from 'vitest';
import mcp, { itemKey, listIn, parseArguments } from './mcp';

const until = async (check: () => boolean, tries = 300) => {
    for (let i = 0; i < tries && !check(); i++) await Bun.sleep(10);
};

/** A host whose MCP servers answer what `answer` says, counting the calls. */
const hostWith = (servers?: Partial<McpServers>) => {
    const memo = new Map<string, string>();
    const happened: Array<Happening> = [];
    const statuses: Array<string> = [];
    const calls: Array<{ server: string; tool: string; args: unknown }> = [];
    const host = {
        status: (line: string) => void statuses.push(line),
        memoGet: async (key: string) => memo.get(key),
        memoSet: async (key: string, value: string) => void memo.set(key, value),
        happened: async (h: Happening) => void happened.push(h),
        received: async () => {},
        claim: async () => false,
        ...(servers
            ? {
                  mcp: {
                      servers: async () => [],
                      tools: async () => [],
                      read: async () => '',
                      ...servers,
                      call: async (
                          server: string,
                          tool: string,
                          args?: Record<string, unknown>,
                      ) => {
                          calls.push({ server, tool, args });
                          return servers.call!(server, tool, args);
                      },
                  } satisfies McpServers,
              }
            : {}),
    };
    return { host, happened, statuses, calls };
};

/** Every 30 ms instead of minutes. */
const FAST = 0.0005;

describe('mcp signal', () => {
    it('reports each new item of a list a tool answers, once, after learning the first list', async () => {
        const issues = [
            { id: 1, title: 'Login fails', html_url: 'https://example.com/1' },
            { id: 2, title: 'Slow search', html_url: 'https://example.com/2' },
        ];
        const { host, happened, calls } = hostWith({
            call: async () => ({
                text: JSON.stringify(issues),
                isError: false,
                structured: { issues: [...issues] },
            }),
        });
        const running = mcp.start(
            {
                server: 'github',
                tool: 'list_issues',
                arguments: '{"repo": "acme/app", "state": "open"}',
                minutes: FAST,
            },
            host,
        );
        await until(() => calls.length >= 2);
        // The first lists were only learnt.
        expect(happened).toEqual([]);
        issues.push({ id: 3, title: 'Crash on save', html_url: 'https://example.com/3' });
        await until(() => happened.length > 0);
        const seen = calls.length;
        await until(() => calls.length >= seen + 2);
        await running.stop();
        expect(happened).toHaveLength(1);
        expect(happened[0]!.text).toBe(
            'New from github/list_issues: Crash on save (https://example.com/3)',
        );
        expect(happened[0]!.key).toBe('id:3');
        expect(calls[0]).toEqual({
            server: 'github',
            tool: 'list_issues',
            args: { repo: 'acme/app', state: 'open' },
        });
    });

    it('reports a resource whose text changes, with the new text', async () => {
        let status = 'all good';
        let reads = 0;
        const { host, happened } = hostWith({
            call: async () => ({ text: '', isError: false }),
            read: async (server, uri) => {
                reads++;
                expect([server, uri]).toEqual(['ops', 'status://prod']);
                return status;
            },
        });
        const running = mcp.start(
            { server: 'ops', resource: 'status://prod', minutes: FAST },
            host,
        );
        await until(() => reads >= 2);
        expect(happened).toEqual([]);
        status = 'database down';
        await until(() => happened.length > 0);
        await running.stop();
        expect(happened[0]!.text).toBe('ops status://prod answers something new:\ndatabase down');
    });

    it('says why when the tool fails, and reports nothing', async () => {
        const { host, happened, statuses, calls } = hostWith({
            call: async () => ({ text: 'repo not found', isError: true }),
        });
        const running = mcp.start({ server: 'github', tool: 'list_issues', minutes: FAST }, host);
        await until(() => statuses.some((s) => s.includes('repo not found')));
        await running.stop();
        expect(calls.length).toBeGreaterThan(0);
        expect(happened).toEqual([]);
        expect(statuses.find((s) => s.includes('repo not found'))).toContain(
            'github/list_issues failed: repo not found',
        );
    });

    it('on a sedge too old to lend kinds its MCP servers, says to update', async () => {
        const { host, statuses } = hostWith();
        const running = mcp.start({ server: 'github', tool: 'list_issues', minutes: FAST }, host);
        await until(() => statuses.some((s) => s.includes('too old')));
        await running.stop();
        expect(statuses.some((s) => s.includes('update it (sedge update)'))).toBe(true);
    });

    it('needs a tool or a resource, not both', async () => {
        const { host, statuses } = hostWith({ call: async () => ({ text: '', isError: false }) });
        const running = mcp.start(
            { server: 'github', tool: 'a', resource: 'b://c', minutes: FAST },
            host,
        );
        await until(() => statuses.some((s) => s.includes('either tool')));
        await running.stop();
        expect(statuses.some((s) => s.includes('Give either tool'))).toBe(true);
    });
});

describe('mcp signal, reading answers', () => {
    it('finds the list in an answer, or none', () => {
        expect(listIn([1, 2])).toEqual([1, 2]);
        expect(listIn({ issues: [1], total: 1 })).toEqual([1]);
        expect(listIn({ a: [1], b: [2] })).toBeUndefined();
        expect(listIn('text')).toBeUndefined();
    });

    it('tells items apart by id, url or number, else by their contents', () => {
        expect(itemKey({ id: 7, title: 'x' })).toBe('id:7');
        expect(itemKey({ url: 'https://e.com/a' })).toBe('url:https://e.com/a');
        expect(itemKey({ title: 'x' })).toBe(itemKey({ title: 'x' }));
        expect(itemKey({ title: 'x' })).not.toBe(itemKey({ title: 'y' }));
    });

    it('takes arguments as a JSON object, and says what is wrong otherwise', () => {
        expect(parseArguments(undefined)).toEqual({});
        expect(parseArguments('{"q": "bug"}')).toEqual({ q: 'bug' });
        expect(() => parseArguments('[1]')).toThrow(/JSON object/);
        expect(() => parseArguments('{q: bug}')).toThrow(/isn't JSON/);
    });
});
