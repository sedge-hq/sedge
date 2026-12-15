import { defineExtension, defineTool, type ToolRegistration } from '@earendil-works/pi-durable';
import {
    type CallToolResult,
    createMcpToolName,
    limitMcpContent,
    McpClient,
    normalizeMcpInputSchema,
    StdioTransport,
    StreamableHttpTransport,
    toLlmContent,
    validateMcpServerConfig,
} from '@earendil-works/pi-mcp';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { McpOAuthSettings } from '@earendil-works/pi-mcp/oauth';
import { daemonAuthProvider, hasSignedIn } from './mcp-auth';

/**
 * The MCP servers in your `mcp.json` (pi's, in its agent directory), for the daemon's runs. Every
 * tool is deferred: the agent finds one with `tool_search` when it needs it, so a large set costs
 * nothing until then. Only the global file is read: a repository can't add servers to runs
 * nobody watches. Servers that sign in with OAuth use the TUI's sign-in (see mcp-auth.ts).
 */

type Exposure = 'codemode' | 'deferred' | 'direct' | 'hidden';
interface ServerConfig {
    readonly enabled?: boolean;
    readonly timeout?: number;
    readonly exposure?: Exposure;
    readonly toolExposure?: Record<string, Exposure>;
    // stdio
    readonly command?: string;
    readonly args?: Array<string>;
    readonly env?: Record<string, string>;
    readonly cwd?: string;
    // http
    readonly url?: string;
    readonly headers?: Record<string, string>;
    readonly oauth?: unknown;
    readonly auth?: unknown;
}

/** A packaged server can be downloading on first launch. Only opening the connection
 * gets more time. A configured timeout, and the time limit on every tool call, still apply. */
export const mcpTimeouts = (config: ServerConfig) => {
    const requestTimeoutMs = (config.timeout ?? 60) * 1000;
    const installing = !config.url && config.env?.BUN_BE_BUN === '1' && config.args?.[0] === 'x';
    return {
        requestTimeoutMs,
        connectTimeoutMs: installing && config.timeout === undefined ? 240_000 : requestTimeoutMs,
    };
};

export interface McpServerState {
    readonly name: string;
    /** `ready (n tools)`, why it isn't, or `off`. */
    readonly status: string;
}

/** What a tool of an MCP server answered, as text: for signals and kinds, not for a model. */
export interface McpAnswer {
    readonly text: string;
    readonly isError: boolean;
    /** The tool's structured answer, when it gave one. */
    readonly structured?: unknown;
}

/** A tool's answer as text: its text parts, and a note for anything else. */
export const answerText = (result: CallToolResult): McpAnswer => {
    const text = result.content
        .map((part) => {
            if (part.type === 'text') return part.text;
            if (part.type === 'resource')
                return 'text' in part.resource ? part.resource.text : `[${part.resource.uri}]`;
            if (part.type === 'resource_link') return `[${part.name}: ${part.uri}]`;
            return `[${part.type}]`;
        })
        .join('\n')
        .trim();
    return {
        text:
            text ||
            (result.structuredContent === undefined
                ? ''
                : JSON.stringify(result.structuredContent, null, 2)),
        isError: result.isError === true,
        ...(result.structuredContent === undefined ? {} : { structured: result.structuredContent }),
    };
};

const expandHome = (value: string) =>
    value === '~' ? homedir() : value.startsWith('~/') ? join(homedir(), value.slice(2)) : value;

/**
 * pi's config values: `$NAME` and `${NAME}` read the environment (`$$` is a dollar sign), and a
 * value starting with `!` is a shell command whose output is the value (`!op read …`).
 */
export const resolveValue = async (value: string): Promise<string> => {
    if (value.startsWith('!')) {
        const proc = Bun.spawn(['sh', '-c', value.slice(1)], { stdout: 'pipe', stderr: 'pipe' });
        const [code, out] = await Promise.all([proc.exited, new Response(proc.stdout).text()]);
        if (code !== 0) throw new Error(`the command for a value failed: ${value.slice(1)}`);
        return out.trim();
    }
    return value.replace(/\$(\$|!|\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g, (_, all, braced, bare) => {
        if (all === '$' || all === '!') return all;
        const name = braced ?? bare;
        const found = process.env[name];
        if (found === undefined) throw new Error(`the environment variable ${name} is not set`);
        return found;
    });
};

const resolveAll = async (values: Record<string, string> | undefined) =>
    Object.fromEntries(
        await Promise.all(
            Object.entries(values ?? {}).map(async ([key, value]) => [
                key,
                await resolveValue(value),
            ]),
        ),
    ) as Record<string, string>;

const exposureOf = (config: ServerConfig, tool: string): Exposure => {
    const overrides = config.toolExposure ?? {};
    if (overrides[tool]) return overrides[tool];
    for (const [pattern, exposure] of Object.entries(overrides)) {
        if (!pattern.includes('*')) continue;
        const regex = new RegExp(
            `^${pattern
                .split('*')
                .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
                .join('.*')}$`,
        );
        if (regex.test(tool)) return exposure;
    }
    return config.exposure ?? 'codemode';
};

export const openMcp = async (options: {
    /** The mcp.json to read. */
    readonly file: string;
    /** Where stdio servers start, unless their config says. */
    readonly cwd: string;
    readonly version: string;
}) => {
    const agentDir = dirname(options.file);
    const raw: { mcpServers?: Record<string, unknown> } = await readFile(options.file, 'utf8').then(
        (text) => JSON.parse(text) as { mcpServers?: Record<string, unknown> },
        (error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') return {};
            throw error;
        },
    );
    const states: Array<McpServerState> = [];
    const tools: Array<ToolRegistration> = [];
    const clients: Array<McpClient> = [];
    /** The connected servers' clients, by name: for signals and kinds that call a server. */
    const byName = new Map<string, McpClient>();
    const taken = new Set<string>();

    const connect = async (name: string, value: unknown) => {
        const checked = validateMcpServerConfig(name, value);
        if (checked.kind === 'invalid') return states.push({ name, status: checked.error });
        const config = checked.config as ServerConfig;
        if (config.enabled === false) return states.push({ name, status: 'off' });
        if (config.url && config.auth) {
            return states.push({
                name,
                status: 'uses a /login provider’s token: only in the TUI for now',
            });
        }
        // An HTTP server without an Authorization header signs in with OAuth: the daemon uses the
        // TUI's sign-in, and can't start one itself (that needs a browser).
        const oauth =
            config.url !== undefined &&
            !Object.keys(config.headers ?? {}).some((h) => h.toLowerCase() === 'authorization');
        if (oauth && !hasSignedIn(agentDir, name, config.url!)) {
            return states.push({
                name,
                status: 'not signed in: sign in from Connectors › MCP in the desktop app, or with /mcp login in a chat; sedge picks it up',
            });
        }
        let signInNeeded = false;
        try {
            const transport = config.url
                ? new StreamableHttpTransport({
                      url: config.url,
                      headers: await resolveAll(config.headers),
                      ...(oauth
                          ? {
                                authProvider: daemonAuthProvider({
                                    agentDir,
                                    name,
                                    serverUrl: config.url,
                                    settings: (config.oauth ?? {}) as McpOAuthSettings,
                                    onSignInNeeded: () => {
                                        signInNeeded = true;
                                    },
                                }),
                            }
                          : {}),
                  })
                : new StdioTransport({
                      command: expandHome(config.command!),
                      args: config.args?.map(expandHome),
                      cwd: resolve(options.cwd, expandHome(config.cwd ?? '.')),
                      env: await resolveAll(config.env),
                      stderr: 'pipe',
                  });
            const client = new McpClient({
                name: 'sedge',
                version: options.version,
                ...mcpTimeouts(config),
            });
            await client.connect(transport);
            clients.push(client);
            byName.set(name, client);
            let count = 0;
            for (const tool of await client.listTools()) {
                const exposure = exposureOf(config, tool.name);
                if (exposure === 'hidden') continue;
                const toolName = createMcpToolName(name, tool.name, (n) => taken.has(n));
                taken.add(toolName);
                count++;
                tools.push(
                    defineTool({
                        name: toolName,
                        description: `${tool.description ?? tool.name} (MCP server "${name}")`,
                        parameters: normalizeMcpInputSchema(
                            (tool.inputSchema ?? { type: 'object' }) as Record<string, unknown>,
                        ),
                        ...(exposure === 'direct' ? {} : { deferred: true as const }),
                        execute: async (args) => {
                            const result = await client.callTool(
                                tool.name,
                                args as Record<string, unknown>,
                            );
                            const { content } = await limitMcpContent(toLlmContent(result));
                            return {
                                output: content,
                                ...(result.isError ? { isError: true } : {}),
                            };
                        },
                    }),
                );
            }
            states.push({ name, status: `ready (${count} tools)` });
        } catch (error) {
            if (signInNeeded) {
                return states.push({
                    name,
                    status: 'sign-in expired: run /mcp in sedge to sign in again',
                });
            }
            states.push({
                name,
                status: `failed: ${error instanceof Error ? error.message : String(error)}`,
            });
        }
        return undefined;
    };

    // One at a time: tool names must come out the same on every start.
    for (const [name, value] of Object.entries(raw.mcpServers ?? {})) await connect(name, value);

    /** A connected server's client, or why there is none. */
    const clientOf = (server: string) => {
        const client = byName.get(server);
        if (client) return client;
        const state = states.find((s) => s.name === server);
        throw new Error(
            state
                ? `The MCP server "${server}" isn't connected: ${state.status}.`
                : `There's no MCP server called "${server}" in ${options.file}${states.length ? ` (there are: ${states.map((s) => s.name).join(', ')})` : ''}.`,
        );
    };

    return {
        extension: defineExtension({ name: 'mcp', tools }),
        states,
        /** Calls a tool of a server, by the server's name in mcp.json. */
        call: async (
            server: string,
            tool: string,
            args?: Record<string, unknown>,
            signal?: AbortSignal,
        ): Promise<McpAnswer> =>
            answerText(await clientOf(server).callTool(tool, args ?? {}, signal ? { signal } : {})),
        /** Reads a resource of a server, as text. */
        read: async (server: string, uri: string, signal?: AbortSignal): Promise<string> => {
            const { contents } = await clientOf(server).readResource(uri, signal ? { signal } : {});
            return contents
                .map((part) =>
                    'text' in part ? part.text : `[${part.mimeType ?? 'binary'}: ${part.uri}]`,
                )
                .join('\n')
                .trim();
        },
        /** The tools a server offers, by name, with what each says it does. */
        tools: async (server: string) =>
            (await clientOf(server).listTools()).map((tool) => ({
                name: tool.name,
                description: tool.description ?? '',
            })),
        close: async () => {
            await Promise.all(clients.map((client) => client.close().catch(() => undefined)));
        },
    };
};
