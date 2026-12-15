import type { Happening, Kit } from '@sedge-hq/kit';

const SEEN = 500;

/** Remember a bounded window of IDs. An empty first check counts as a baseline.
 * Commit only after all new items have been handed off, so an interruption can replay them. */
export async function* publications(kit: Kit, batch: readonly (Happening & { key: string })[]) {
    const previous = await kit.memo.get('seen');
    const old = previous ? (JSON.parse(previous) as string[]) : [];
    const seen = new Set(old);
    const recent = new Set<string>();
    for (const post of batch.slice(0, SEEN)) {
        if (kit.signal.aborted) return;
        recent.add(post.key);
        if (previous !== undefined && !seen.has(post.key)) yield post;
        seen.add(post.key);
    }
    // On disk the most recent ID comes last, as in earlier releases of the feed signal.
    for (const id of old.reverse()) if (recent.size < SEEN) recent.add(id);
    const saved = JSON.stringify([...recent].reverse());
    if (!kit.signal.aborted && previous !== saved) await kit.memo.set('seen', saved);
}
