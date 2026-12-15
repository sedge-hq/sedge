// What pi says about MCP servers in a chat, read into what the app shows: pi tells a terminal in
// plain text ("MCP servers need attention: …, Run /mcp to fix."). No NSH imports, so the tests can
// run it.

import { mcpProblems, type McpServerSpec } from '../../../packages/core/src/mcp-spec';

/** Arguments go straight to the process. Keep a quoted path together, including on Windows.
 * No shell, variable expansion or command substitution. */
export function serverArguments(text: string): string[] | undefined {
    const parts: string[] = [];
    let part = '',
        quote = '',
        started = false;
    for (const char of text.trim()) {
        if (!quote && /\s/.test(char)) {
            if (started) parts.push(part);
            part = '';
            started = false;
            continue;
        }
        started = true;
        if (!quote && (char === "'" || char === '"')) quote = char;
        else if (char === quote) quote = '';
        else part += char;
    }
    if (quote) return undefined;
    if (started) parts.push(part);
    return parts;
}

/** Many providers publish the line to paste into a terminal. Recognise the simple
 * launchers but never run one, and leave unsupported launcher arguments for the user. */
export function serverPackage(text: string): McpServerSpec | undefined {
    const parts = serverArguments(text);
    if (!parts?.length) return undefined;
    if (parts[0] === 'npx') {
        parts.shift();
        if (parts.at(0) === '-y' || parts.at(0) === '--yes') parts.shift();
    } else if (parts[0] === 'bunx' || (parts[0] === 'bun' && parts[1] === 'x')) {
        parts.splice(0, parts[0] === 'bun' ? 2 : 1);
        if (parts.at(0) === '--bun') parts.shift();
    }
    const name = parts.shift()?.replace(/^npm:/, '');
    if (!name || ['npx', 'bunx', 'bun', 'node', 'npm', 'pnpm', 'yarn', 'uvx'].includes(name))
        return undefined;
    const spec = { package: name, args: parts };
    return mcpProblems('server', spec).length ? undefined : spec;
}

/** Package servers run from the copy of Bun inside sedge. Show the package and its
 * arguments in the card, keeping the exact launcher in the editable config. */
export function serverSource(target: string): string {
    const launched = /^(?:.*[/\\])?(?:sedge|bun)(?:\.exe)?["']? x --bun (.+)$/i.exec(target);
    return launched?.[1] ?? target;
}

/** A server this chat couldn't connect to, or a mistake in the MCP settings (no `name`). */
export type McpProblem = {
    name: string | null;
    /** `connected` shows for a moment, then the problem goes. */
    state: 'failed' | 'sign-in' | 'connecting' | 'signing-in' | 'connected';
    detail: string;
};

/** Why a server isn't connected, in words. */
export function whyNot(error: string): string {
    if (/ECONNREFUSED|Unable to connect/i.test(error)) return 'Nothing answered at its address.';
    if (/connection closed/i.test(error)) return 'It started and quit straight away.';
    if (/401|unauthori[sz]ed|sign.?in|login/i.test(error)) return 'It needs you to sign in.';
    if (/ENOENT|not found/i.test(error)) return "Its command isn't installed.";
    return error || "It didn't connect.";
}

/** pi's report after a chat starts; null for any other text. */
export function readProblems(text: string): McpProblem[] | null {
    const [first, ...lines] = text.split('\n');
    if (first !== 'MCP servers need attention:') return null;
    return lines
        .filter((line) => line.startsWith('  '))
        .map((line): McpProblem => {
            const server = /^ {2}(.+?): (?:(needs sign-in)|failed: (.*))$/.exec(line);
            if (!server)
                return {
                    name: null,
                    state: 'failed',
                    detail: line.trim().replace(/^config: /, ''),
                };
            return {
                name: server[1]!,
                state: server[2] ? 'sign-in' : 'failed',
                detail: server[3] ?? '',
            };
        });
}

/** What a server that's being connected says next; null for a message about something else. */
export function readAnswer(name: string, text: string, error: boolean): Partial<McpProblem> | null {
    if (text.startsWith(`Sign in to MCP server "${name}" in your browser:`)) return {};
    const done = /^(?:Reconnected|Signed in) to MCP server "(.+)" \((.*)\)\.$/.exec(text);
    if (done?.[1] === name)
        return done[2]!.startsWith('needs sign-in')
            ? { state: 'sign-in', detail: '' }
            : { state: 'connected', detail: done[2]!.replace(/^connected · /, '') };
    if (text === 'Sign-in cancelled.') return { state: 'sign-in', detail: '' };
    return error ? { state: 'failed', detail: text } : null;
}

/** One line for all of them. */
export function problemsTitle(list: McpProblem[]): string {
    const servers = list.filter((p) => p.name !== null);
    if (servers.length === 0) return 'A mistake in your MCP settings';
    const n = `${servers.length} MCP server${servers.length === 1 ? '' : 's'}`;
    if (servers.every((p) => p.state === 'sign-in' || p.state === 'signing-in'))
        return `${n} need${servers.length === 1 ? 's' : ''} you to sign in`;
    return `${n} didn't connect`;
}

/** What a problem's line says after the server's name. */
export function problemWords(p: McpProblem): string {
    if (p.state === 'connecting') return 'Connecting…';
    if (p.state === 'signing-in') return 'Finish signing in, in your browser.';
    if (p.state === 'connected') return `Connected${p.detail ? `, ${p.detail}` : ''}`;
    if (p.state === 'sign-in') return 'It needs you to sign in.';
    return p.name === null ? p.detail : whyNot(p.detail);
}

export type McpServer = {
    name: string;
    /** `sign-in`: it's there, and needs you to sign in (Sign in on its card). */
    state: 'connected' | 'failed' | 'disabled' | 'sign-in' | 'unknown';
    tools: number;
    toolNames: string[];
    exposure: string;
    scope: string;
    target: string;
    error: string | null;
};

export function serverStatus(server: McpServer) {
    switch (server.state) {
        case 'connected':
            return `Connected, ${server.tools} tool${server.tools === 1 ? '' : 's'}`;
        case 'disabled':
            return 'Turned off';
        case 'sign-in':
            return 'Needs you to sign in';
        default:
            return server.error ? `Not connected. ${whyNot(server.error)}` : 'Not connected';
    }
}

/** Pi exits with 1 for a single unavailable server. Keep the report, including
 * the healthy servers and the ones whose Sign in or Remove button is needed. */
export function parseMcpList(text: string): { servers: McpServer[]; errors: string[] } {
    const bad = new Error('Couldn’t read the server list. Try checking again.');
    let report;
    try {
        report = JSON.parse(text);
    } catch {
        throw bad;
    }
    if (!Array.isArray(report?.servers) || !Array.isArray(report.errors)) throw bad;
    const servers: McpServer[] = [];
    for (const item of report.servers) {
        if (
            typeof item?.name !== 'string' ||
            typeof item.transport !== 'string' ||
            !Array.isArray(item.tools) ||
            !item.tools.every((t: unknown) => typeof t === 'string') ||
            (item.scope !== 'global' && item.scope !== 'project')
        )
            throw bad;
        const state =
            item.state === 'needs-auth'
                ? 'sign-in'
                : item.state === 'connected' || item.state === 'disabled' || item.state === 'failed'
                  ? item.state
                  : 'unknown';
        servers.push({
            name: item.name,
            state,
            tools: item.tools.length,
            toolNames: item.tools.map((tool: string) =>
                item.toolExposure?.[tool] ? `${tool} [${item.toolExposure[tool]}]` : tool,
            ),
            scope: item.scope,
            exposure: item.exposure ?? '',
            target: item.transport,
            error: typeof item.error === 'string' ? item.error : null,
        });
    }
    return { servers, errors: report.errors.map(String) };
}
