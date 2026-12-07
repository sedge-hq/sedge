import { describe, expect, it } from 'vitest';
import {
    problemsTitle,
    problemWords,
    readAnswer,
    readProblems,
    parseMcpList,
} from '../src/mcp-words';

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
    it('shows a server that needs you to sign in, apart from the one before it', () => {
        const servers = parseMcpList(
            [
                'deploy-watch: connected, 3 tools (codemode, global)',
                '  python deploy_watch.py',
                '  tools: sample, require_result, rollback',
                'elevenlabs: needs sign-in (codemode, global)',
                '  https://api.elevenlabs.io/v1/mcp',
                '  sign in with: sedge mcp login elevenlabs',
            ].join('\n'),
        );
        expect(servers.map((s) => [s.name, s.state, s.target, s.error])).toEqual([
            ['deploy-watch', 'connected', 'python deploy_watch.py', null],
            ['elevenlabs', 'sign-in', 'https://api.elevenlabs.io/v1/mcp', null],
        ]);
        expect(servers[0]!.toolNames).toEqual(['sample', 'require_result', 'rollback']);
    });
});
