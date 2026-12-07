// Apps and dashboards as the desktop app knows them (Apps, Dashboards; see core's apps.ts for what
// they are): listed in the sidebar, each opening in a tab of its own (`app:<name>`,
// `dashboard:<name>`). The types are written out here: the app can't load Effect's schemas.
import { signal } from 'nsh';
import { isEmoji } from '../../../packages/core/src/emoji';
import type { Background } from './dashboard-background';
import { daemon, failure, onRefresh } from './store';
import { screen, type Screen } from './shell';

export type AppSource =
    | { id: string; kind: 'signal'; signal: string; keep?: number }
    | { id: string; kind: 'mcp'; server: string; tool: string; arguments?: string; every: string }
    | { id: string; kind: 'outbox'; thread?: string; keep?: number }
    | { id: string; kind: 'inbox'; source?: string; keep?: number }
    | { id: string; kind: 'runs'; workflow?: string; keep?: number }
    | { id: string; kind: 'state'; names?: string[] }
    | { id: string; kind: 'records'; app: string };

export interface AppEntry {
    title: string;
    description?: string;
    sidebar?: boolean;
    sources?: AppSource[];
    signal?: { wake?: boolean; agent?: string };
    allow?: { ask?: boolean; workflows?: string[]; tools?: string[] };
    theme?: 'sedge' | 'own';
    size?: { w: number; h: number };
    /** An emoji for it (sidebar, tab, Apps page), and its tile's colour there. */
    icon?: string;
    color?: string;
}

export interface AppInfo {
    name: string;
    entry: AppEntry;
    records: number;
    problems: string[];
}

export interface Tile {
    app: string;
    x: number;
    y: number;
    w: number;
    h: number;
}
export interface Dashboard {
    title: string;
    description?: string;
    tiles: Tile[];
    /** What's behind its tiles (dashboard-background.tsx). */
    background?: Background;
    icon?: string;
    color?: string;
}

export interface AppSnapshot {
    /** When its page was last saved (the daemon's clock): a change means read it again. */
    page?: number;
    records: Array<{
        id: string;
        data: Record<string, unknown>;
        createdAt: number;
        updatedAt: number;
    }>;
    sources: Record<string, { value: unknown; at: number; error?: string }>;
}

export const apps = signal<AppInfo[]>([]);
export const dashboards = signal<Record<string, Dashboard>>({});
export const appsProblem = signal('');

export async function loadApps() {
    try {
        const [list, boards] = await Promise.all([
            daemon.call<AppInfo[]>('Apps'),
            daemon.call<Record<string, Dashboard>>('Dashboards'),
        ]);
        // Only when something changed: open pages read their app again when the list changes.
        if (JSON.stringify(list) !== JSON.stringify(apps())) apps.set(list);
        if (JSON.stringify(boards) !== JSON.stringify(dashboards())) dashboards.set(boards);
        appsProblem.set('');
    } catch (e) {
        appsProblem.set(failure(e));
    }
}

// Sedge makes and changes apps at any time: read them with everything else the app keeps current.
onRefresh(loadApps);

export const appOf = (name: string) => apps().find((a) => a.name === name);

/** An entry's icon if it's an emoji (older entries name icons in words, which aren't drawn). */
export const emojiOf = (icon: string | undefined) => (icon && isEmoji(icon) ? icon : undefined);

/** The tab pages of apps and dashboards. */
export const appPage = (name: string) => `app:${name}` as Screen;
export const dashboardPage = (name: string) => `dashboard:${name}` as Screen;
export const pageApp = (page: string) => (page.startsWith('app:') ? page.slice(4) : null);
export const pageDashboard = (page: string) =>
    page.startsWith('dashboard:') ? page.slice(10) : null;
export const isDynamicPage = (page: string) => /^(app|dashboard):[a-z0-9][a-z0-9-]*$/.test(page);

export const openApp = (name: string) => screen.set(appPage(name));
export const openDashboard = (name: string) => screen.set(dashboardPage(name));

/** A tab's title for an app or dashboard page: its own title, or its name until they're loaded. */
export const pageTitle = (page: string) => {
    const app = pageApp(page);
    if (app) return appOf(app)?.entry.title ?? app;
    const board = pageDashboard(page);
    if (board) return dashboards()[board]?.title ?? board;
    return page;
};

/** Saves a dashboard's layout as you change it. */
export async function saveDashboard(name: string, dashboard: Dashboard) {
    dashboards.set({ ...dashboards(), [name]: dashboard });
    await daemon.call('SaveDashboard', { name, dashboard });
}
