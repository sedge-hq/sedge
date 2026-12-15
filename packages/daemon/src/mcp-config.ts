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
    // and a source checkout runs on Bun already. Force Bun for a package with a Node shebang.
    const command = spec.package ? process.execPath : spec.command;
    const runner = spec.package
        ? {
              args: ['x', '--bun', spec.package, ...(spec.args ?? [])],
              env: { ...env, BUN_BE_BUN: '1' },
          }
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

type AuthServerMetadata = {
    readonly registration_endpoint?: string;
    readonly client_id_metadata_document_supported?: boolean;
};

/**
 * How sedge's MCP client should identify itself to an authorization server: `cimd` (a Client ID
 * Metadata Document) for one that can't register clients but takes documents (ElevenLabs), else
 * pi's own choice. pi registers when it runs under another name, which such a server refuses.
 */
export const clientRegistrationFor = (metadata: AuthServerMetadata | undefined) =>
    metadata && !metadata.registration_endpoint && metadata.client_id_metadata_document_supported
        ? ('cimd' as const)
        : undefined;

/** A well-known document for `url` (RFC 8414 and RFC 9728 put the path after it), or undefined. */
const wellKnown = async (
    url: string,
    name: string,
    get: (url: string) => Promise<unknown>,
): Promise<Record<string, unknown> | undefined> => {
    const { origin, pathname } = new URL(url);
    const path = pathname === '/' ? '' : pathname.replace(/\/$/, '');
    for (const candidate of [
        `${origin}/.well-known/${name}${path}`,
        `${origin}/.well-known/${name}`,
    ]) {
        const found = await get(candidate).catch(() => undefined);
        if (found && typeof found === 'object') return found as Record<string, unknown>;
    }
    return undefined;
};

const getJson = async (url: string) => {
    const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    return response.ok ? ((await response.json()) as unknown) : undefined;
};

/**
 * Gets a remote server ready to sign in to: when its authorization server takes only Client ID
 * Metadata Documents, its entry says so (`oauth.clientRegistration: "cimd"`). True when it changed.
 * A server with a token, a registered client or a choice of its own is left as it is.
 */
export const prepareMcpSignIn = async (
    name: string,
    file = mcpFile(),
    get: (url: string) => Promise<unknown> = getJson,
) => {
    const json = await readMcp(file);
    const entry = json.mcpServers?.[name] as
        | {
              url?: string;
              headers?: Record<string, string>;
              auth?: unknown;
              oauth?: { clientId?: string; clientRegistration?: string };
          }
        | undefined;
    if (!entry) throw new Error(`There's no MCP server called ${name}.`);
    if (
        !entry.url ||
        entry.auth ||
        Object.keys(entry.headers ?? {}).some((h) => h.toLowerCase() === 'authorization') ||
        entry.oauth?.clientId ||
        entry.oauth?.clientRegistration
    )
        return false;
    const resource = await wellKnown(entry.url, 'oauth-protected-resource', get);
    const issuer =
        (resource?.authorization_servers as ReadonlyArray<string> | undefined)?.[0] ??
        new URL(entry.url).origin;
    const metadata =
        (await wellKnown(issuer, 'oauth-authorization-server', get)) ??
        (await wellKnown(issuer, 'openid-configuration', get));
    const registration = clientRegistrationFor(metadata as AuthServerMetadata | undefined);
    if (!registration) return false;
    await writeMcp(file, {
        ...json,
        mcpServers: {
            ...json.mcpServers,
            [name]: { ...entry, oauth: { ...entry.oauth, clientRegistration: registration } },
        },
    });
    return true;
};

/**
 * Replaces a server's entry in mcp.json as the user edited it: a remote one (`url`, http or https)
 * or one that runs here (`command`). Its secrets stay in the keychain, named as before.
 */
export const saveMcpServer = async (name: string, entry: unknown, file = mcpFile()) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry))
        throw new Error('A server is a JSON object: {"url": …} or {"command": …}.');
    const { url, command } = entry as { url?: unknown; command?: unknown };
    if (url === undefined && command === undefined)
        throw new Error('A server has a "url" (remote) or a "command" (runs here).');
    if (url !== undefined && (typeof url !== 'string' || !/^https?:\/\//.test(url)))
        throw new Error('Its "url" starts with https:// (or http://).');
    if (command !== undefined && (typeof command !== 'string' || !command.trim()))
        throw new Error('Its "command" is the program to run, with "args" beside it.');
    const json = await readMcp(file);
    if (!json.mcpServers?.[name]) throw new Error(`There's no MCP server called ${name}.`);
    await writeMcp(file, { ...json, mcpServers: { ...json.mcpServers, [name]: entry } });
};
