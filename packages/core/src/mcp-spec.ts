/**
 * An MCP server sedge sets up for you (add_mcp_server): what it is, what's wrong with it, and how
 * you read it before you say yes. The daemon writes it (daemon/mcp-config.ts).
 */

export const MCP_NAME = /^[a-z0-9][a-z0-9_-]{0,47}$/i;

/** What an MCP server is: an npm package, a program to start, or an address to reach. */
export interface McpServerSpec {
    /**
     * An npm package that is an MCP server (`@modelcontextprotocol/server-github`): sedge runs it
     * itself, as Bun, so it needs no node or npm.
     */
    readonly package?: string;
    readonly command?: string;
    readonly args?: ReadonlyArray<string>;
    readonly url?: string;
    readonly env?: Readonly<Record<string, string>>;
    readonly headers?: Readonly<Record<string, string>>;
    /**
     * Values the user types when they approve, never seen by the agent: each goes into `env` or a
     * header, after `prefix` (`Bearer `).
     */
    readonly secrets?: ReadonlyArray<{
        readonly in: 'env' | 'header';
        readonly key: string;
        readonly prefix?: string;
        /** What it is, for the user: "Your Linear API key, from linear.app/settings/api". */
        readonly help?: string;
    }>;
}

/** What's wrong with a server's spec, in words; empty when nothing. */
export const mcpProblems = (name: string, spec: McpServerSpec): string[] => {
    const problems: string[] = [];
    if (!MCP_NAME.test(name)) problems.push('A server name is letters, digits, - and _.');
    if ([spec.package, spec.command, spec.url].filter(Boolean).length !== 1)
        problems.push('Give one of: an npm package, a command to start, or a url.');
    if (spec.package && !/^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*(@[\w.^~-]+)?$/i.test(spec.package))
        problems.push(`"${spec.package}" isn't an npm package name.`);
    if (spec.url) {
        try {
            const url = new URL(spec.url);
            if (url.protocol !== 'https:' && url.protocol !== 'http:')
                problems.push('The url is http or https.');
        } catch {
            problems.push(`"${spec.url}" isn't a url.`);
        }
    }
    for (const secret of spec.secrets ?? []) {
        if (secret.in === 'env' && spec.url)
            problems.push(`${secret.key}: a server at a url takes headers, not env.`);
        if (secret.in === 'header' && !spec.url)
            problems.push(`${secret.key}: a program takes env, not headers.`);
        if (!/^[A-Za-z0-9_-]+$/.test(secret.key)) problems.push(`"${secret.key}" can't be a name.`);
    }
    // A value that runs a command is for secrets sedge keeps, not for the agent to write.
    for (const value of [...Object.values(spec.env ?? {}), ...Object.values(spec.headers ?? {})])
        if (value.startsWith('!'))
            problems.push("A value can't run a command; give secrets as `secrets`.");
    return problems;
};

/** A server as the user reads it before saying yes. */
export const describeMcpServer = (name: string, spec: McpServerSpec, file: string) =>
    [
        spec.url
            ? `Connects to ${spec.url}`
            : spec.package
              ? `Runs the npm package ${spec.package}${spec.args?.length ? ` ${spec.args.join(' ')}` : ''} on this computer, with your permissions (sedge fetches it; no node needed).`
              : `Starts \`${[spec.command, ...(spec.args ?? [])].join(' ')}\` on this computer, with your permissions.`,
        ...Object.entries(spec.env ?? {}).map(([k, v]) => `env ${k}=${v}`),
        ...Object.entries(spec.headers ?? {}).map(([k, v]) => `header ${k}: ${v}`),
        ...(spec.secrets ?? []).map(
            (s) =>
                `${s.key}: you type it now${s.help ? ` (${s.help})` : ''}; it goes to the keychain.`,
        ),
        `Written to ${file} as "${name}": sedge, the daemon and pi all use it.`,
    ].join('\n');
