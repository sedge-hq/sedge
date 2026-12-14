import { plainMarkdown } from './extensions';

/** Keep the attribution pi supplied. A project can have different versions and
 * commands from a user installation, even when their names are identical. */
type Origin = {
    scope?: string;
    source?: string;
    path?: string;
    origin?: string;
};
type Command = {
    name: string;
    description?: string;
    source: string;
    sourceInfo?: Origin;
};
export type ExtensionTool = {
    name: string;
    source: string;
    active: boolean;
    description?: string;
};

export function registeredTools(
    tools: readonly { name: string; sourceInfo: Origin; description?: string }[],
    active: readonly string[],
): ExtensionTool[] {
    const enabled = new Set(active);
    return tools.flatMap(({ name, sourceInfo: info, description }) => {
        if (info?.scope !== 'user' || !info.source) return [];
        const source = info.origin === 'package' ? info.source : info.path;
        const note = packageLine(description ?? '');
        return source
            ? [{ name, source, active: enabled.has(name), ...(note ? { description: note } : {}) }]
            : [];
    });
}

export function readExtensionTools(status?: string): ExtensionTool[] {
    try {
        const value: unknown = JSON.parse(status ?? '[]');
        return Array.isArray(value)
            ? value.filter(
                  (x) =>
                      x &&
                      typeof x.name === 'string' &&
                      typeof x.source === 'string' &&
                      typeof x.active === 'boolean' &&
                      (x.description === undefined || typeof x.description === 'string'),
              )
            : [];
    } catch {
        return [];
    }
}

export function commandsForExtension<T extends Command>(commands: readonly T[], source: string) {
    return commands.filter((c) => {
        const info = c.sourceInfo;
        return (
            c.source === 'extension' &&
            info?.scope === 'user' &&
            (info.origin === 'package' ? info.source : info.path) === source &&
            /^[a-z0-9][a-z0-9_:-]*$/i.test(c.name)
        );
    });
}

function forPlatform(plain: string, platform?: string) {
    if (!platform) return true;
    const match = /^(macos|windows|linux)(?:\/(macos|windows|linux))?:/i.exec(plain);
    return !match || match.slice(1).some((os) => os?.toLowerCase() === platform);
}

const section = /^#{1,5}\s+(.+)$/;
const heading = (text: string) => text.replace(/^[^a-z0-9]+|^\d+[.)]\s*/gi, '').trim();
const setupHeading =
    /^(?:quick\s*start|getting started|set[\s-]*up|onboarding|first steps|usage|configuration|how to use|installation (?:and|&) setup)\b/i;
const install = /^(?:installation\b|install\b.*(?:package|extension|pi|npm)|install$)/i;
const setupCommand =
    /^\/([a-z0-9][a-z0-9_:-]*)\s+(setup|onboard|login|signin|connect|configure|config|status|authorize|doctor|check|help|auth|init)(?:\s*#.*)?$/i;

/** Don't copy local paths, shell snippets, addresses or credential-like values
 * into a guide request. No values are read from settings or the environment. */
export function packageLine(value: string) {
    const line = plainMarkdown(value.slice(0, 1600))
        .replace(/[*\x60]/g, '')
        .trim();
    if (
        !line ||
        /(?:^|[\s"'(])(?:[.]{1,2}[\\/]|\\\\|~[\\/])|(?:^|\s)(?:[A-Z][A-Z0-9_]*_)?(?:API[_-]?KEY|TOKEN|PASSWORD|SECRET|SESSION_ID)\b\s*[:=]|\b(?:localhost|127\.0\.0\.1):\d+|(?:https?|file|ssh|git|data|[a-z]-extension):|(?:^|[\s"'(])(?:[a-z]:[\\/]|~?\/[\w.-]+\/)|\S+@\S+\.\S+|(?:key|token|password|secret|authorization)\s*[:=]|Bearer\s|(?:^|\s)[A-Za-z_][A-Za-z0-9_]*=|\b[a-zA-Z0-9_+/=-]{32,}\b|(?:sk-|ghp_|github_pat_|xoxb-)\w+/i.test(
            line,
        )
    )
        return '';
    if (
        /^(?:[$>]|(?:sedge\s+)?pi install\b|(?:npm|npx|pnpm|bun|yarn|pip|sudo|curl|wget|git|export)\s|\||<)/i.test(
            line,
        )
    )
        return '';
    return line.slice(0, 360);
}

function relevantNotes(lines: string[], platform?: string) {
    const result = new Set<string>();
    let fence = false;
    let sectionTitle = '';
    for (const raw of lines) {
        const line = raw.trim();
        if (/^(?:\x60{3,}|~{3,})/.test(line)) {
            fence = !fence;
            continue;
        }
        if (fence || !line) continue;
        const h = section.exec(line)?.[1];
        if (h) {
            sectionTitle = heading(h);
            continue;
        }
        if (
            !setupHeading.test(sectionTitle) &&
            !/(?:setup|zero[ -]config|works out of the box|configur|require|prerequisite|quick\s*start|first steps|connect|onboard|initiali[sz]|sign[ -]?in|authenti|authoriz|permission|setting|companion|activation|usage|how to use|enable|account|api[ -]?key|log[ -]?in)/i.test(
                sectionTitle + ' ' + line,
            )
        )
            continue;
        if (
            /(?:contributing|development|changelog|security policy|release notes)/i.test(
                sectionTitle,
            )
        )
            continue;
        const source = line.replace(/^[-*+]\s+/, '');
        // Long paragraphs often end with a link or a config path. Keep a
        // self-contained first sentence when the rest can't be shared.
        const plain = packageLine(source) || packageLine(source.split(/[.!?]\s+/)[0] ?? '');
        if (
            !plain ||
            plain.length < 12 ||
            plain.startsWith('/') ||
            /^(?:try prompts|then try|see also|other agents)\b/i.test(plain)
        )
            continue;
        if (!forPlatform(plain, platform)) continue;
        result.add(plain);
        if (result.size >= 16) break;
    }
    return [...result];
}

/** The local excerpt is displayed as text. Only the separately filtered
 * notes can be shared on request. Code blocks may contain credentials. */
export function extensionGuide(markdown: string, platform?: string) {
    const lines = markdown
        .slice(0, 100_000)
        .replace(/<!--[\s\S]*?-->/g, '')
        .split(/\r?\n/);
    const notes = relevantNotes(lines, platform);
    const start = lines.findIndex((line) => {
        const title = section.exec(line.trim())?.[1];
        return title && setupHeading.test(heading(title));
    });
    const text: string[] = [];
    const commands = new Set<string>();
    if (start < 0) return { text: notes.slice(0, 5).join('\n'), commands: [] as string[], notes };
    const level = lines[start]!.trim().indexOf(' ');
    let skip = 0;
    let fence = '';
    let code = false;
    for (const raw of lines.slice(start + 1)) {
        if (text.join('\n').length >= 1800) break;
        const line = raw.trim();
        const marker = /^(\x60{3,}|~{3,})\s*(\S*)/.exec(line);
        if (marker) {
            if (!fence) {
                fence = marker[1]!;
                code =
                    !!marker[2] &&
                    !/^(?:text|plain|plaintext|console|shell|sh|bash)$/i.test(marker[2]);
            } else if (line.startsWith(fence)) {
                fence = '';
                code = false;
            }
            continue;
        }
        if (!line || code) continue;
        const title = fence ? undefined : section.exec(line)?.[1];
        if (title) {
            const depth = line.indexOf(' ');
            if (depth <= level) break;
            if (skip && depth <= skip) skip = 0;
            if (install.test(heading(title))) skip = depth;
            if (!skip) text.push(heading(plainMarkdown(title)));
            continue;
        }
        if (skip) continue;
        const cmd = setupCommand.exec(
            line.replaceAll('\x60', '').replace(/^(?:[-*+]\s+|\d+[.)]\s+)/, ''),
        );
        if (cmd) {
            const name = '/' + cmd[1] + ' ' + cmd[2];
            commands.add(name);
            text.push(name);
            continue;
        }
        if (
            fence ||
            /^(?:\$\s*|(?:sedge\s+)?pi install\b|(?:npm|npx|pnpm|bun|yarn|pip|sudo|curl|wget|git)\s|\||\/|<)/i.test(
                line,
            )
        )
            continue;
        const plain = plainMarkdown(line.replace(/^(?:>|\s*[-*+])\s+/, ''))
            .replace(/[*\x60]/g, '')
            .trim();
        if (
            !plain ||
            /^in (pi|your terminal):$/i.test(plain) ||
            /(?:pi install|(?:api[\s_-]?key|token|password|secret)\s*[:=]|https?:\/\/\S+)/i.test(
                plain,
            )
        )
            continue;
        if (!forPlatform(plain, platform)) continue;
        // A common quick start is a numbered list with an inline example.
        // Read only a complete, argument-free setup action. Don't interpret
        // command fragments, or a value interpolated after a login command.
        for (const match of line.matchAll(
            /(?:^|\b(?:type|run|use|enter)\s+|^[-*+]\s+|^\d+[.)]\s+)\x60(\/[^\x60]+)\x60(?=$|[.,!]|\s+[a-z])/gi,
        )) {
            const inline = setupCommand.exec(match[1]!);
            if (inline) commands.add('/' + inline[1] + ' ' + inline[2]);
        }
        text.push(plain.slice(0, 500));
    }
    return { text: text.join('\n'), commands: [...commands], notes };
}

/** The runner accepts a registered name or a single known setup verb. */
export function isSetupCommand(command: string) {
    return (
        /^\/[a-z0-9][a-z0-9_:-]*$/i.test(command) ||
        (setupCommand.test(command) && /^\/[\w:-]+ [a-z]+$/i.test(command))
    );
}

/** Only offer a draft for a slash command that this package actually registered.
 * The user can edit or discard it. Setup never runs a command from a readme. */
export function setupDrafts(
    commands: readonly Command[],
    guide: ReturnType<typeof extensionGuide>,
) {
    const roots = new Set(commands.map((c) => '/' + c.name));
    const steps = guide.commands.filter(
        (cmd) => roots.has(cmd.split(' ')[0]!) && setupCommand.test(cmd),
    );
    const others = commands.flatMap((c) => {
        const root = '/' + c.name;
        // Require a complete subcommand. A required argument, switch, shell
        // expression or positional value must never be silently dropped.
        const matches: string[] = [];
        for (const m of (c.description ?? '').matchAll(
            /(?:^|[\s,\x60(])(\/[\w:-]+ [\w-]+)(?: +\[[^\]\r\n]*\])?(?=[ \t]*(?:$|[–—,.:\x60)]|-\s|\/))/gm,
        )) {
            const hint = m[1]!;
            if (hint.startsWith(root + ' ') && setupCommand.test(hint)) matches.push(hint);
        }
        return matches.length ? matches : [root];
    });
    return [...new Set([...steps, ...others])];
}
