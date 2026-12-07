import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { watchMcpFiles } from './mcp-watch';

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/**
 * Makes a change until the watcher answers it: fs.watch takes a moment to start (longer while the
 * whole suite runs), and a write before that isn't seen. Fails after 10 s of no answer.
 */
async function changeUntil(answered: () => boolean, change: () => Promise<unknown>) {
    for (const end = Date.now() + 10_000; Date.now() < end;) {
        await change();
        for (const by = Date.now() + 250; Date.now() < by; await wait(10)) if (answered()) return;
    }
    throw new Error('the watcher never answered');
}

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
        await changeUntil(
            () => reloads > 0,
            async () => {
                await writeFile(join(dir, 'mcp-auth.json'), '{"elevenlabs": {}}');
                await writeFile(join(dir, 'mcp.json'), '{"mcpServers": {}}');
            },
        );
        // Once: its own write, and the quiet after it, don't start another.
        await wait(500);
        expect(reloads).toBe(1);
        // Other files in the folder don't.
        await writeFile(join(dir, 'settings.json'), '{}');
        await wait(150);
        expect(reloads).toBe(1);
        // A later sign-in does.
        await changeUntil(
            () => reloads > 1,
            () => writeFile(join(dir, 'mcp-auth.json'), '{"other": {}}'),
        );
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
        await changeUntil(
            () => reloads > 0,
            () => writeFile(join(dir, 'mcp.json'), '{"mcpServers": {}}'),
        );
        expect(reloads).toBe(1);
        stop();
        // A path that can't be a folder (under a file): no watcher, and no throw.
        expect(() =>
            watchMcpFiles(join(dir, 'mcp.json', 'x'), async () => undefined)(),
        ).not.toThrow();
    });
});
