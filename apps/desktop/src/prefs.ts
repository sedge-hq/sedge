// The app's own preferences (not sedge's config): one JSON file in the app's folder, read once at
// start and written whenever one changes.
import type { Appearance } from './appearance';
import { readJson, writeJson } from './json-file';
import { signal } from 'nsh';
import { config } from './config';
import { keyLabel, platformWords } from './platform';

export type Prefs = {
    zoom?: number;
    appearance?: Appearance;
    /** What Return does while sedge is working; ⌘↩ (Ctrl+↩) does the other. */
    enterWhileBusy?: 'queue' | 'steer';
    /** Folders opened as projects, most recent first. */
    projects?: string[];
    /** A project's own name, emoji or colour, by its folder's path (the folder isn't renamed). */
    projectInfo?: Record<string, { name?: string; emoji?: string; color?: string }>;
    /** Files mentioned in chats without a project, newest first. */
    recentFiles?: string[];
    /** The welcome has been finished. */
    onboarded?: boolean;
    /** Most recent alert shown in the unfiltered Inbox while this window was active. */
    alertsSeenAt?: number;
    /** sedge starts at login (the launchd job). */
    startAtLogin?: boolean;
    /** The pid of the sedge this app started, to tell it from one the command started. */
    daemonPid?: number;
    /** Quitting the app also stops sedge in the background. */
    quitStopsSedge?: boolean;
    /** Look for app updates at launch and every six hours (default on). */
    updateChecks?: boolean;
    /** Models picked lately, most recent first: the model list shows them on top. */
    recentModels?: string[];
    /** The Manual page read last, which it opens on. */
    manualPage?: string;
    /** The Manual's nav groups closed. */
    manualClosed?: string[];
    /** Side panels' widths as dragged, by kind (`app`, `dashboard`, `workflows`), at 100 %. */
    panelWidths?: Record<string, number>;
    /** The terminal panel's height as dragged, at 100 %. */
    terminalHeight?: number;
    /** The terminal's cursor: a block (the default), a bar or an underline. */
    terminalCursor?: 'block' | 'bar' | 'underline';
    /** Whether the terminal's cursor blinks (default: it does). */
    terminalBlink?: boolean;
    /** Projects, apps and dashboards pinned to the top of their sidebar sections (pins.ts). */
    pinned?: {
        projects?: string[];
        apps?: string[];
        dashboards?: string[];
        workflows?: string[];
        agents?: string[];
    };
    /** Emoji given to apps and dashboards lately, most recent first: the icon picker shows them first. */
    recentEmoji?: string[];
    /** Apps, dashboards and projects archived: out of the lists until unarchived (archive.ts). */
    archivedItems?: {
        apps?: string[];
        dashboards?: string[];
        projects?: string[];
        workflows?: string[];
    };
    /** Conversations you renamed, by thread id: shown in place of their own names. */
    threadNames?: Record<string, string>;
    /** Agents opened in the sidebar to show their conversations (closed by default). */
    agentsOpened?: string[];
};

const file = config.files.prefs;
export const prefs = signal<Prefs>({});
export const enterMode = () => prefs().enterWhileBusy ?? 'steer';
export const prefsLoaded: Promise<void> = readJson(file).then((saved) => {
    if (saved && typeof saved === 'object') prefs.set({ ...(saved as Prefs), ...prefs() });
});

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
    prefs.set({ ...prefs(), [key]: value });
    void writeJson(file, prefs(), 2).catch(() => undefined);
}

export const isMac = process.platform === 'macos';

/** The words for where the app runs (src/platform.ts), and a keystroke as it writes it. */
export const words = platformWords(config.os);
export const key = (keystroke: string) => keyLabel(keystroke, config.os);
