import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { watchMcpFiles } from './mcp-watch';

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

describe('signing in to an MCP server', () => {
    it('reconnects the servers once after mcp-auth.json or mcp.json changes, with no restart', async () => {
        const dir = await mkdtemp(join(tmpdir(), 'sedge-mcp-watch-'));
        let reloads = 0;
        const stop = watchMcpFiles(
            dir,
            async () => {
                reloads++;
                // What the reload writes itself (a refreshed token) doesn't start another.
                await writeFile(join(dir, 'mcp-auth.json'), '{"refreshed": true}');
            },
            { settle: 50, quiet: 300 },
        );
        await writeFile(join(dir, 'mcp-auth.json'), '{"elevenlabs": {}}');
        await writeFile(join(dir, 'mcp.json'), '{"mcpServers": {}}');
        await wait(500);
        expect(reloads).toBe(1);
        // Other files in the folder don't.
        await writeFile(join(dir, 'settings.json'), '{}');
        await wait(150);
        expect(reloads).toBe(1);
        // A later sign-in does.
        await writeFile(join(dir, 'mcp-auth.json'), '{"other": {}}');
        await wait(200);
        expect(reloads).toBe(2);
        stop();
    });

    it("watches a folder that isn't there yet, and never throws", async () => {
        const dir = join(await mkdtemp(join(tmpdir(), 'sedge-mcp-watch-')), 'pi', 'agent');
        let reloads = 0;
        const stop = watchMcpFiles(
            dir,
            async () => {
                reloads++;
            },
            { settle: 50, quiet: 100 },
        );
        await writeFile(join(dir, 'mcp.json'), '{"mcpServers": {}}');
        await wait(300);
        expect(reloads).toBe(1);
        stop();
        // A path that can't be a folder (under a file): no watcher, and no throw.
        expect(() =>
            watchMcpFiles(join(dir, 'mcp.json', 'x'), async () => undefined)(),
        ).not.toThrow();
    });
});
