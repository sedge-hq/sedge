// What pi says about MCP servers in a chat, read into what the app shows: pi tells a terminal in
// plain text ("MCP servers need attention: …, Run /mcp to fix."). No NSH imports, so the tests can
// run it.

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

/** `pi mcp list`'s report, one block per server. */
export function parseMcpList(text: string): McpServer[] {
    const out: McpServer[] = [];
    for (const line of text.split('\n')) {
        const head =
            /^(\S[^:]*):\s+(connected|failed|disabled|needs sign-in|not connected|[a-z -]+?)(?:,\s+(\d+)\s+tools?)?\s*(?:\(([^)]*)\))?\s*$/.exec(
                line,
            );
        if (head && !line.startsWith(' ')) {
            const [exposure = '', scope = ''] = (head[4] ?? '').split(',').map((s) => s.trim());
            out.push({
                name: head[1]!,
                state:
                    head[2] === 'connected'
                        ? 'connected'
                        : head[2] === 'failed'
                          ? 'failed'
                          : head[2] === 'disabled'
                            ? 'disabled'
                            : head[2] === 'needs sign-in'
                              ? 'sign-in'
                              : 'unknown',
                tools: Number(head[3] ?? 0),
                toolNames: [],
                exposure,
                scope,
                target: '',
                error: null,
            });
            continue;
        }
        const s = out.at(-1);
        const body = line.trim();
        if (!s || !body) continue;
        // How to sign in, for a terminal: the card has Sign in.
        if (body.startsWith('sign in with:')) continue;
        if (body.startsWith('tools:'))
            s.toolNames = body
                .slice(6)
                .split(',')
                .map((t) => t.trim())
                .filter(Boolean);
        else if (!s.target) s.target = body;
        else s.error = s.error ? `${s.error} ${body}` : body;
    }
    return out;
}
