import { VERSION } from '@sedge-hq/core';
import {
    findPart,
    listManual,
    MANUAL_PAGES,
    manualParts,
    searchManual,
} from '@sedge-hq/core/manual';
import { manualPage, manualSearchByPage, manualToc } from '@sedge-hq/core/manual-reader';
import { manPage } from './man';

const USAGE = `sedge manual [query]: look something up in sedge's manual

  sedge manual                  list the manual's parts
  sedge manual <words>          the parts that best match, best first
  sedge manual <id>             one part in full, by the id the list and searches show
  sedge manual --roff           print the man page (man sedge shows it)
  sedge manual --json [query]   the same as JSON, for the desktop app`;

/** Shown in full; the hits after these are listed by id. */
const SHOWN = 3;

/**
 * `sedge manual`: the docs the binary carries, ranked for a query, with no daemon and no pi. The
 * agents search the same parts with their `manual` tool.
 */
export const runManual = (args: ReadonlyArray<string>) => {
    const tty = process.stdout.isTTY && !process.env.NO_COLOR;
    const bold = (text: string) => (tty ? `\x1b[1m${text}\x1b[22m` : text);
    const dim = (text: string) => (tty ? `\x1b[2m${text}\x1b[22m` : text);
    if (args.includes('--help') || args.includes('-h')) {
        console.log(USAGE);
        return;
    }
    if (args.includes('--roff')) {
        process.stdout.write(manPage(MANUAL_PAGES, VERSION));
        return;
    }
    const parts = manualParts();
    if (args.includes('--json')) {
        console.log(
            JSON.stringify(manualJson(parts, args.filter((a) => a !== '--json').join(' '))),
        );
        return;
    }
    const query = args.join(' ').trim();
    if (!query) {
        console.log(listManual(parts));
        return;
    }
    const exact = findPart(parts, query);
    if (exact) {
        console.log(`${bold(exact.title)} ${dim(exact.id)}\n\n${exact.full}`);
        return;
    }
    const hits = searchManual(parts, query, 8);
    if (hits.length === 0) {
        console.error(
            `Nothing in the manual matches "${query}". Try its own words (throttle, timer, accounts, sedge doctor), or list the parts: sedge manual`,
        );
        process.exitCode = 1;
        return;
    }
    const shown = hits.slice(0, SHOWN).map((hit) => {
        const part = findPart(parts, hit.id)!;
        // A section's own text; its subsections (or a page's sections) are an id away.
        const whole = part.row || part.full === part.text;
        return `${bold(part.title)} ${dim(part.id)}\n\n${whole ? part.full : `${part.text}\n\n${dim(`All of it: sedge manual ${part.id}`)}`}`;
    });
    const more = hits.slice(SHOWN).map((hit) => `  ${hit.id} ${dim(`· ${hit.title}`)}`);
    console.log(
        [
            shown.join(`\n\n${dim('─'.repeat(40))}\n\n`),
            more.length > 0 ? `Also (sedge manual <id>):\n${more.join('\n')}` : '',
        ]
            .filter(Boolean)
            .join(`\n\n${dim('─'.repeat(40))}\n\n`),
    );
};

/**
 * The manual as data, for the desktop app's Manual page: with no query, every page and section
 * (`parts`); with a part's id, that part in full (`part`); otherwise the best matches, each with
 * the text a search quotes (`hits`).
 */
export const manualJson = (parts: ReturnType<typeof manualParts>, query: string) => {
    const q = query.trim();
    if (!q)
        return {
            parts: parts.filter((p) => !p.row).map((p) => ({ id: p.id, title: p.title })),
            // The docs site's groups and pages, for the app's navigation.
            toc: manualToc(parts),
        };
    const exact = findPart(parts, q);
    if (exact)
        return {
            part: { id: exact.id, title: exact.title, full: exact.full },
            // The whole page it's on, with its outline, neighbours and sedge.sh address.
            page: manualPage(parts, exact.id),
        };
    return {
        hits: searchManual(parts, q, 12).map((hit) => {
            const part = findPart(parts, hit.id)!;
            return { id: part.id, title: part.title, text: part.text };
        }),
        byPage: manualSearchByPage(parts, q),
    };
};
