// Markdown as one line of plain text, for previews (Overview's Latest, Activity's rows, chat
// titles, notifications), and long paths shortened in the middle. No NSH imports, so the tests
// can run it.

/** `markdown` without its markup, on one line: what a one-line preview shows. */
export function plainLine(markdown: string): string {
    return markdown
        .replace(/```[\s\S]*?```/g, ' ')
        .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/`([^`]*)`/g, '$1')
        .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, '$1$2')
        .replace(/(^|[\s(])[*_]([^*_\s][^*_]*)[*_](?=[\s).,;:!?]|$)/g, '$1$2')
        .replace(/^\s{0,3}(#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, '')
        .replace(/^\s*\|?(\s*:?-{3,}:?\s*\|)+\s*$/gm, '')
        .replace(/\s*\|\s*/g, ' · ')
        .replace(/\s+/g, ' ')
        .replace(/^ · | · $/g, '')
        .trim();
}

/** `text` at most `max` characters, the middle left out: "~/.sedge/…/workspace". */
export function middle(text: string, max: number): string {
    if (text.length <= max) return text;
    const keep = max - 1;
    const head = Math.ceil(keep / 2);
    return `${text.slice(0, head)}…${text.slice(text.length - (keep - head))}`;
}

/** Why a command failed, from what it printed: its last line, with the error before it, if any. */
export function whyFailed(output: string): string {
    const lines = output
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
    const last = lines.pop() ?? '';
    // `error: …`, or the system's own: `EACCES: …`.
    const cause = lines
        .find((line) => /^(error:|E[A-Z]{3,}:)/.test(line))
        ?.replace(/^error:\s*/, '');
    return cause ? `${last.replace(/[.:]$/, '')}: ${cause}` : last;
}
