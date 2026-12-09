// Parts of an app's page you pointed at (page-kit/point.js), as the chip beside your question and
// the words sedge gets with it. No imports from nsh: plain text, tested as such.

/** What the page says about a part you clicked while pointing. */
export interface PointedPart {
    /** The page's own number for it: its outline stays until the app lets it go. */
    readonly id: number;
    /** What a person would call it: `card`, `chart`, `row`, `button`. */
    readonly kind: string;
    /** Its label or title, or its own text when short. */
    readonly name: string;
    /** The parts it's inside, nearest first: `card "Spending" › page`. */
    readonly within: string;
    readonly text: string;
    readonly classes: string;
    /** The start of its HTML. */
    readonly html: string;
    readonly box: { x: number; y: number; width: number; height: number };
    readonly page: { width: number; height: number };
    /** The page's route (`#/settings`), or '' on its first screen. */
    readonly screen: string;
}

/** A part as the page sent it, or null when it isn't one (an older page, or junk). */
export const pointedPart = (value: unknown): PointedPart | null => {
    if (!value || typeof value !== 'object') return null;
    const v = value as Record<string, unknown>;
    const text = (key: string, n: number) =>
        typeof v[key] === 'string' ? (v[key] as string).slice(0, n) : '';
    const num = (from: unknown, key: string) => {
        const n = (from as Record<string, unknown> | undefined)?.[key];
        return typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : 0;
    };
    if (typeof v.id !== 'number' || typeof v.kind !== 'string') return null;
    return {
        id: v.id,
        kind: text('kind', 40) || 'part',
        name: text('name', 60),
        within: text('within', 200),
        text: text('text', 300),
        classes: text('classes', 240),
        html: text('html', 600),
        box: {
            x: num(v.box, 'x'),
            y: num(v.box, 'y'),
            width: num(v.box, 'width'),
            height: num(v.box, 'height'),
        },
        page: { width: num(v.page, 'width'), height: num(v.page, 'height') },
        screen: text('screen', 120),
    };
};

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A name short enough for a chip, cut between words. */
const shorten = (name: string, n = 28) => {
    if (name.length <= n) return name;
    const cut = name.slice(0, n - 1);
    const space = cut.lastIndexOf(' ');
    return `${(space > n / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
};

/** The chip's words: `Card "Spending by month"`. */
export const chipLabel = (part: PointedPart) => {
    const name = shorten(part.name);
    return name ? `${capital(part.kind)} "${name}"` : capital(part.kind);
};

/** Where on the page, as a person would say it: "at the top right". */
export const whereOn = (part: PointedPart) => {
    const { page, box } = part;
    if (!page.width || !page.height) return '';
    if (box.width >= page.width * 0.8)
        return box.y < page.height / 3 ? 'across the top' : 'across the page';
    const middle = box.x + box.width / 2;
    const side = middle < page.width / 3 ? 'left' : middle > (page.width * 2) / 3 ? 'right' : '';
    const height = box.y + box.height / 2 < page.height / 3 ? 'top' : '';
    const at = [height, side].filter(Boolean).join(' ');
    return at ? `at the ${at}` : '';
};

/** A message's pointed parts, which go before what the user typed: shown as chips, not as text. */
export const POINTED = /^\[Pointing at [^\n]*\n((?:- [^\n]*\n)+)[^\n]*\]\n\n/;

/**
 * What sedge is told about the parts, before your question: enough to find each one in the app's
 * files (its text, its classes, the start of its HTML) and to know what you see. `app` names the
 * app when the message isn't from beside it (a chat).
 */
export const pointedContext = (
    parts: ReadonlyArray<PointedPart>,
    app?: { name: string; title: string },
) => {
    if (!parts.length) return '';
    const one = (part: PointedPart) =>
        [
            `the ${part.kind}${part.name ? ` "${oneLine(part.name).replace(/"/g, "'")}"` : ''}`,
            part.within ? `inside ${oneLine(part.within)}` : '',
            whereOn(part),
            part.screen ? `on the screen ${oneLine(part.screen)}` : '',
            `(${part.box.width}×${part.box.height} at ${part.box.x},${part.box.y} of a page ${part.page.width} wide)`,
        ]
            .filter(Boolean)
            .join(', ') +
        (part.text ? `. Its text: "${oneLine(part.text)}"` : '') +
        (part.classes ? `. Its classes: "${oneLine(part.classes)}"` : '') +
        `. Its HTML starts: ${oneLine(part.html)}`;
    const of = app ? ` of the app "${oneLine(app.title)}" (${app.name})` : ' of the page';
    const head =
        parts.length === 1
            ? `[Pointing at one part${of}; what the user says next is about it:`
            : `[Pointing at ${parts.length} parts${of}; what the user says next is about them:`;
    return `${head}\n${parts.map((p) => `- ${one(p)}`).join('\n')}\nFind each in the app's files by its text and classes. If they ask for a change, change what they point at and keep the rest of the page as it is.]`;
};

/** Text on one line, so a part's line can't end the block early. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** A message's pointed parts as chip words, and the message without them. */
export const splitPointed = (text: string): { labels: string[]; rest: string } => {
    const found = POINTED.exec(text);
    if (!found) return { labels: [], rest: text };
    const labels = found[1]!
        .trimEnd()
        .split('\n')
        .map((line) => {
            const said = /^- the ([^,("]+?)(?: "([^"]*)")?(?:,|\s\(|$)/.exec(line);
            if (!said) return 'Part';
            const name = said[2] ?? '';
            return name
                ? `${capital(said[1]!.trim())} "${shorten(name)}"`
                : capital(said[1]!.trim());
        });
    return { labels, rest: text.slice(found[0].length) };
};
