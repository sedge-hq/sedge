import { connectorTopic } from '@sedge-hq/protocol/connector-catalog';
import type { ManualPage } from './manual-pages';
import { readPages } from './manual-pages' with { type: 'macro' };

export type { ManualPage } from './manual-pages';

/**
 * sedge's manual: its docs, built into the binary, cut into parts small enough to hand an agent.
 * Each heading's section is a part, and so is each table row that describes a setting, a command
 * or a tool, so "what quiets a noisy signal" can land on the `throttle` row rather than a page.
 * Installed kinds of channels and signals add a part each. Parts are ranked with BM25.
 */
export const MANUAL_PAGES: ReadonlyArray<ManualPage> = readPages();

export interface ManualPart {
    /** `page`, `page#anchor` (the docs' own links), `page#anchor/term` for a row, `kind:name`. */
    readonly id: string;
    readonly title: string;
    /** The page and the headings above it. */
    readonly headings: string;
    /** What search ranks and quotes from: the part's own text. */
    readonly text: string;
    /** What read returns: a section with its subsections, a whole page for a page's id. */
    readonly full: string;
    /** Rows aren't listed with the sections; search finds them. */
    readonly row?: boolean;
    /** Official connector named in the directory, available even before installation. */
    readonly connector?: string;
}

/** An installed kind, as the daemon describes it (the protocol's KindInfo fits). */
export interface ManualKind {
    readonly name: string;
    readonly type: string;
    readonly summary: string;
    readonly origin: string;
    readonly fields: ReadonlyArray<ManualField>;
    readonly actions?:
        | ReadonlyArray<{
              readonly name: string;
              readonly description: string;
              readonly fields: ReadonlyArray<ManualField>;
          }>
        | undefined;
}

interface ManualField {
    readonly name: string;
    readonly description: string;
    readonly secret: boolean;
    readonly optional: boolean;
}

// ── Cutting the docs into parts ────────────────────────────────────────────────────────────────

/** The anchor GitHub gives a heading, which the docs' links use. */
export const anchor = (heading: string) =>
    heading
        .toLowerCase()
        .replace(/[^\p{L}\p{N} _-]/gu, '')
        .replace(/ /g, '-');

const slugOf = (term: string) =>
    term
        .toLowerCase()
        .replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '');

const frontmatter = (raw: string) => {
    const match = /^---\n([\s\S]*?)\n---\n?/.exec(raw);
    const fields = new Map<string, string>();
    for (const line of match?.[1]?.split('\n') ?? []) {
        const pair = /^(\w+):\s*(.*)$/.exec(line);
        if (pair) fields.set(pair[1]!, pair[2]!.replace(/^['"]|['"]$/g, ''));
    }
    return {
        title: fields.get('title') ?? '',
        description: fields.get('description') ?? '',
        body: match ? raw.slice(match[0].length) : raw,
    };
};

/** A Markdown table row's cells; a `|` inside backticks stays in its cell. */
export const cells = (line: string) => {
    const out: Array<string> = [];
    let cell = '';
    let code = false;
    for (const char of line.trim().replace(/^\||\|$/g, '')) {
        if (char === '`') code = !code;
        if (char === '|' && !code) {
            out.push(cell.trim());
            cell = '';
        } else cell += char;
    }
    out.push(cell.trim());
    return out;
};

/** Markdown links to pages, rewritten as the ids `read` takes: [Limits](limits#costs). */
const linksAsIds = (slug: string) => (text: string) =>
    text
        .replace(
            /\]\(\.\/([\w-]+)\.md(#[\w-]+)?\)/g,
            (_, page: string, hash = '') => `](${page}${hash})`,
        )
        .replace(/\]\((#[\w-]+)\)/g, (_, hash: string) => `](${slug}${hash})`);

interface Heading {
    readonly level: number;
    readonly text: string;
    readonly line: number;
}

const pageParts = (page: ManualPage): Array<ManualPart> => {
    const { title, description, body } = frontmatter(page.text);
    const lines = body.split('\n');
    const withIds = linksAsIds(page.slug);
    const headings: Array<Heading> = [];
    let fence = false;
    for (const [i, line] of lines.entries()) {
        if (/^\s*(```|~~~)/.test(line)) fence = !fence;
        const match = fence ? null : /^(#{2,6})\s+(.+?)\s*#*$/.exec(line);
        if (match) headings.push({ level: match[1]!.length, text: match[2]!, line: i });
    }
    const join = (from: number, to: number) => withIds(lines.slice(from, to).join('\n').trim());
    // A page that repeats its title as a top-level heading: the frontmatter already says it.
    const intro = lines
        .slice(0, headings[0]?.line ?? lines.length)
        .filter((line) => !/^#\s/.test(line));
    const parts: Array<ManualPart> = [
        {
            id: page.slug,
            title,
            headings: '',
            text: `${description}\n${withIds(intro.join('\n').trim())}`.trim(),
            full: `${description}\n\n${withIds(body.replace(/^#\s.*\n/m, '').trim())}`.trim(),
        },
    ];
    const used = new Set<string>([page.slug]);
    const unique = (id: string) => {
        let candidate = id;
        for (let n = 2; used.has(candidate); n++) candidate = `${id}-${n}`;
        used.add(candidate);
        return candidate;
    };

    for (const [h, heading] of headings.entries()) {
        const next = headings[h + 1]?.line ?? lines.length;
        const end =
            headings.slice(h + 1).find((other) => other.level <= heading.level)?.line ??
            lines.length;
        const parents = headings
            .slice(0, h)
            .reduce<Array<Heading>>(
                (path, other) => [...path.filter((p) => p.level < other.level), other],
                [],
            )
            .filter((other) => other.level < heading.level);
        const path = [title, ...parents.map((p) => p.text)].join(' › ');
        const id = unique(`${page.slug}#${anchor(heading.text)}`);
        const own = lines.slice(heading.line + 1, next);
        parts.push({
            id,
            title: `${path} › ${heading.text}`,
            headings: path,
            text: withIds(own.join('\n').trim()),
            full: join(heading.line, end),
        });

        // Each table row that names something (a setting, a command, a tool) is a part too.
        for (let i = 0; i < own.length; i++) {
            if (!own[i]!.trim().startsWith('|') || !own[i + 1]?.includes('---')) continue;
            const header = cells(own[i]!);
            // The connector directory leads with the label people see in the app.
            const directory = header[0] === 'From Connectors' && header[1] === 'Kind';
            let r = i + 2;
            for (; r < own.length && own[r]!.trim().startsWith('|'); r++) {
                const row = cells(own[r]!);
                const term = /^`([^`]+)`/.exec(row[directory ? 1 : 0] ?? '')?.[1];
                if (!term) continue;
                const described = directory
                    ? `${row[2]}\n\nIn Connectors, choose **${row[0]}**. In a terminal chat, type \`/connectors ${term}\`.\n\nIncluded in the ${row[3]} package.`
                    : row
                          .map((cell, c) => (cell ? `${header[c] || 'Note'}: ${cell}` : ''))
                          .filter(Boolean)
                          .join('\n');
                parts.push({
                    id: unique(`${id}/${slugOf(term)}`),
                    title: directory ? row[0]! : `${row[0]} (${path} › ${heading.text})`,
                    ...(directory ? { connector: term } : {}),
                    headings: `${path} › ${heading.text}`,
                    // Keep the repeated setup command and package URL out of the index.
                    text: withIds(directory ? row[2]! : described),
                    full: withIds(`${described}\n\nThe whole table is ${id}.`),
                    row: true,
                });
            }
            i = r;
        }

        // So is each list item that defines one: "- **`throttle`**: after an event gets through…".
        for (let i = 0; i < own.length; i++) {
            const term = /^- \*\*`([^`]+)`\*\*/.exec(own[i]!)?.[1];
            if (!term) continue;
            let end = i + 1;
            while (end < own.length && /^\s+\S/.test(own[end]!)) end++;
            const item = withIds(
                own
                    .slice(i, end)
                    .map((line) => line.trim())
                    .join(' ')
                    .replace(/^- /, ''),
            );
            parts.push({
                id: unique(`${id}/${slugOf(term.replace(/:.*/, ''))}`),
                title: `\`${term}\` (${path} › ${heading.text})`,
                headings: `${path} › ${heading.text}`,
                text: item,
                full: `${item}\n\nThe whole section is ${id}.`,
                row: true,
            });
            i = end - 1;
        }
    }
    return parts;
};

const describeFields = (fields: ReadonlyArray<ManualField>) =>
    fields
        .map(
            (f) =>
                `- \`${f.name}\`${f.secret ? ' (secret: asked for in a hidden field)' : ''}${f.optional ? ' (optional)' : ''}: ${f.description}`,
        )
        .join('\n');

/** An installed kind as a part: what it is, its settings and its actions. */
export const kindPart = (kind: ManualKind): ManualPart => {
    const actions = (kind.actions ?? [])
        .map(
            (a) =>
                `- \`${a.name}\`: ${a.description}${a.fields.length ? `\n  Input:\n${describeFields(a.fields).replace(/^/gm, '    ')}` : ''}`,
        )
        .join('\n');
    const text = [
        `${kind.summary}`,
        `A ${kind.type} kind, installed from ${kind.origin === 'yours' ? 'a module the user registered' : kind.origin}.`,
        kind.fields.length ? `Settings:\n${describeFields(kind.fields)}` : 'No settings.',
        actions ? `Actions (the daemon's agent does them with act):\n${actions}` : '',
    ]
        .filter(Boolean)
        .join('\n\n');
    return {
        id: `kind:${kind.name}`,
        title: `${kind.name} (${kind.type}, ${kind.origin})`,
        headings: `Installed ${kind.type}s`,
        text,
        full: text,
    };
};

let docParts: ReadonlyArray<ManualPart> | undefined;

/** The docs' parts, and a part for each installed kind given. */
export const manualParts = (
    kinds: ReadonlyArray<ManualKind> = [],
    pages: ReadonlyArray<ManualPage> = MANUAL_PAGES,
): ReadonlyArray<ManualPart> => {
    const docs =
        pages === MANUAL_PAGES ? (docParts ??= pages.flatMap(pageParts)) : pages.flatMap(pageParts);
    // The same array each time without kinds, so its search index is built once.
    return kinds.length > 0 ? [...docs, ...kinds.map(kindPart)] : docs;
};

// ── Ranking ────────────────────────────────────────────────────────────────────────────────────

const STOP = new Set(
    'a an and are as at be but by can do does did for from get got have how i if in into is it its me my no not of on or our so some that the their them then there these this those to too up us was we what when where which who why will with would you your want wants make'.split(
        ' ',
    ),
);

/** Plural, -ing, -ed and a final e come off, so throttle, throttled and throttling meet. */
export const stem = (word: string) => {
    let w = word;
    if (w.length <= 3) return w;
    if (w.endsWith('ies') && w.length > 4) w = `${w.slice(0, -3)}y`;
    else if (w.endsWith('sses')) w = w.slice(0, -2);
    else if (w.endsWith('s') && !/(ss|us|is)$/.test(w)) w = w.slice(0, -1);
    if (w.endsWith('ing') && w.length > 5) w = w.slice(0, -3);
    else if (w.endsWith('ed') && w.length > 4) w = w.slice(0, -2);
    if (/([^aeioulsz])\1$/.test(w)) w = w.slice(0, -1);
    if (w.endsWith('e') && w.length > 4) w = w.slice(0, -1);
    return w;
};

const NONE: ReadonlySet<string> = new Set();

const tokens = (text: string, stop: ReadonlySet<string> = STOP) =>
    text
        .toLowerCase()
        // "log in", "sign in", "signing in", "sign_in": one word, so it doesn't land on the logs.
        .replace(/\b(?:log|sign)(?:s|ging|ged|ing|ed)?[\s_-]+(?:in|on|into)\b/g, ' signin ')
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length > 1 && !stop.has(t))
        .map(stem);

/** Words joined by `_`, `.` or `-` (`SEDGE_HOME`, `limits.dailyCost`) also count as one. */
const compounds = (text: string) =>
    (text.toLowerCase().match(/[a-z0-9]+(?:[._-][a-z0-9]+)+/g) ?? []).map((w) => `=${w}`);

/**
 * Words people use for what the manual calls something else. A query word from a group also looks
 * for the group's other words, at half weight.
 */
const SYNONYMS: ReadonlyArray<ReadonlyArray<string>> = [
    [
        'throttle',
        'batch',
        'debounce',
        'coalesce',
        'burst',
        'quiet',
        'settle',
        'noisy',
        'flood',
        'spam',
        'often',
        'many',
        'repeat',
        'frequent',
        'rate',
    ],
    ['timer', 'cron', 'every', 'schedule', 'recurring', 'remind', 'later', 'periodic', 'daily'],
    ['account', 'signin', 'login', 'oauth', 'auth', 'authenticate', 'google', 'microsoft'],
    ['mail', 'email', 'gmail', 'outlook', 'mailbox', 'imap', 'smtp'],
    ['secret', 'token', 'password', 'keychain', 'credential', 'apikey'],
    ['approval', 'approve', 'permission', 'allow', 'deny', 'confirm'],
    ['limit', 'cost', 'money', 'spend', 'budget', 'price', 'cap', 'expensive'],
    ['model', 'llm', 'provider', 'thinking', 'opus', 'gpt', 'haiku'],
    ['memory', 'remember', 'forget', 'note', 'dream'],
    ['filter', 'match', 'ignore', 'condition', 'regex'],
    ['triage', 'label', 'classify', 'cheap', 'wakeon'],
    ['signal', 'trigger', 'watch', 'monitor', 'alert', 'notify'],
    [
        'channel',
        'telegram',
        'slack',
        'whatsapp',
        'imessage',
        'discord',
        'ntfy',
        'push',
        'phone',
        'chat',
    ],
    ['install', 'package', 'plugin', 'npm', 'kind'],
    ['uninstall', 'remove', 'delete', 'disconnect'],
    ['daemon', 'background', 'service', 'restart', 'start', 'stop'],
    ['sandbox', 'seatbelt', 'bubblewrap', 'isolate', 'contain'],
    ['folder', 'file', 'directory', 'path'],
    ['webhook', 'http', 'post', 'endpoint'],
    ['mqtt', 'sensor', 'iot', 'device', 'home'],
    ['calendar', 'agenda', 'meeting', 'appointment'],
    ['log', 'debug', 'dashboard', 'dash', 'doctor'],
    ['state', 'named', 'value', 'flag', 'mode'],
    ['subagent', 'helper', 'parallel', 'split'],
    ['update', 'upgrade', 'version'],
    ['action', 'act', 'publish', 'reply', 'send'],
].map((group) => group.map(stem));

const K1 = 1.2;
const B = 0.75;
const FIELDS = [
    { of: (p: ManualPart) => p.title.split(' › ').pop() ?? p.title, weight: 3 },
    { of: (p: ManualPart) => p.headings, weight: 1.5 },
    {
        of: (p: ManualPart) => [...p.text.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]).join(' '),
        weight: 2,
    },
    { of: (p: ManualPart) => p.text, weight: 1 },
];

interface Index {
    readonly parts: ReadonlyArray<ManualPart>;
    readonly tf: ReadonlyArray<ReadonlyMap<string, number>>;
    readonly length: ReadonlyArray<number>;
    readonly df: ReadonlyMap<string, number>;
    readonly average: number;
}

const indexes = new WeakMap<ReadonlyArray<ManualPart>, Index>();

const indexOf = (parts: ReadonlyArray<ManualPart>): Index => {
    const cached = indexes.get(parts);
    if (cached) return cached;
    const df = new Map<string, number>();
    const tf = parts.map((part) => {
        const counts = new Map<string, number>();
        for (const field of FIELDS) {
            // Every word is indexed: a query of only common words falls back to them.
            for (const token of [...tokens(field.of(part), NONE), ...compounds(field.of(part))]) {
                counts.set(token, (counts.get(token) ?? 0) + field.weight);
            }
        }
        for (const token of counts.keys()) df.set(token, (df.get(token) ?? 0) + 1);
        return counts;
    });
    const length = tf.map((counts) => [...counts.values()].reduce((a, b) => a + b, 0));
    const index = {
        parts,
        tf,
        length,
        df,
        average: length.reduce((a, b) => a + b, 0) / Math.max(1, length.length),
    };
    indexes.set(parts, index);
    return index;
};

/** The query's words at full weight, and their synonyms at half. */
const expand = (query: string) => {
    const terms = new Map<string, number>();
    // A query of only common words (`when`, a setting) still looks for them.
    const words = tokens(query);
    for (const token of compounds(query)) terms.set(token, 1);
    for (const token of words.length > 0 ? words : tokens(query, NONE)) {
        terms.set(token, 1);
        for (const group of SYNONYMS) {
            if (!group.includes(token)) continue;
            for (const other of group) terms.set(other, Math.max(terms.get(other) ?? 0, 0.5));
        }
    }
    return terms;
};

export interface ManualHit {
    readonly id: string;
    readonly title: string;
    /** The line of the part that matches best. */
    readonly line: string;
    readonly score: number;
}

const bestLine = (part: ManualPart, weights: ReadonlyMap<string, number>) => {
    let best = '';
    let top = 0;
    for (const raw of part.text.split('\n')) {
        const line = raw
            .trim()
            .replace(/^(?:[-*>|]\s+)+/, '')
            .trim();
        if (!line || /^[-|: ]+$/.test(line)) continue;
        const score = [...new Set(tokens(line, NONE))].reduce(
            (sum, t) => sum + (weights.get(t) ?? 0),
            0,
        );
        if (score > top) {
            top = score;
            best = line;
        }
    }
    const line = best || part.text.split('\n').find((l) => l.trim()) || part.title;
    return line.length > 220 ? `${line.slice(0, 220)}…` : line;
};

// A heading path like “Accounts › GitHub” also answers “GitHub login”.
// Only use these aliases for headings so we don't broaden full-text matches.
const signIn = new Set(['signin', 'login', 'authorize', 'authorise'].map(stem));
const headingWords = (text: string) => tokens(text).map((t) => (signIn.has(t) ? 'account' : t));

/** The parts that best answer the query, best first. */
export const searchManual = (
    parts: ReadonlyArray<ManualPart>,
    query: string,
    limit = 5,
): ReadonlyArray<ManualHit> => {
    const index = indexOf(parts);
    const terms = expand(query);
    const n = parts.length;
    const idf = new Map<string, number>();
    for (const term of terms.keys()) {
        const df = index.df.get(term) ?? 0;
        idf.set(term, df === 0 ? 0 : Math.log(1 + (n - df + 0.5) / (df + 0.5)));
    }
    const requested = headingWords(query);
    const scored = parts.map((part, i) => {
        const counts = index.tf[i]!;
        const norm = K1 * (1 - B + (B * index.length[i]!) / index.average);
        let score = 0;
        for (const [term, weight] of terms) {
            const tf = counts.get(term);
            if (tf) score += weight * idf.get(term)! * ((tf * (K1 + 1)) / (tf + norm));
        }
        // For a multiword search, a heading path containing all the words is a
        // stronger match than repeated mentions of one word and its synonyms.
        if (requested.length > 1 && score > 0 && !part.row) {
            const title = headingWords(part.title);
            if (requested.every((word) => title.includes(word))) score *= 2.5;
        }
        return { part, score };
    });
    // An exact connector task can be phrased in words the docs never use. Keep all
    // other results in relevance order, including settings for installed packages.
    // A slash command can share a table row with other commands.
    const command = query
        .trim()
        .toLowerCase()
        .match(/^\/[a-z0-9-]+$/)?.[0];
    const topic = connectorTopic(query);
    const exact = command
        ? scored.find(
              ({ part }) =>
                  part.row && part.title.split('`').some((cell) => cell.split(' ')[0] === command),
          )
        : topic && scored.find(({ part }) => part.connector === topic.name);
    if (exact) exact.score = scored.reduce((best, s) => Math.max(best, s.score), 0) + 1;
    const weights = new Map([...terms].map(([t, w]) => [t, w * (idf.get(t) ?? 0)]));
    return scored
        .filter((s) => s.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map(({ part, score }) => ({
            id: part.id,
            title: part.title,
            line: bestLine(part, weights),
            score,
        }));
};

// ── What the tool says ─────────────────────────────────────────────────────────────────────────

export const MANUAL_SEARCHES = 6;
export const MANUAL_READS = 8;
/** A read longer than this comes in pages. */
export const MANUAL_PAGE = 14_000;

/** The `manual` tool's description, the same for the TUI's agent and the daemon's. */
export const MANUAL_TOOL = `sedge's manual: its docs, cut into parts (a section, or one setting, command or tool), and each installed channel and signal kind with its settings and actions. \`search\` takes up to ${MANUAL_SEARCHES} queries and gives each one's best parts: an id, a title and the line that matches. \`read\` takes up to ${MANUAL_READS} ids and gives them in full (a page's id is the whole page; links in the text are ids too), in pages of about 14,000 characters (\`page\` for the next). With neither, it lists every part.`;

/** A part by id, forgiving the forms a link takes: `./limits.md#costs`, `Limits`, `kind:MQTT`. */
export const findPart = (parts: ReadonlyArray<ManualPart>, id: string) => {
    const wanted = id
        .trim()
        .replace(/^\.?\//, '')
        .replace(/\.md(?=#|$)/, '')
        .toLowerCase();
    return parts.find((part) => part.id.toLowerCase() === wanted);
};

/** Every page and section, and the installed kinds, as `id · title` lines. */
export const listManual = (parts: ReadonlyArray<ManualPart>) => {
    const rows = parts.filter((p) => p.row).length;
    const lines = parts
        .filter((p) => !p.row)
        .map((p) =>
            p.id.includes('#')
                ? `  ${p.id} · ${p.title.split(' › ').pop()}`
                : `${p.id} · ${p.title}`,
        );
    return `${lines.join('\n')}\n\nPlus ${rows} table rows (each setting, command and tool), which search finds. A page's id reads the whole page.`;
};

const NO_HITS =
    "Try the manual's own words: a setting (throttle, batch, when, triage, limits), a command (sedge doctor), a tool (connect, set_timer), or a kind (mailbox, webhook). Calling manual with neither search nor read lists every part.";

export interface ManualRequest {
    readonly search?: ReadonlyArray<string> | undefined;
    readonly read?: ReadonlyArray<string> | undefined;
    /** For a long read: which page of it, from 1. */
    readonly page?: number | undefined;
}

/** What the `manual` tool answers, for the TUI's agent and the daemon's alike. */
export const answerManual = (parts: ReadonlyArray<ManualPart>, request: ManualRequest) => {
    const searches = (request.search ?? []).filter((q) => q.trim());
    const reads = (request.read ?? []).filter((id) => id.trim());
    if (searches.length === 0 && reads.length === 0) {
        return `The manual's parts (read them by id):\n\n${listManual(parts)}`;
    }
    const out: Array<string> = [];
    for (const query of searches.slice(0, MANUAL_SEARCHES)) {
        const hits = searchManual(parts, query);
        out.push(
            hits.length > 0
                ? `Search "${query}":\n${hits.map((h) => `- ${h.id} · ${h.title}\n  ${h.line}`).join('\n')}`
                : `Search "${query}": nothing matches. ${NO_HITS}`,
        );
    }
    if (searches.length > MANUAL_SEARCHES) {
        out.push(`(Only the first ${MANUAL_SEARCHES} searches ran.)`);
    }
    if (reads.length > 0) {
        const texts = reads.slice(0, MANUAL_READS).map((id) => {
            const part = findPart(parts, id);
            if (part) return `# ${part.title} (${part.id})\n\n${part.full}`;
            const near = searchManual(parts, id.replace(/[#/:._-]/g, ' '), 3);
            return `# ${id}\n\nNo part has this id.${near.length ? ` Close: ${near.map((h) => h.id).join(', ')}.` : ''} Ids come from search, or from the list (manual with no arguments).`;
        });
        if (reads.length > MANUAL_READS) {
            texts.push(`(Only the first ${MANUAL_READS} ids were read.)`);
        }
        out.push(pageOf(texts.join('\n\n---\n\n'), request.page ?? 1));
    }
    return out.join('\n\n');
};

/** One page of a long read, cut at a line, with how to get the next. */
const pageOf = (text: string, page: number) => {
    if (text.length <= MANUAL_PAGE) return text;
    const pages: Array<string> = [];
    let rest = text;
    while (rest.length > MANUAL_PAGE) {
        const cut = rest.lastIndexOf('\n', MANUAL_PAGE);
        const at = cut > MANUAL_PAGE / 2 ? cut : MANUAL_PAGE;
        pages.push(rest.slice(0, at));
        rest = rest.slice(at).replace(/^\n/, '');
    }
    if (rest) pages.push(rest);
    const n = Math.min(Math.max(1, Math.floor(page)), pages.length);
    return `${pages[n - 1]}\n\n[Page ${n} of ${pages.length}.${n < pages.length ? ` Read the same ids with page: ${n + 1} for the rest.` : ''}]`;
};
