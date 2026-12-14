import { describe, expect, it } from 'vitest';
import {
    problemsTitle,
    problemWords,
    readAnswer,
    readProblems,
    parseMcpList,
    serverPackage,
    serverArguments,
    serverSource,
    serverStatus,
} from '../src/mcp-words';

describe('adding a package without a command line', () => {
    it('shows the installed package across platforms without hiding custom commands', () => {
        expect(
            serverSource(
                '/Applications/Sedge.app/Contents/MacOS/sedge x --bun @sample/files@2 /My Folder',
            ),
        ).toBe('@sample/files@2 /My Folder');
        expect(
            serverSource(
                String.raw`C:\Program Files\Sedge\sedge.exe x --bun @sample/files C:\Notes`,
            ),
        ).toBe(String.raw`@sample/files C:\Notes`);
        expect(serverSource('my-program x --bun option')).toBe('my-program x --bun option');
    });
    it('keeps the version and quoted paths when someone pastes setup instructions', () => {
        const source = String.raw`npx -y @sample/files@1.2.1 "C:\Users\My Files" --read-only`;
        expect(serverPackage(source)).toEqual({
            package: '@sample/files@1.2.1',
            args: [String.raw`C:\Users\My Files`, '--read-only'],
        });
        expect(serverPackage("npm:notes-mcp '/home/me/My Notes'")).toEqual({
            package: 'notes-mcp',
            args: ['/home/me/My Notes'],
        });
        expect(serverArguments('"/path with spaces/my-server" --flag')).toEqual([
            '/path with spaces/my-server',
            '--flag',
        ]);
    });
    it('refuses incomplete quotes, unsupported flags and a web address as a package', () => {
        for (const text of [
            'npx -y',
            'npx --package foo',
            'https://example.com/mcp',
            'notes "incomplete',
            'npm install sample',
            './tool',
        ]) {
            expect(serverPackage(text)).toBeUndefined();
        }
    });
});

// As pi writes it (dist/extensions/mcp: reportProblems).
const REPORT = [
    'MCP servers need attention:',
    '  config: mcp.json: "url" must be a string',
    '  garden: failed: MCP connection closed',
    '  docs: search: failed: ECONNREFUSED: Unable to connect. Is the computer able to access the url?',
    '  issues: needs sign-in',
    'Run /mcp to fix.',
].join('\n');

describe("a chat's MCP problems", () => {
    it('are read from what pi tells a terminal', () => {
        const found = readProblems(REPORT)!;
        expect(found.map((p) => [p.name, p.state, problemWords(p)])).toEqual([
            [null, 'failed', 'mcp.json: "url" must be a string'],
            ['garden', 'failed', 'It started and quit straight away.'],
            ['docs: search', 'failed', 'Nothing answered at its address.'],
            ['issues', 'sign-in', 'It needs you to sign in.'],
        ]);
        expect(problemsTitle(found)).toBe("3 MCP servers didn't connect");
        expect(problemsTitle(found.slice(3))).toBe('1 MCP server needs you to sign in');
    });

    it('leave other messages in the chat', () => {
        expect(readProblems('Reloaded.')).toBeNull();
        expect(readAnswer('garden', 'Deploy finished.', false)).toBeNull();
        expect(
            readAnswer('garden', 'Reconnected to MCP server "notes" (connected · 3 tools).', false),
        ).toBeNull();
    });

    it('take pi’s answer to Try again and Sign in', () => {
        expect(
            readAnswer('garden', 'Reconnected to MCP server "garden" (connected · 1 tool).', false),
        ).toEqual({ state: 'connected', detail: '1 tool' });
        expect(readAnswer('issues', 'Signed in to MCP server "issues" (2 tools).', false)).toEqual({
            state: 'connected',
            detail: '2 tools',
        });
        expect(
            readAnswer('garden', 'Reconnected to MCP server "garden" (needs sign-in).', false),
        ).toEqual({ state: 'sign-in', detail: '' });
        expect(readAnswer('garden', 'MCP connection closed', true)).toEqual({
            state: 'failed',
            detail: 'MCP connection closed',
        });
        // Still going: the browser is open.
        expect(
            readAnswer(
                'issues',
                'Sign in to MCP server "issues" in your browser:\nhttps://issues.test/authorize',
                false,
            ),
        ).toEqual({});
    });
});

describe("Connectors' list of MCP servers", () => {
    const basic = {
        scope: 'global',
        transport: 'python status.py',
        tools: [],
        exposure: 'codemode',
    };
    it('never calls a disconnected server connected, even if its name contains "tools"', () => {
        const { servers, errors } = parseMcpList(
            JSON.stringify({
                servers: [
                    { ...basic, name: 'tools', state: 'not connected' },
                    { ...basic, name: 'notes', state: 'connected', tools: ['read'] },
                    { ...basic, name: 'other', state: 'disabled', scope: 'project' },
                ],
                errors: ['One more entry has invalid settings.'],
            }),
        );
        expect(servers.map(serverStatus)).toEqual([
            'Not connected',
            'Connected, 1 tool',
            'Turned off',
        ]);
        expect(errors).toEqual(['One more entry has invalid settings.']);
        expect(servers[2]?.scope).toBe('project');
    });
    it('shows a server that needs you to sign in, apart from the one before it', () => {
        const { servers } = parseMcpList(
            JSON.stringify({
                servers: [
                    {
                        ...basic,
                        name: 'deploy-watch',
                        state: 'connected',
                        tools: ['sample', 'require_result', 'rollback'],
                        transport: 'python deploy_watch.py',
                    },
                    {
                        ...basic,
                        name: 'elevenlabs',
                        state: 'needs-auth',
                        transport: 'https://api.elevenlabs.io/v1/mcp',
                    },
                ],
                errors: [],
            }),
        );
        expect(servers.map((s) => [s.name, s.state, s.target, s.error])).toEqual([
            ['deploy-watch', 'connected', 'python deploy_watch.py', null],
            ['elevenlabs', 'sign-in', 'https://api.elevenlabs.io/v1/mcp', null],
        ]);
        expect(servers[0]!.toolNames).toEqual(['sample', 'require_result', 'rollback']);
    });
    it('does not mistake a failed or incomplete report for an empty list', () => {
        expect(() => parseMcpList('')).toThrow();
        expect(() => parseMcpList('{"errors":[]}')).toThrow();
        expect(() => parseMcpList('{"servers":[{"name":"one"}],"errors":[]}')).toThrow();
    });
});
