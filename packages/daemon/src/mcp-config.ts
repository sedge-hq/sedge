import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { type McpServerSpec, piAgentDir, selfCommand, type SedgePaths } from '@sedge-hq/core';
import { openSecretStore } from './secrets';

/**
 * MCP servers sedge sets up (`add_mcp_server`, once you approve): written into pi's mcp.json, the
 * one file the daemon, `sedge` and pi itself read, so a server is there for all of them. Secrets
 * (API keys, tokens) go to the OS keychain; mcp.json only runs `sedge secret <name>` for them,
 * which hands out MCP secrets and nothing else.
 */

export const MCP_SECRET = /^mcp:[a-z0-9][a-z0-9_-]*:[A-Za-z0-9_-]+$/i;
export const mcpSecretName = (server: string, key: string) => `mcp:${server}:${key}`;

export const mcpFile = () => join(piAgentDir(), 'mcp.json');

type McpJson = { mcpServers?: Record<string, unknown>; [key: string]: unknown };

const readMcp = async (file: string): Promise<McpJson> =>
    readFile(file, 'utf8').then(
        (text) => JSON.parse(text) as McpJson,
        (error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') return {};
            throw error;
        },
    );

const writeMcp = async (file: string, value: McpJson) => {
    await mkdir(dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    await writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
    await rename(temp, file);
};

/** The servers in mcp.json, by name, as they're written. */
export const mcpServers = async (file = mcpFile()) => (await readMcp(file)).mcpServers ?? {};

/** How mcp.json reads a secret: by running `sedge secret`, quoted for a shell. */
export const secretCommand = (name: string, prefix?: string) => {
    const quote = (part: string) => `'${part.replace(/'/g, `'\\''`)}'`;
    const parts = [...selfCommand('secret', name), ...(prefix ? ['--prefix', prefix] : [])];
    return `!${parts.map(quote).join(' ')}`;
};

/** Writes a server into mcp.json, its secrets into the keychain. */
export const addMcpServer = async (
    paths: SedgePaths,
    name: string,
    spec: McpServerSpec,
    values: Readonly<Record<string, string>>,
    file = mcpFile(),
) => {
    const store = await openSecretStore(paths);
    const env: Record<string, string> = { ...spec.env };
    const headers: Record<string, string> = { ...spec.headers };
    for (const secret of spec.secrets ?? []) {
        const value = values[secret.key];
        if (!value) throw new Error(`${secret.key} wasn't given.`);
        const stored = mcpSecretName(name, secret.key);
        await store.set(stored, value);
        (secret.in === 'env' ? env : headers)[secret.key] = secretCommand(stored, secret.prefix);
    }
    // A package runs with sedge's own Bun: the compiled binary is Bun itself with BUN_BE_BUN set,
    // and a source checkout runs on Bun already. `x` fetches the package and starts it.
    const command = spec.package ? process.execPath : spec.command;
    const runner = spec.package
        ? { args: ['x', spec.package, ...(spec.args ?? [])], env: { ...env, BUN_BE_BUN: '1' } }
        : { args: [...(spec.args ?? [])], env };
    const entry = spec.url
        ? { url: spec.url, ...(Object.keys(headers).length ? { headers } : {}) }
        : {
              command,
              ...(runner.args.length ? { args: runner.args } : {}),
              ...(Object.keys(runner.env).length ? { env: runner.env } : {}),
          };
    const json = await readMcp(file);
    await writeMcp(file, { ...json, mcpServers: { ...json.mcpServers, [name]: entry } });
};

/** Removes a server from mcp.json and its secrets from the keychain; false when there's none. */
export const removeMcpServer = async (paths: SedgePaths, name: string, file = mcpFile()) => {
    const json = await readMcp(file);
    const entry = json.mcpServers?.[name] as
        | { env?: Record<string, string>; headers?: Record<string, string> }
        | undefined;
    if (!entry) return false;
    const store = await openSecretStore(paths);
    for (const key of [...Object.keys(entry.env ?? {}), ...Object.keys(entry.headers ?? {})])
        await store.delete(mcpSecretName(name, key)).catch(() => undefined);
    const { [name]: _gone, ...rest } = json.mcpServers ?? {};
    await writeMcp(file, { ...json, mcpServers: rest });
    return true;
};

/** `sedge secret <name>`: an MCP secret from the keychain, for mcp.json; nothing else. */
export const readMcpSecret = async (paths: SedgePaths, name: string) => {
    if (!MCP_SECRET.test(name))
        throw new Error("sedge secret only reads MCP servers' secrets (mcp:<server>:<key>).");
    const value = await (await openSecretStore(paths)).get(name);
    if (value === undefined)
        throw new Error(`No secret ${name}: add the server again (add_mcp_server).`);
    return value;
};
