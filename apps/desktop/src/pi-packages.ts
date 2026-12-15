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

/** Ask pi where a git or local package was installed instead of guessing
 * from its URL. Never associate a project's README with a user installation. */
export function userPackageFolder(output: string, source: string) {
    if (/[\r\n]/.test(source)) return;
    let inUser = false;
    let matched = false;
    for (const line of output.split(/\r?\n/)) {
        if (/^\S/.test(line)) inUser = line === 'User packages:';
        if (matched && /^ {4}(?:\/|[A-Za-z]:[\\/])/.test(line)) return line.slice(4);
        matched =
            inUser &&
            /^ {2}\S/.test(line) &&
            line.slice(2).replace(/ \(filtered\)$/, '') === source;
    }
}

/** An npm source's package name, without its version: `npm:@a/b@1.2` is `@a/b`. */
export const packageName = (source: string) => source.replace(/^npm:/, '').replace(/(.)@.*$/, '$1');

export { pastedSource } from '../../../packages/core/src/extensions';

/**
 * The packages in pi's settings.json (`packages`: a source, or `{ source, … }`), so the list shows
 * at once instead of after `sedge pi list` loads pi.
 */
export const settingsPackages = (text: string): Array<string> | null => {
    let settings: { packages?: unknown };
    try {
        settings = JSON.parse(text) as { packages?: unknown };
    } catch {
        return null;
    }
    if (!settings || typeof settings !== 'object') return null;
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
