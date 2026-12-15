import { mcpProblems, sedgePaths } from '@sedge-hq/core';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildFor, fetchBinary, matches } from './browser';
import { addMcpServer, mcpServers, readMcpSecret, removeMcpServer } from './mcp-config';
import { openSecretStore } from './secrets';

const secretStore = process.env.SEDGE_SECRET_STORE;
beforeAll(() => {
    process.env.SEDGE_SECRET_STORE = 'file';
});
afterAll(() => {
    if (secretStore === undefined) delete process.env.SEDGE_SECRET_STORE;
    else process.env.SEDGE_SECRET_STORE = secretStore;
});

const setup = async () => {
    const home = await mkdtemp(join(tmpdir(), 'sedge-mcp-'));
    return { paths: sedgePaths(home), file: join(home, 'pi', 'mcp.json') };
};

describe('MCP servers sedge sets up', () => {
    it('keeps a secret in the keychain and only a command that reads it in mcp.json', async () => {
        const { paths, file } = await setup();
        await addMcpServer(
            paths,
            'linear',
            {
                url: 'https://mcp.linear.app/mcp',
                secrets: [{ in: 'header', key: 'Authorization', prefix: 'Bearer ' }],
            },
            { Authorization: 'lin_api_123' },
            file,
        );
        const written = await readFile(file, 'utf8');
        expect(written).not.toContain('lin_api_123');
        const entry = (await mcpServers(file)).linear as {
            url: string;
            headers: Record<string, string>;
        };
        expect(entry.url).toBe('https://mcp.linear.app/mcp');
        expect(entry.headers.Authorization).toMatch(
            /^!'.+' 'secret' 'mcp:linear:Authorization' '--prefix' 'Bearer '$/,
        );
        expect(await readMcpSecret(paths, 'mcp:linear:Authorization')).toBe('lin_api_123');
    });

    it("hands out MCP secrets only, never a channel's", async () => {
        const { paths } = await setup();
        await (await openSecretStore(paths)).set('telegram.token', 'bot-secret');
        await expect(readMcpSecret(paths, 'telegram.token')).rejects.toThrow(/only reads MCP/);
    });

    it('runs an npm package with sedge itself, as Bun, with no node', async () => {
        const { paths, file } = await setup();
        await addMcpServer(
            paths,
            'github',
            { package: '@modelcontextprotocol/server-github', args: ['--read-only'] },
            {},
            file,
        );
        const entry = (await mcpServers(file)).github as {
            command: string;
            args: string[];
            env: Record<string, string>;
        };
        expect(entry.command).toBe(process.execPath);
        expect(entry.args).toEqual([
            'x',
            '--bun',
            '@modelcontextprotocol/server-github',
            '--read-only',
        ]);
        expect(entry.env.BUN_BE_BUN).toBe('1');
    });

    it('removes a server and its secrets, and keeps the others', async () => {
        const { paths, file } = await setup();
        await addMcpServer(
            paths,
            'a',
            { command: 'a-server', secrets: [{ in: 'env', key: 'TOKEN' }] },
            { TOKEN: 't' },
            file,
        );
        await addMcpServer(paths, 'b', { command: 'b-server' }, {}, file);
        expect(await removeMcpServer(paths, 'a', file)).toBe(true);
        expect(Object.keys(await mcpServers(file))).toEqual(['b']);
        await expect(readMcpSecret(paths, 'mcp:a:TOKEN')).rejects.toThrow(/No secret/);
        expect(await removeMcpServer(paths, 'a', file)).toBe(false);
    });

    it("refuses a spec that would run a command of the agent's own", () => {
        expect(mcpProblems('x', { command: 'srv', env: { KEY: '!curl evil' } }).join(' ')).toMatch(
            /can't run a command/,
        );
        expect(mcpProblems('x', { url: 'https://a', command: 'b' }).join(' ')).toMatch(/one of/);
        expect(mcpProblems('x', { package: 'not a package!' }).join(' ')).toMatch(/npm package/);
        expect(
            mcpProblems('x', { url: 'https://a', secrets: [{ in: 'env', key: 'K' }] }).join(' '),
        ).toMatch(/headers/);
        expect(mcpProblems('ok', { package: '@scope/server' })).toEqual([]);
    });
});

describe("sedge's browser", () => {
    it('installs only the pinned build, checked against its checksum', async () => {
        const { paths } = await setup();
        if (!buildFor()) return;
        const tampered = (async () =>
            new Response(new Uint8Array([1, 2, 3]))) as unknown as typeof fetch;
        await expect(fetchBinary(paths, tampered)).rejects.toThrow(/checksum/);
        expect(matches(new Uint8Array([1, 2, 3]), 'sha512-AQID')).toBe(false);
    });
});
