// What the app keeps about chats beyond the session files: pinned and archived (in workdir, the
// app's own folder), plus Delete (the session file itself; there's no RPC for that either) and a
// short toast with Undo.
import { dropDraft } from './drafts';
import fs from 'fs/promises';
import { signal } from 'nsh';
import { AlertDialog } from 'nsh/base';
import { type Chat, loadChats } from './chats';
import { config } from './config';
import { pi } from './store';

const file = `${config.appData}/.chats.json`;
export const meta = signal<{ pinned: string[]; archived: string[] }>({ pinned: [], archived: [] });
export const toast = signal<{ text: string; undo?: () => void } | null>(null);

void fs.readFile(file, 'utf8').then(
    (t) => meta.set({ pinned: [], archived: [], ...(JSON.parse(t as string) as object) }),
    () => undefined,
);
const save = () => fs.writeFile(file, JSON.stringify(meta(), null, 1));

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function showToast(text: string, undo?: () => void) {
    toast.set({ text, undo });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.set(null), 5000);
}

const toggle = (list: string[], path: string, on: boolean) =>
    on ? [...new Set([...list, path])] : list.filter((p) => p !== path);

export async function setPinned(chat: Chat, on: boolean) {
    meta.set({ ...meta(), pinned: toggle(meta().pinned, chat.path, on) });
    await save();
}

export async function setArchived(chat: Chat, on: boolean, quiet = false) {
    meta.set({ ...meta(), archived: toggle(meta().archived, chat.path, on) });
    await save();
    // Archiving the open chat leaves it: a new one takes its place.
    if (on && pi.sessionFile() === chat.path) await pi.newSession();
    if (on && !quiet)
        showToast(`Archived “${chat.title}”`, () => void setArchived(chat, false, true));
}

/** Deletes a chat for good, after asking: its session file and what the app kept about it. */
export async function deleteChat(chat: Chat) {
    const { action } = await AlertDialog.show({
        title: `Delete “${chat.title}”?`,
        description: chat.branches.length
            ? `The chat and its ${chat.branches.length} branch${chat.branches.length === 1 ? '' : 'es'} are deleted for good. This can't be undone.`
            : "The chat is deleted for good. This can't be undone.",
        actions: [
            { id: 'cancel', label: 'Cancel', role: 'cancel' },
            { id: 'delete', label: 'Delete', role: 'destructive' },
        ],
    });
    if (action !== 'delete') return false;
    const paths = [chat.path, ...chat.branches.map((b) => b.path)];
    if (paths.includes(pi.sessionFile() ?? '')) await pi.newSession();
    for (const path of paths)
        await fs.unlink(path).catch((e) => console.warn(`delete ${path}: ${String(e)}`));
    for (const path of paths) dropDraft(path);
    meta.set({
        pinned: meta().pinned.filter((p) => !paths.includes(p)),
        archived: meta().archived.filter((p) => !paths.includes(p)),
    });
    await save();
    await loadChats();
    showToast(`Deleted “${chat.title}”`);
    return true;
}
