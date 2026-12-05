// What pi's package commands print and take, as plain functions: no window needed.

/**
 * The packages in `sedge pi list`'s output. It prints headings ("User packages:"), each package
 * indented by two spaces, and under it the folder it's in, indented further.
 */
export const listedPackages = (output: string): Array<string> => [
    ...new Set(
        output
            .split('\n')
            .filter((line) => /^ {2}\S/.test(line))
            .map((line) => line.trim().replace(/ \(filtered\)$/, '')),
    ),
];

/** An npm source's package name, without its version: `npm:@a/b@1.2` is `@a/b`. */
export const packageName = (source: string) => source.replace(/^npm:/, '').replace(/(.)@.*$/, '$1');

/**
 * What to install when someone pastes a source, or the whole command from a package's page, into
 * the search: `pi install npm:pi-foo`, `git:github.com/a/b`, `https://github.com/a/b`. Undefined
 * for ordinary words, which are a search.
 */
export const pastedSource = (text: string): string | undefined => {
    const source = text
        .trim()
        .replace(/^\$\s*/, '')
        .replace(/^(sedge\s+)?pi\s+install\s+/, '');
    return /^(npm:|git:|https:\/\/|ssh:\/\/|git@)\S+$/.test(source) ? source : undefined;
};

/**
 * The packages in pi's settings.json (`packages`: a source, or `{ source, … }`), so the list shows
 * at once instead of after `sedge pi list` loads pi.
 */
export const settingsPackages = (text: string): Array<string> => {
    let settings: { packages?: unknown };
    try {
        settings = JSON.parse(text) as { packages?: unknown };
    } catch {
        return [];
    }
    if (!Array.isArray(settings.packages)) return [];
    return [
        ...new Set(
            settings.packages.flatMap((p: unknown) =>
                typeof p === 'string'
                    ? [p]
                    : typeof p === 'object' &&
                        p !== null &&
                        typeof (p as { source?: unknown }).source === 'string'
                      ? [(p as { source: string }).source]
                      : [],
            ),
        ),
    ];
};
