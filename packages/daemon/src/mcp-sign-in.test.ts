import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { prepareMcpSignIn, saveMcpServer } from './mcp-config';

const setup = async (servers: Record<string, unknown>) => {
    const file = join(await mkdtemp(join(tmpdir(), 'sedge-mcp-sign-in-')), 'mcp.json');
    await writeFile(file, JSON.stringify({ mcpServers: servers }));
    const read = async () =>
        (JSON.parse(await readFile(file, 'utf8')) as { mcpServers: Record<string, unknown> })
            .mcpServers;
    return { file, read };
};

// ElevenLabs' documents, as its server publishes them: no registration, documents taken.
const elevenlabs: Record<string, unknown> = {
    'https://api.elevenlabs.io/.well-known/oauth-protected-resource/v1/mcp': {
        resource: 'https://api.elevenlabs.io/v1/mcp',
        authorization_servers: ['https://api.us.elevenlabs.io'],
    },
    'https://api.us.elevenlabs.io/.well-known/oauth-authorization-server': {
        issuer: 'https://api.us.elevenlabs.io',
        token_endpoint_auth_methods_supported: ['none'],
        client_id_metadata_document_supported: true,
    },
};
const fetched = (docs: Record<string, unknown>) => async (url: string) => docs[url];

describe('signing in to an MCP server', () => {
    it('identifies with a Client ID Metadata Document where the server takes no registrations', async () => {
        const t = await setup({ elevenlabs: { url: 'https://api.elevenlabs.io/v1/mcp' } });
        expect(await prepareMcpSignIn('elevenlabs', t.file, fetched(elevenlabs))).toBe(true);
        expect((await t.read()).elevenlabs).toEqual({
            url: 'https://api.elevenlabs.io/v1/mcp',
            oauth: { clientRegistration: 'cimd' },
        });
    });

    it('leaves a server that registers clients, or has a token, as it is', async () => {
        const t = await setup({
            registers: { url: 'https://mcp.example.com/mcp' },
            token: {
                url: 'https://api.elevenlabs.io/v1/mcp',
                headers: { Authorization: 'Bearer ${TOKEN}' },
            },
        });
        const registering = fetched({
            'https://mcp.example.com/.well-known/oauth-authorization-server': {
                registration_endpoint: 'https://mcp.example.com/register',
                client_id_metadata_document_supported: true,
            },
        });
        expect(await prepareMcpSignIn('registers', t.file, registering)).toBe(false);
        expect(await prepareMcpSignIn('token', t.file, fetched(elevenlabs))).toBe(false);
        expect((await t.read()).registers).toEqual({ url: 'https://mcp.example.com/mcp' });
    });
});

describe('editing an MCP server', () => {
    it('saves a remote or local entry, and refuses one that is neither', async () => {
        const t = await setup({ docs: { url: 'https://old.example.com/mcp' } });
        await saveMcpServer(
            'docs',
            { url: 'https://new.example.com/mcp', headers: { 'x-key': '${KEY}' } },
            t.file,
        );
        expect((await t.read()).docs).toEqual({
            url: 'https://new.example.com/mcp',
            headers: { 'x-key': '${KEY}' },
        });
        await expect(saveMcpServer('docs', { headers: {} }, t.file)).rejects.toThrow(
            'a "url" (remote) or a "command"',
        );
        await expect(saveMcpServer('docs', { url: 'ftp://x' }, t.file)).rejects.toThrow('https://');
        await expect(saveMcpServer('nope', { command: 'uvx' }, t.file)).rejects.toThrow(
            'no MCP server called nope',
        );
    });
});
