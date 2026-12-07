import { mkdirSync, watch } from 'node:fs';

/** The files that say which MCP servers there are and how they're signed in to. */
const FILES = new Set(['mcp.json', 'mcp-auth.json']);

/**
 * Calls `changed` once things settle after mcp.json or mcp-auth.json in `dir` changes: a server
 * added or edited, or a sign-in finished in a chat or a terminal. The daemon then connects its MCP
 * servers again, so a sign-in takes without restarting sedge. What `changed` itself writes there
 * (a token it refreshed while connecting) doesn't start it again: changes during it and for
 * `quiet` after are let go. A folder that isn't there yet (a new computer, before pi or sedge ever
 * wrote to it) is made first; one that can't be watched isn't, and never stops the daemon. Returns
 * a function that stops watching.
 */
export function watchMcpFiles(
    dir: string,
    changed: () => Promise<unknown>,
    { settle = 1000, quiet = 3000 }: { settle?: number; quiet?: number } = {},
) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busyUntil = 0;
    let watcher: ReturnType<typeof watch>;
    try {
        mkdirSync(dir, { recursive: true, mode: 0o700 });
        watcher = watch(dir, (_event, file) => {
            if (!file || !FILES.has(String(file)) || Date.now() < busyUntil) return;
            clearTimeout(timer);
            timer = setTimeout(() => {
                busyUntil = Number.POSITIVE_INFINITY;
                void changed()
                    .catch(() => undefined)
                    .finally(() => (busyUntil = Date.now() + quiet));
            }, settle);
        });
    } catch {
        return () => clearTimeout(timer);
    }
    // A folder that goes away (a test's) just stops being watched.
    watcher.on('error', () => watcher.close());
    return () => {
        clearTimeout(timer);
        watcher.close();
    };
}
