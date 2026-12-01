import { decode } from './text';

const SIGNS = '$€£¥₹₩₽¢';
const AMOUNT = new RegExp(
    `^([-+−]?)\\s*(?:[${SIGNS}]|[A-Z]{3}\\s)?\\s*([-+−]?)\\s*(\\d[\\d.,'\\s\\u00a0\\u202f]*)\\s*(?:[${SIGNS}%]|\\s?[A-Z]{3})?$`,
    'u',
);

/** The digits of an amount as a number, reading `,` and `.` the way the grouping shows. */
const digits = (raw: string): number | undefined => {
    // Spaces and apostrophes only ever group thousands: 1 299,00 or 1'299.00.
    const spaced = /[\s  ']/;
    if (spaced.test(raw) && !/^\d{1,3}(?:[\s  ']\d{3})+(?:[.,]\d+)?$/.test(raw)) return undefined;
    const s = raw.replace(new RegExp(spaced.source, 'g'), '');
    if (/^\d+$/.test(s)) return Number(s);
    const comma = s.lastIndexOf(',');
    const dot = s.lastIndexOf('.');
    if (comma >= 0 && dot >= 0) {
        // Both: the last one is the decimal point, and the other groups thousands.
        const point = Math.max(comma, dot);
        const groups = s.slice(0, point).split(comma > dot ? '.' : ',');
        const decimals = s.slice(point + 1);
        const grouped =
            /^\d{1,3}$/.test(groups[0] ?? '') && groups.slice(1).every((g) => /^\d{3}$/.test(g));
        if (!grouped || !/^\d+$/.test(decimals)) return undefined;
        return Number(`${groups.join('')}.${decimals}`);
    }
    if (comma >= 0) {
        // 1,299 and 1,299,000 group thousands; 12,99 is a decimal comma.
        if (/^\d{1,3}(,\d{3})+$/.test(s)) return Number(s.replaceAll(',', ''));
        if (/^\d+,\d+$/.test(s)) return Number(s.replace(',', '.'));
        return undefined;
    }
    // 12.5 is a decimal point; 1.299.000 groups thousands.
    if (/^\d+\.\d+$/.test(s)) return Number(s);
    if (/^\d{1,3}(\.\d{3}){2,}$/.test(s)) return Number(s.replaceAll('.', ''));
    return undefined;
};

/**
 * Text as a number when it is plainly one: `42`, `-3.5`, `$1,299.00`, `12,99 €`, `45%`. Anything
 * else stays text (`1.2k`, `In stock`, `3 left`), so a condition compares what was meant.
 */
export const numeric = (text: string): string | number => {
    const match = AMOUNT.exec(text.trim());
    if (!match) return text;
    const [, before = '', after = '', amount = ''] = match;
    if (before && after) return text;
    const n = digits(amount.trim());
    if (n === undefined || !Number.isFinite(n)) return text;
    return /[-−]/.test(before + after) ? -n : n;
};

/** A path into JSON: `data.price`, `$.items[0].name`, `rates["EUR"]`. */
export const pickJson = (data: unknown, path: string): unknown => {
    const parts = [
        ...path
            .trim()
            .replace(/^\$\.?/, '')
            .matchAll(/\[\s*(\d+|"[^"]*"|'[^']*')\s*\]|[^.[\]]+/g),
    ].map(([part, inside]) => (inside === undefined ? part : inside.replace(/^["']|["']$/g, '')));
    let current = data;
    for (const part of parts) {
        if (current === null || typeof current !== 'object') return undefined;
        current = (current as Record<string, unknown>)[part];
    }
    return current;
};

/** A selector, and the attribute to read instead of the text: `meta[name="price"]@content`. */
const target = (pick: string) => {
    const match = /^(.*\S)\s*@([\w:-]+)$/.exec(pick.trim());
    return match ? { selector: match[1]!, attribute: match[2] } : { selector: pick.trim() };
};

/**
 * The text (or attribute) of the first element each CSS selector matches, or undefined where none
 * does. Selectors are what Bun's HTMLRewriter takes: tags, `.class`, `#id`, `[attr="x"]`,
 * descendant and child combinators, `:nth-child`, `:not`.
 */
export const pickHtml = (html: string, picks: ReadonlyArray<string>): Array<string | undefined> => {
    const found: Array<string | undefined> = picks.map(() => undefined);
    let rewriter = new HTMLRewriter();
    picks.forEach((pick, i) => {
        const { selector, attribute } = target(pick);
        let state: 'before' | 'inside' | 'done' = 'before';
        try {
            rewriter = rewriter.on(selector, {
                element: (element) => {
                    if (state !== 'before') return;
                    if (attribute !== undefined) {
                        found[i] = element.getAttribute(attribute) ?? undefined;
                        state = 'done';
                        return;
                    }
                    found[i] = '';
                    state = 'inside';
                    if (!element.canHaveContent || element.selfClosing) state = 'done';
                    else
                        element.onEndTag(() => {
                            state = 'done';
                        });
                },
                text: (chunk) => {
                    if (state === 'inside') found[i] += chunk.text;
                },
            });
        } catch (error) {
            throw new Error(
                `Can't use the selector "${selector}": ${error instanceof Error ? error.message : String(error)}`,
            );
        }
    });
    rewriter.transform(html);
    return found.map((text) =>
        text === undefined ? undefined : decode(text).replace(/\s+/g, ' ').trim(),
    );
};
