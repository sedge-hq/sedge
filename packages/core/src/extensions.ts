/** pi's registry is public. A pasted install source stays on this computer. */
export const npmPackageName = (name: string) =>
    name.length <= 214 && /^(?:@[a-z0-9_][a-z0-9_.-]*\/)?[a-z0-9_][a-z0-9_.-]*$/i.test(name);

export const npmSourceName = (source: string) => {
    const name = source.startsWith('npm:') ? source.slice(4).replace(/(.)@[^@]*$/, '$1') : source;
    return npmPackageName(name) ? name : undefined;
};

export const pastedSource = (text: string): string | undefined => {
    const source = text
        .trim()
        .replace(/^\$\s*/, '')
        .replace(/^(sedge\s+)?pi\s+install\s+/, '');
    if (/^npm:\S+$/.test(source) && npmSourceName(source)) return source;
    return /^(git:|https:\/\/|ssh:\/\/|git@)\S+$/.test(source) ? source : undefined;
};

export type ExtensionHit = {
    name: string;
    description: string;
    version: string;
    publisher: string;
    weekly?: number;
    date?: string;
};

type RecordOfPackage = {
    downloads?: { weekly?: number };
    package: {
        name: string;
        version: string;
        description?: string;
        publisher?: { username?: string };
        date?: string;
        keywords?: string[];
    };
};

// Registry descriptions can contain raw HTML, markdown banners and line breaks.
export const plainMarkdown = (text: string) =>
    text
        .replace(/<[^>]+>|!\[[^\]]*\]\([^)]*\)/g, ' ')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ')
        .trim();

const topics = {
    'Web search': /\b(web|search|brows(?:e|ing|er)|fetch|chrome|crawl(?:er)?)\b/,
    Writing: /\b(writ(?:e|er|ing)|notes?|prose|markdown|documents?|editor|docs|drafts?)\b/,
    Memory: /\b(memor(?:y|ies)|context|recall|knowledge|compaction)\b/,
    Agents: /\b(sub-?agents?|multi-?agents?|orchestrat\w*|delegat\w*|teams?|workers?)\b/,
    'Code review': /\b(reviews?|diffs?|pull requests?|pr|lint\w*)\b/,
    'Developer tools': /\b(git|github|code|tests?|terminal|shell|lint\w*|debug\w*|lsp|ide)\b/,
    Productivity:
        /\b(tasks?|workflow\w*|todos?|calendars?|planning|productivity|schedule\w*|reminders?|email|mail)\b/,
};
export const extensionTopics = Object.keys(topics) as (keyof typeof topics)[];
export type ExtensionTopic = keyof typeof topics;

export function extensionResults(
    objects: readonly RecordOfPackage[],
    popular: boolean,
    query = '',
    topic?: ExtensionTopic,
): ExtensionHit[] {
    // The registry ranks by relevance but can return the entire pi keyword index,
    // even for gibberish. Only show matches, including ones found in the metadata.
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const seen = new Set<string>();
    const entries = objects.flatMap(({ package: pkg, downloads }): ExtensionHit[] => {
        if (!pkg || typeof pkg.name !== 'string' || !npmPackageName(pkg.name) || seen.has(pkg.name))
            return [];
        const description = plainMarkdown(String(pkg.description ?? ''));
        const publisher = plainMarkdown(String(pkg.publisher?.username ?? ''));
        const keywords = Array.isArray(pkg.keywords)
            ? pkg.keywords.filter((k) => k !== 'pi-package').join(' ')
            : '';
        const content = [pkg.name, description, keywords]
            .join(' ')
            .toLowerCase()
            .replaceAll('_', ' ');
        const search = [pkg.name, content, publisher].join(' ').toLowerCase();
        if (
            !terms.every((term) => search.includes(term)) ||
            (topic && !topics[topic].test(content))
        )
            return [];
        seen.add(pkg.name);
        return [
            {
                name: pkg.name,
                version: plainMarkdown(String(pkg.version ?? '')),
                description,
                publisher,
                ...(typeof downloads?.weekly === 'number' ? { weekly: downloads.weekly } : {}),
                ...(typeof pkg.date === 'string' ? { date: pkg.date } : {}),
            },
        ];
    });
    return popular ? entries.sort((a, b) => (b.weekly ?? 0) - (a.weekly ?? 0)) : entries;
}

export const weeklyDownloads = (count: number) => {
    const display =
        count >= 1e6
            ? `${(count / 1e6).toFixed(1)}M`
            : count >= 1000
              ? `${(count / 1000).toFixed(count < 10000 ? 1 : 0)}k`
              : String(count);
    return `${display} ${count === 1 ? 'download' : 'downloads'} this week`;
};

export interface ExtensionPage {
    hits: ExtensionHit[];
    /** Offset in the raw registry results, before checking matches or duplicates. */
    next?: number;
}

export async function extensionPage(
    query: string,
    options: { from?: number; size?: number; topic?: ExtensionTopic; signal?: AbortSignal } = {},
): Promise<ExtensionPage> {
    const text = query.trim();
    const source = pastedSource(text);
    if (source)
        return {
            hits: [
                {
                    name: source,
                    version: '',
                    publisher: '',
                    description: 'Install directly from this source.',
                },
            ],
        };
    // A partial URL, path, command or credential mustn't be sent as a public query
    // while someone is still typing (including when a topic is selected).
    if (
        /[:\\]|@.+@|^(\$|git@|(?:sedge\s+)?pi\s+install\b|npm\s+(?:i|install)\b|\.{0,2}\/|~\/)|\S+@\S+/.test(
            text,
        ) ||
        (text.includes('/') && !/^@[\w.-]+\/[\w.-]*$/.test(text))
    )
        return { hits: [] };
    const from = Math.max(0, Math.trunc(options.from ?? 0));
    const size = Math.min(100, Math.max(1, Math.trunc(options.size ?? 50)));
    const search = [text, options.topic?.toLowerCase()].filter(Boolean).join(' ');
    const q = encodeURIComponent(('keywords:pi-package ' + search).trim());
    const timeout = AbortSignal.timeout(15_000);
    const response = await fetch(
        `https://registry.npmjs.org/-/v1/search?text=${q}&size=${size}&from=${from}`,
        { signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout },
    );
    if (!response.ok) throw new Error(`The extension registry returned ${response.status}.`);
    const { objects, total } = (await response.json()) as {
        objects: RecordOfPackage[];
        total?: number;
    };
    if (!Array.isArray(objects))
        throw new Error('The extension registry returned no package list.');
    const next = from + objects.length;
    const more =
        objects.length > 0 && (total === undefined ? objects.length === size : next < total);
    return {
        hits: extensionResults(objects, !search, text, options.topic),
        ...(more ? { next } : {}),
    };
}

export async function findExtensions(query: string, signal?: AbortSignal): Promise<ExtensionHit[]> {
    return (await extensionPage(query, { signal })).hits;
}
