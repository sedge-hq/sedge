import { cells, type ManualPage } from '@sedge-hq/core/manual';

/*
 * `man sedge`: sedge(1), written from the docs the binary carries, so it says what this version
 * does. The commands and the configuration come whole from docs/commands.md and
 * docs/configuration.md; the rest of the manual is a `sedge manual` away.
 */

/** Text for roff: backslashes escaped, and Markdown's emphasis, code and links as fonts. */
const inline = (markdown: string) => {
    const codes: Array<string> = [];
    const text = markdown
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/`([^`]+)`/g, (_, code: string) => {
            codes.push(code);
            return `\uE000${codes.length - 1}\uE000`;
        })
        .replace(/\\/g, '\\e')
        .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label: string, url: string) =>
            /^https?:/.test(url) && !label.includes(url) ? `${label} (${url})` : label,
        )
        .replace(/\*\*([^*]+)\*\*/g, '\\fB$1\\fR')
        .replace(/(^|[\s(])\*([^*\s][^*]*)\*/g, '$1\\fI$2\\fR')
        .replace(/\uE000(\d+)\uE000/g, (_, i: string) => {
            const code = codes[Number(i)]!.replace(/\\/g, '\\e').replace(/-/g, '\\-');
            return `\\fB${code}\\fR`;
        });
    return text;
};

/** Typography roff spells itself; whatever else is past ASCII becomes a \\[uXXXX] escape. */
const SPELLED: Record<string, string> = {
    '…': '...',
    '‘': "'",
    '’': "'",
    '“': '"',
    '”': '"',
    '—': '\\(em',
    '–': '\\(en',
    '›': '>',
    '→': '\\(->',
    '°': '\\(de',
    '×': '\\(mu',
    '·': '\\(md',
};

const ascii = (text: string) =>
    text.replace(
        /\P{ASCII}/gu,
        (char) =>
            SPELLED[char] ??
            `\\[u${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]`,
    );

/** A line of text roff won't read as a request. */
const safe = (line: string) => ascii(/^[.']/.test(line) ? `\\&${line}` : line);

/** A Markdown body as roff, its headings as subsections. */
export const toRoff = (markdown: string) => {
    const out: Array<string> = [];
    const lines = markdown.split('\n');
    let paragraph: Array<string> = [];
    const flush = () => {
        if (paragraph.length > 0) out.push('.PP', ...paragraph.map((l) => safe(inline(l))));
        paragraph = [];
    };
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        const trimmed = line.trim();
        if (/^(```|~~~)/.test(trimmed)) {
            flush();
            const code: Array<string> = [];
            for (i++; i < lines.length && !/^(```|~~~)/.test(lines[i]!.trim()); i++) {
                code.push(safe(lines[i]!.replace(/\\/g, '\\e')));
            }
            out.push('.PP', '.RS 4', '.nf', ...code, '.fi', '.RE');
            continue;
        }
        const heading = /^#{1,6}\s+(.+?)\s*#*$/.exec(line);
        if (heading) {
            flush();
            out.push(`.SS ${ascii(inline(heading[1]!))}`);
            continue;
        }
        if (trimmed.startsWith('|') && lines[i + 1]?.includes('---')) {
            flush();
            const header = cells(line);
            for (i += 2; i < lines.length && lines[i]!.trim().startsWith('|'); i++) {
                const row = cells(lines[i]!);
                const rest = row
                    .slice(1)
                    .map((cell, c) => (c === 0 || !cell ? cell : `${header[c + 1]}: ${cell}.`))
                    .filter(Boolean)
                    .join(' ');
                out.push('.TP', safe(inline(row[0] ?? '')), ...(rest ? [safe(inline(rest))] : []));
            }
            i--;
            continue;
        }
        const item = /^(?:[-*]|\d+\.)\s+(.*)$/.exec(line);
        if (item) {
            flush();
            const text = [item[1]!];
            while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1]!))
                text.push(lines[++i]!.trim());
            out.push('.IP \\(bu 2', ...text.map((l) => safe(inline(l))));
            continue;
        }
        if (!trimmed || trimmed.startsWith('<') || trimmed.startsWith('![')) {
            flush();
            continue;
        }
        paragraph.push(trimmed.replace(/^>\s?/, ''));
    }
    flush();
    return out.join('\n');
};

const bodyOf = (pages: ReadonlyArray<ManualPage>, slug: string) => {
    const page = pages.find((p) => p.slug === slug);
    if (!page) throw new Error(`The docs have no ${slug}.md`);
    return page.text.replace(/^---\n[\s\S]*?\n---\n/, '').trim();
};

/** A page's `## ` sections by heading, and what comes before the first. */
const sections = (body: string) => {
    const out: Array<{ heading: string; body: string }> = [];
    let current = { heading: '', body: '' };
    let fence = false;
    for (const line of body.split('\n')) {
        if (/^\s*(```|~~~)/.test(line)) fence = !fence;
        const heading = fence ? null : /^##\s+(.+)$/.exec(line);
        if (heading) {
            out.push(current);
            current = { heading: heading[1]!.trim(), body: '' };
        } else current.body += `${line}\n`;
    }
    out.push(current);
    return out;
};

/** sedge(1), in roff. */
export const manPage = (pages: ReadonlyArray<ManualPage>, version: string) => {
    const intro = sections(bodyOf(pages, 'index'))[0]!.body;
    const commands = bodyOf(pages, 'commands');
    const configuration = sections(bodyOf(pages, 'configuration'));
    const section = (heading: string) =>
        configuration.find((s) => s.heading.toLowerCase() === heading)?.body ?? '';
    const rest = configuration
        .filter((s) => !['files', 'environment variables'].includes(s.heading.toLowerCase()))
        .map((s) => (s.heading ? `## ${s.heading}\n${s.body}` : s.body))
        .join('\n');
    const page = [
        `.TH SEDGE 1 "" "sedge ${version.replace(/-/g, '\\-')}" "User Commands"`,
        '.SH NAME',
        'sedge \\- an always\\-on, event\\-driven agent that lives on your machine',
        '.SH SYNOPSIS',
        '.B sedge',
        '[\\fIoptions\\fR] [\\fImessage\\fR]',
        '.br',
        '.B sedge',
        '\\fIcommand\\fR [\\fIargs\\fR]',
        '.SH DESCRIPTION',
        toRoff(intro),
        '.PP',
        'This page covers the commands and the configuration. The whole manual is built into sedge:',
        '\\fBsedge manual\\fR \\fIwords\\fR searches it, \\fBsedge manual\\fR lists its parts, and',
        "the agents look things up in it with their \\fBmanual\\fR tool. It's also online at",
        'https://github.com/sedge\\-hq/sedge/tree/main/docs.',
        '.SH COMMANDS',
        toRoff(commands),
        '.SH CONFIGURATION',
        toRoff(rest),
        '.SH ENVIRONMENT',
        toRoff(section('environment variables')),
        '.SH FILES',
        toRoff(section('files')),
        '.SH SEE ALSO',
        '\\fBsedge manual\\fR, \\fBsedge doctor\\fR, \\fBsedge \\-\\-help\\fR; https://sedge.sh',
    ].join('\n');
    // A heading starts its paragraph already.
    return `${page.replace(/^(\.S[HS] .*)\n\.PP$/gm, '$1')}\n`;
};
