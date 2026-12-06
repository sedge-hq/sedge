// The app's own preferences (not sedge's config): one JSON file in the app's folder, read once at
// start and written whenever one changes.
import fs from 'fs/promises';
import { signal } from 'nsh';
import { config } from './config';
import { keyLabel, platformWords } from './platform';

export type Prefs = {
    zoom?: number;
    /** What Return does while sedge is working; ⌘↩ (Ctrl+↩) does the other. */
    enterWhileBusy?: 'queue' | 'steer';
    /** Folders opened as projects, most recent first. */
    projects?: string[];
    /** A project's own name, emoji or colour, by its folder's path (the folder isn't renamed). */
    projectInfo?: Record<string, { name?: string; emoji?: string; color?: string }>;
    /** Files mentioned in chats without a project, newest first. */
    recentFiles?: string[];
    /** Per MCP server: whether what it returns counts as outside content (default yes). */
    mcpOutside?: Record<string, boolean>;
    /** The welcome has been finished. */
    onboarded?: boolean;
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
};

const file = config.files.prefs;
export const prefs = signal<Prefs>({});
export const prefsLoaded: Promise<void> = fs.readFile(file, 'utf8').then(
    (t) => prefs.set({ ...(JSON.parse(t as string) as Prefs), ...prefs() }),
    () => undefined,
);

export function setPref<K extends keyof Prefs>(key: K, value: Prefs[K]) {
    prefs.set({ ...prefs(), [key]: value });
    void fs.writeFile(file, JSON.stringify(prefs(), null, 2));
}

export const isMac = process.platform === 'macos';

/** The words for where the app runs (src/platform.ts), and a keystroke as it writes it. */
export const words = platformWords(config.os);
export const key = (keystroke: string) => keyLabel(keystroke, config.os);
