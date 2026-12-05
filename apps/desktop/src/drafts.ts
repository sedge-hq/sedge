// Unsent composer text per conversation, kept across chat switches and app restarts: keyed by
// the pi session file ("new" for a chat with nothing sent yet) or `thread:<id>` for a daemon
// conversation, saved to a small file in the app's folder a moment after the last keystroke.
import fs from 'fs/promises';
import { effect, signal, untracked, type Signal } from 'nsh';
import type { Attachment } from './attachments';
import { config } from './config';

export type Draft = { text: string; cursor?: number; attachments?: Attachment[] };
const ids = (d?: Draft) => (d?.attachments ?? []).map((a) => a.id).join(',');

const file = config.files.drafts;
export const drafts = signal<Record<string, Draft>>({});
const loaded = signal(false);
void fs
    .readFile(file, 'utf8')
    .then(
        (t) => {
            // An empty tab's own draft ("new:…") was its tab's; the tabs are new now.
            const kept = Object.entries(JSON.parse(t as string) as Record<string, Draft>).filter(
                ([key]) => !key.startsWith('new:'),
            );
            drafts.set({ ...Object.fromEntries(kept), ...drafts() });
        },
        () => undefined,
    )
    .finally(() => loaded.set(true));

let timer: ReturnType<typeof setTimeout> | null = null;
function persist() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void fs.writeFile(file, JSON.stringify(drafts(), null, 1)), 400);
}

export function saveDraft(key: string, draft: Draft) {
    const next = { ...drafts() };
    if (!draft.text.trim() && !draft.attachments?.length) {
        if (!(key in next)) return;
        delete next[key];
    } else if (
        next[key]?.text === draft.text &&
        next[key]?.cursor === draft.cursor &&
        ids(next[key]) === ids(draft)
    )
        return;
    else next[key] = draft;
    drafts.set(next);
    persist();
}

export const hasDraft = (key: string) =>
    !!drafts()[key]?.text.trim() || !!drafts()[key]?.attachments?.length;
export const dropDraft = (key: string) => saveDraft(key, { text: '' });

/**
 * Keeps `text` in step with the draft of the conversation `key()` names: a switch loads that
 * conversation's draft (and asks the composer to put the caret back), an edit saves it.
 */
export function bindDraft(
    key: () => string,
    text: Signal<string>,
    caret: { at: number; restore: Signal<number | null> },
    attachments?: Signal<Attachment[]>,
) {
    let current: string | null = null;
    effect(() => {
        if (!loaded()) return;
        const k = key();
        const t = text();
        const a = attachments?.();
        if (k !== current) {
            current = k;
            const d = untracked(() => drafts()[k]);
            text.set(d?.text ?? '');
            attachments?.set(d?.attachments ?? []);
            caret.at = d?.cursor ?? d?.text.length ?? 0;
            caret.restore.set(caret.at);
            setTimeout(() => caret.restore.set(null), 100);
            return;
        }
        // Not a reader of what it saves: its own save would run it again.
        untracked(() =>
            saveDraft(k, {
                ...drafts()[k],
                text: t,
                cursor: caret.at,
                ...(attachments ? { attachments: a } : {}),
            }),
        );
    });
}
