// Fuzzy matching for the lists you type into: commands, models and their arguments. Every word of
// the query has to match, in any order, so "opus 5" and "op55" both find Claude Opus 5.5. No NSH
// imports, so the tests can run it.

/** How well one word matches one text: lower is better, null is no match. */
function wordRank(word: string, text: string): number | null {
    if (text === word) return 0;
    if (text.startsWith(word)) return 1;
    let inside = false;
    for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
        if (startsWord(text, at)) return 2;
        inside = true;
    }
    if (inside) return 3;
    if (inPieces(word, text)) return 4;
    let at = -1;
    for (const ch of word) if ((at = text.indexOf(ch, at + 1)) < 0) return null;
    return SCATTERED;
}

/** The letters are all there in order, with gaps anywhere ("snnet"): only when nothing fits better. */
const SCATTERED = 5;

/** Whether a word starts at `at`: after punctuation or a space, or where letters meet digits. */
function startsWord(text: string, at: number): boolean {
    if (at === 0) return true;
    const kind = (c: string) => (/\d/.test(c) ? 'digit' : /\p{L}/u.test(c) ? 'letter' : 'other');
    const before = kind(text[at - 1]!);
    return before === 'other' || before !== kind(text[at]!);
}

/** Whether `word` is made of the starts of words in `text`, in order: "op55" in "opus 5.5". */
function inPieces(word: string, text: string): boolean {
    // Where the letters so far can have ended; -1 is before the text.
    let ends = new Set([-1]);
    for (const ch of word) {
        const next = new Set<number>();
        for (const end of ends)
            for (let at = text.indexOf(ch, end + 1); at >= 0; at = text.indexOf(ch, at + 1))
                if (at === end + 1 || startsWord(text, at)) next.add(at);
        if (!next.size) return false;
        ends = next;
    }
    return true;
}

/** How well `query` matches something known by `names`; its worst word counts. */
export function fuzzyRank(query: string, names: string[]): number | null {
    let worst = 0;
    for (const word of query
        .toLowerCase()
        .split(/[\s/]+/)
        .filter(Boolean)) {
        let best: number | null = null;
        for (const name of names) {
            const rank = wordRank(word, name.toLowerCase());
            if (rank !== null && (best === null || rank < best)) best = rank;
        }
        if (best === null) return null;
        worst = Math.max(worst, best);
    }
    return worst;
}

/**
 * The items that match `query`, with their rank: best first, and in the order given among equals.
 * Scattered letters count only when nothing matches better.
 */
export function fuzzyRanked<T>(
    items: readonly T[],
    query: string,
    names: (item: T) => string[],
): Array<{ item: T; rank: number }> {
    const found = items.flatMap((item) => {
        const rank = fuzzyRank(query, names(item));
        return rank === null ? [] : [{ item, rank }];
    });
    const good = found.filter((f) => f.rank < SCATTERED);
    return (good.length ? good : found).sort((a, b) => a.rank - b.rank);
}

export const fuzzyFilter = <T>(items: readonly T[], query: string, names: (item: T) => string[]) =>
    fuzzyRanked(items, query, names).map((f) => f.item);
