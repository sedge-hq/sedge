/**
 * Markdown, as sedge writes it, as plain text: iMessage sent from a script has no bold or italic,
 * so the marks go and the words stay. Code keeps its text without the backticks; links keep their
 * address after the words; list items get a dot.
 */
export const toPlain = (markdown: string): string =>
    markdown
        .split(/(```[^\n]*\n[\s\S]*?```|`[^`\n]+`)/g)
        .map((part, i) => (i % 2 === 1 ? code(part) : prose(part)))
        .join('')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

const code = (part: string) =>
    part.startsWith('```')
        ? part.replace(/^```[^\n]*\n/, '').replace(/\n?```$/, '')
        : part.slice(1, -1);

const prose = (text: string) =>
    text
        // Headings: the title alone on its line.
        .replace(/^#{1,6}\s+(.+?)\s*#*$/gm, '$1')
        // Bullets: a dot reads better than `-`.
        .replace(/^(\s*)[-*+]\s+/gm, '$1• ')
        // Rules between sections.
        .replace(/^\s*([-*_])(\s*\1){2,}\s*$/gm, '')
        // Images and links: the words, then the address.
        .replace(/!?\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, words: string, url: string) =>
            !words || words === url ? url : `${words} (${url})`,
        )
        // Bold, then italic and strike, only where they wrap words (not snake_case or 2 * 3).
        .replace(/\*\*([^*\n]+?)\*\*/g, '$1')
        .replace(/(^|[^\w])__([^_\n]+?)__(?![\w])/g, '$1$2')
        .replace(/(^|[^*\w])\*(?![\s*])([^*\n]*?[^\s*])\*(?![*\w])/g, '$1$2')
        .replace(/(^|[^\w])_(?![\s_])([^_\n]*?[^\s_])_(?![\w])/g, '$1$2')
        .replace(/~~([^~\n]+?)~~/g, '$1');

/** Splits text into messages of a readable size, at paragraph or line breaks where it can. */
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

/** Choices as iMessage can show them: a numbered list, answered by number. */
export const withChoices = (
    text: string,
    choices: ReadonlyArray<{ readonly label: string }>,
): string =>
    `${text}\n\n${choices.map((choice, i) => `${i + 1}. ${choice.label}`).join('\n')}\n\nReply with a number.`;

/** The choice a reply picks: `2`, `2.`, `#2`; `undefined` for anything else. */
export const pickedNumber = (text: string, count: number): number | undefined => {
    const match = /^\s*#?(\d{1,2})\.?\s*$/.exec(text);
    if (!match) return undefined;
    const n = Number(match[1]);
    return n >= 1 && n <= count ? n - 1 : undefined;
};
