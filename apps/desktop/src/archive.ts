// Archived apps, dashboards and projects: kept as they are (an archived app still runs as a tile on a
// dashboard), only out of the sidebar, the Apps page and ⌘K until you unarchive them from Archived.
// A project takes its chats with it. Chats keep their own archive (chatmeta.ts).
import { chats } from './chats';
import { meta, setChatsArchived, showToast } from './chatmeta';
import { prefs, setPref } from './prefs';

export type ArchiveKind = 'apps' | 'dashboards' | 'projects' | 'workflows';

export const archivedOf = (kind: ArchiveKind) => prefs().archivedItems?.[kind] ?? [];
export const isArchived = (kind: ArchiveKind, name: string) => archivedOf(kind).includes(name);

function mark(kind: ArchiveKind, name: string, on: boolean) {
    const now = archivedOf(kind);
    setPref('archivedItems', {
        ...prefs().archivedItems,
        [kind]: on ? [...new Set([...now, name])] : now.filter((n) => n !== name),
    });
}

/** Archives or brings back an app or a dashboard; archiving says so with Undo. */
export function setItemArchived(
    kind: 'apps' | 'dashboards' | 'workflows',
    name: string,
    title: string,
    on: boolean,
) {
    mark(kind, name, on);
    if (on) showToast(`Archived “${title}”`, () => mark(kind, name, false));
}

/** A project's chats, branches left with their chat. */
const chatsIn = (path: string) => chats().filter((c) => c.project === path);

/** Archives a project and every chat in it; bringing it back brings its chats back too. */
export async function setProjectArchived(path: string, title: string, on: boolean) {
    const its = chatsIn(path).filter((c) => meta().archived.includes(c.path) !== on);
    mark('projects', path, on);
    await setChatsArchived(its, on);
    if (on)
        showToast(
            its.length
                ? `Archived “${title}” and its ${its.length} chat${its.length === 1 ? '' : 's'}`
                : `Archived “${title}”`,
            () => void setProjectArchived(path, title, false),
        );
}
