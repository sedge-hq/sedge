// What the user should hear about, from the daemon (WatchNotices, surface `desktop`): one stream
// for the app's whole life, window open or not, opened again after a reconnect from the last
// notice seen. While it's open the daemon leaves pop-ups to the app (with `notifications.system`
// on `auto`), so a notice with `alert` and `popup: 'app'` becomes a native notification here, and
// pressing one opens what it's about. The Dock (or taskbar) counts the held approvals.
import { effect, Notifications, signal } from 'nsh';
import { plainLine } from './plain';
import { approvals, daemon } from './store';

/** A notice as the protocol encodes it (packages/protocol: Notice). */
export type Notice = {
    id: string;
    kind: 'message' | 'approval' | 'finished' | 'goal' | 'problem';
    agent: string;
    thread: string;
    title: string;
    body: string;
    createdAt: number;
    alert: boolean;
    popup: 'system' | 'app' | 'none';
    text?: string;
    approvalId?: string;
    itemId?: string;
    connection?: string;
    account?: string;
};

/** Where a pressed notification takes the user; App.tsx opens it. */
export type Target =
    | { to: 'inbox' }
    | { to: 'approval'; id: string }
    | { to: 'conversation'; thread: string }
    | { to: 'connection'; name: string | null; account: string | null };

/** The notification's id: what it's about, so a newer one replaces it and a press finds it. */
export const noticeId = (n: Notice) => `${n.kind}:${n.approvalId ?? n.itemId ?? n.thread}`;

/** Recent notices, newest last, for the screens. */
export const notices = signal<Notice[]>([]);
/** Whether the system lets the app show notifications. */
export const permission = signal<'default' | 'granted' | 'denied' | 'unavailable'>('default');

const shown = new Map<string, Notice>();
let since: number | undefined;
let watching = 0;

/** Asks once, at a moment the user expects it (after onboarding), never at launch. */
export async function askPermission() {
    try {
        permission.set(await Notifications.requestPermission());
    } catch {
        permission.set('unavailable');
    }
}

async function popUp(n: Notice) {
    if (!n.alert || n.popup !== 'app') return;
    if (permission() === 'default') await askPermission();
    if (permission() !== 'granted') return;
    const id = noticeId(n);
    shown.set(id, n);
    await Notifications.show({ id, title: plainLine(n.title), body: plainLine(n.body) }).catch(
        () => false,
    );
}

function watch() {
    const mine = ++watching;
    void daemon
        .stream<Notice>(
            'WatchNotices',
            { surface: 'desktop', ...(since ? { since } : {}) },
            (list) => {
                if (mine !== watching) return;
                for (const n of list) {
                    since = Math.max(since ?? 0, n.createdAt);
                    notices.set([...notices().slice(-99), n]);
                    void popUp(n);
                }
            },
        )
        .catch(() => undefined)
        .finally(() => {
            if (mine !== watching) return;
            if (daemon.status() === 'connected')
                setTimeout(() => mine === watching && watch(), 1000);
        });
}

/** Where the notification called `id` leads (from this run's notices, or by its kind alone). */
export function targetOf(id: string): Target {
    const n = shown.get(id);
    const [kind, ...rest] = id.split(':');
    const key = rest.join(':');
    if (kind === 'message' && key.startsWith('alert:')) return { to: 'inbox' };
    if (kind === 'approval') return { to: 'approval', id: n?.approvalId ?? key };
    if (kind === 'problem')
        return n?.connection || n?.account
            ? { to: 'connection', name: n.connection ?? null, account: n.account ?? null }
            : { to: 'conversation', thread: n?.thread ?? key };
    return { to: 'conversation', thread: n?.thread ?? key };
}

/** Starts the stream, the press handler and the badge; `open` shows what a press is about. */
export function startNotices(open: (target: Target) => void) {
    void Notifications.permission().then(
        (p) => permission.set(p),
        () => permission.set('unavailable'),
    );
    try {
        Notifications.on('press', ({ id }) => open(targetOf(id)));
    } catch {
        // No notifications on this platform or build: nothing to press.
    }
    daemon.onConnect(watch);
    // The held approvals on the app's icon; a notification about one goes once it's answered.
    let before = new Set<string>();
    effect(() => {
        const held = approvals();
        void Notifications.setBadge(held.length).catch(() => undefined);
        const now = new Set(held.map((a) => a.id));
        for (const id of before)
            if (!now.has(id)) void Notifications.close(`approval:${id}`).catch(() => undefined);
        before = now;
    });
}
