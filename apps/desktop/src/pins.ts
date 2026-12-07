// Projects, apps and dashboards pinned to the top of their sidebar sections, kept in the app's
// preferences. (Chats are pinned in chatmeta.ts.) Pinning an open tab's item puts it in Pinned (open-tabs.tsx).
import { togglePin } from './pin-order';
import { prefs, setPref } from './prefs';

export type PinKind = 'projects' | 'apps' | 'dashboards' | 'workflows' | 'agents';

// sedge itself is pinned until you unpin it, so its conversation stays a click away.
export const pinsOf = (kind: PinKind): string[] =>
    prefs().pinned?.[kind] ?? (kind === 'agents' ? ['main'] : []);

export const isPinned = (kind: PinKind, name: string) => pinsOf(kind).includes(name);

export const setPin = (kind: PinKind, name: string, on: boolean) =>
    setPref('pinned', { ...prefs().pinned, [kind]: togglePin(pinsOf(kind), name, on) });
