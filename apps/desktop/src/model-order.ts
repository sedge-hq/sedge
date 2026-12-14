// The model list's order: the models you used lately first, then one group per provider with its
// newest models first (by the version in the model's id or name, then its date), the current one
// marked. No NSH imports, so the tests can run it.

import { fuzzyRanked } from './fuzzy';
import { providerName } from './provider-words';

export type ModelOption = {
    id: string;
    name: string;
    provider: string;
    contextWindow?: number;
    reasoning?: boolean;
    vision?: boolean;
};

export const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

/** A model id may itself have colons, including a tag that looks like a thinking level. */
export const splitSetting = (
    setting: string | null | undefined,
    available?: readonly { id: string }[],
) => {
    if (!setting) return { id: null, level: null };
    const at = setting.lastIndexOf(':');
    const level = at > 0 ? setting.slice(at + 1) : '';
    return THINKING_LEVELS.includes(level) && !available?.some((m) => m.id === setting)
        ? { id: setting.slice(0, at), level }
        : { id: setting, level: null };
};

export function chosenModel<T extends { id: string }>(
    models: { daemon: string | null; available: readonly T[] } | null | undefined,
) {
    if (!models?.daemon) return undefined;
    const id = splitSetting(models.daemon, models.available).id;
    return models.available.find((m) => m.id === id);
}

export const providerLabel = (id: string) => providerName({ id, name: id });

export function modelFeatures(m: ModelOption): string[] {
    const context = m.contextWindow;
    return [
        m.reasoning ? 'Reasoning' : '',
        m.vision ? 'Images' : '',
        context
            ? `${context >= 1_000_000 ? Math.round(context / 100_000) / 10 + 'M' : context >= 1000 ? Math.round(context / 1000) + 'k' : context} context`
            : '',
    ].filter(Boolean);
}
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

const versions = new WeakMap<ModelOption, ReturnType<typeof versionOf>>();
function version(option: ModelOption) {
    const known = versions.get(option);
    if (known) return known;
    const parsed = versionOf(option);
    versions.set(option, parsed);
    return parsed;
}

/** Newest first: a higher version, then a later date, then by name. */
export function newestFirst(a: ModelOption, b: ModelOption): number {
    const x = version(a);
    const y = version(b);
    for (let i = 0; i < Math.max(x.version.length, y.version.length); i++) {
        const d = (y.version[i] ?? -1) - (x.version[i] ?? -1);
        if (d) return d;
    }
    return y.date - x.date || a.name.localeCompare(b.name);
}

/**
 * The rows to show for `query`: with no query, the recent models (most recent first, those still
 * offered) under "Recent", those you picked (`/scoped-models`) under "Your models", then each provider's models, newest first, providers by name. A query
 * matches name, provider and id loosely (fuzzy.ts), drops those two groups, and puts the closest
 * matches, and the providers that have them, first.
 */
export function modelRows(
    options: ModelOption[],
    {
        query = '',
        current = null,
        recent = [],
        first = [],
    }: { query?: string; current?: string | null; recent?: string[]; first?: string[] },
): Row[] {
    const q = query.trim();
    const named = new Map(options.map((m) => [m.id, m]));
    const ranked = q
        ? fuzzyRanked([...named.values()], q, (m) => [
              m.name,
              m.provider,
              providerLabel(m.provider),
              m.id,
          ])
        : [...named.values()].map((item) => ({ item, rank: 0 }));
    const rows: Row[] = [];
    const taken = new Set<string>();
    // Each model has one keyboard stop, including when it appears in multiple shortcuts.
    const group = (section: string, label: string, list: ModelOption[]) => {
        let started = false;
        for (const option of list) {
            if (taken.has(option.id)) continue;
            if (!started) {
                rows.push({ kind: 'header', key: `h:${section}`, label });
                started = true;
            }
            rows.push({
                kind: 'model',
                key: `m:${option.id}`,
                option,
                current: option.id === current,
            });
            taken.add(option.id);
        }
    };
    if (!q) {
        const resolve = (ids: string[]) => [...new Set(ids)].flatMap((id) => named.get(id) ?? []);
        const recentIds = current ? [current, ...recent] : recent;
        const firstRows = resolve(recentIds).slice(0, 5);
        group(
            'recent',
            firstRows.length === 1 && firstRows[0]?.id === current ? 'Current' : 'Recent',
            firstRows,
        );
        group('first', 'Your models', resolve(first));
    }
    const groups = new Map<string, typeof ranked>();
    for (const match of ranked) {
        if (taken.has(match.item.id)) continue;
        const key = match.item.provider;
        const list = groups.get(key);
        if (list) list.push(match);
        else groups.set(key, [match]);
    }
    const sorted = [...groups].sort(
        ([a, x], [b, y]) => x[0]!.rank - y[0]!.rank || a.localeCompare(b),
    );
    for (const [provider, matches] of sorted) {
        matches.sort((a, b) => a.rank - b.rank || newestFirst(a.item, b.item));
        group(
            'provider:' + provider,
            provider,
            matches.map((m) => m.item),
        );
    }
    return rows;
}

/** `recent` with `id` in front, at most `max`. */
export const remember = (recent: string[], id: string, max = 8) =>
    [id, ...recent.filter((r) => r !== id)].slice(0, max);
