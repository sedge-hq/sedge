/**
 * Markdown, as sedge writes it, in WhatsApp's own marks: `*bold*`, `_italic_`, `~strike~`,
 * `` `code` `` and ``` blocks. Code is left as it is; links keep their address after the words.
 */
export const toWhatsApp = (markdown: string): string =>
    markdown
        .split(/(```[\s\S]*?```|`[^`\n]+`)/g)
        .map((part, i) => (i % 2 === 1 ? part : prose(part)))
        .join('');

const prose = (text: string) =>
    text
        // Headings: a bold line (as Markdown bold, which becomes WhatsApp's below).
        .replace(/^#{1,6}\s+(.+)$/gm, (_, title: string) => `**${title.trim()}**`)
        // Bullets: WhatsApp shows `-` as it is; a dot reads better.
        .replace(/^(\s*)[-*+]\s+/gm, '$1• ')
        // Links: the words, then the address (WhatsApp makes it a link).
        .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, words: string, url: string) =>
            words === url ? url : `${words} (${url})`,
        )
        // Italic before bold, so `**x**` isn't read as two italics.
        .replace(/(^|[^*\w])\*(?!\*)([^*\n]+?)\*(?!\*)/g, '$1_$2_')
        .replace(/\*\*([^*\n]+?)\*\*/g, '*$1*')
        .replace(/__([^_\n]+?)__/g, '*$1*')
        .replace(/~~([^~\n]+?)~~/g, '~$1~');

/** Splits text into messages WhatsApp takes, at paragraph or line breaks where it can. */
export const splitMessage = (text: string, max = 4000): Array<string> => {
    const chunks: Array<string> = [];
    let rest = text;
    while (rest.length > max) {
        const window = rest.slice(0, max);
        const at = Math.max(window.lastIndexOf('\n\n'), window.lastIndexOf('\n'));
        const cut = at > max / 2 ? at : max;
        chunks.push(rest.slice(0, cut).trimEnd());
        rest = rest.slice(cut).trimStart();
    }
    if (rest || chunks.length === 0) chunks.push(rest);
    return chunks;
};

/**
 * Choices as WhatsApp shows them without business buttons: a numbered list, answered by number.
 */
export const withChoices = (
    text: string,
    choices: ReadonlyArray<{ readonly label: string }>,
): string =>
    `${text}\n\n${choices.map((choice, i) => `${i + 1}. ${choice.label}`).join('\n')}\n\n_Reply with a number._`;

/** The choice a reply picks: `2`, `2.`, `#2`; `undefined` for anything else. */
export const pickedNumber = (text: string, count: number): number | undefined => {
    const match = /^\s*#?(\d{1,2})\.?\s*$/.exec(text);
    if (!match) return undefined;
    const n = Number(match[1]);
    return n >= 1 && n <= count ? n - 1 : undefined;
};
