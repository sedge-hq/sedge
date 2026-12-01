// The model list's order: the models you used lately first, then one group per provider with its
// newest models first (by the version in the model's id or name, then its date), the current one
// marked. No NSH imports, so the tests can run it.

export type ModelOption = { id: string; name: string; provider: string };
export type Row =
    | { kind: 'header'; key: string; label: string }
    | { kind: 'model'; key: string; option: ModelOption; current: boolean };

/** A model's version and date from its id: `claude-haiku-4-5-20251001` is [4, 5] of 2025-10-01. */
export function versionOf(option: ModelOption): { version: number[]; date: number } {
    const id = option.id.slice(option.provider.length + 1);
    // The version: the first run of small numbers in the id (4-5, 5.5, 2.5, 3-7), not a date
    // (20251001); the name's when the id has none.
    const run = (text: string) =>
        /(?<!\d)\d{1,3}(?:[-.]\d{1,3}(?!\d))*/.exec(text)?.[0].split(/[-.]/).map(Number);
    const version = (run(id) ?? run(option.name) ?? []).slice(0, 3);
    const date = Number(/(?<!\d)(\d{8})(?!\d)/.exec(id)?.[1] ?? 0);
    return { version, date };
}

/** Newest first: a higher version, then a later date, then by name. */
export function newestFirst(a: ModelOption, b: ModelOption): number {
    const x = versionOf(a);
    const y = versionOf(b);
    for (let i = 0; i < Math.max(x.version.length, y.version.length); i++) {
        const d = (y.version[i] ?? -1) - (x.version[i] ?? -1);
        if (d) return d;
    }
    return y.date - x.date || a.name.localeCompare(b.name);
}

/**
 * The rows to show for `query`: with no query, the recent models (most recent first, those still
 * offered) under "Recent", then each provider's models, newest first, providers by name. A query
 * filters by name, provider or id and drops the recent group.
 */
export function modelRows(
    options: ModelOption[],
    {
        query = '',
        current = null,
        recent = [],
    }: { query?: string; current?: string | null; recent?: string[] },
): Row[] {
    const q = query.trim().toLowerCase();
    const shown = options.filter(
        (m) => !q || `${m.name} ${m.provider} ${m.id}`.toLowerCase().includes(q),
    );
    const row = (section: string, option: ModelOption): Row => ({
        kind: 'model',
        key: `${section}:${option.id}`,
        option,
        current: option.id === current,
    });
    const rows: Row[] = [];
    if (!q) {
        const byId = new Map(shown.map((m) => [m.id, m]));
        const lately = recent.map((id) => byId.get(id)).filter((m): m is ModelOption => !!m);
        if (lately.length) {
            rows.push({ kind: 'header', key: 'h:recent', label: 'Recent' });
            for (const m of lately.slice(0, 5)) rows.push(row('recent', m));
        }
    }
    const providers = [...new Set(shown.map((m) => m.provider))].sort((a, b) => a.localeCompare(b));
    for (const provider of providers) {
        rows.push({ kind: 'header', key: `h:${provider}`, label: provider });
        for (const m of shown.filter((m) => m.provider === provider).sort(newestFirst))
            rows.push(row(provider, m));
    }
    return rows;
}

/** `recent` with `id` in front, at most `max`. */
export const remember = (recent: string[], id: string, max = 8) =>
    [id, ...recent.filter((r) => r !== id)].slice(0, max);
