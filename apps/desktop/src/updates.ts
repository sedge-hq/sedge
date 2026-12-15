// The app updates itself, and the sedge inside it, through NSH's updater (nsh/updater): a signed
// manifest (latest.json, `nsh update-manifest` in the release job) names each platform's archive
// and its digest, and NSH checks both before it replaces the app. The archives carry the bundled
// sedge, so one update brings both. Checks run at launch and every six hours unless turned off,
// and on "Check for Updates…" (Settings, the menu bar); NSH's own prompt offers Install and
// Relaunch or Install on Quit.
import { signal } from 'nsh';
import fs from 'fs/promises';
import {
    checkForUpdate,
    downloadUpdate,
    installAndRestart,
    promptForUpdate,
    shellInfo,
} from 'nsh/updater';
import { config } from './config';
import { prefs, prefsLoaded } from './prefs';
import { openExternal } from './run';
import { linuxSetup } from './webkit';

const SIX_HOURS = 6 * 60 * 60 * 1000;

/** The last check's outcome, for Settings. */
export const updateState = signal<
    | { at: 'idle' }
    | { at: 'checking' }
    | { at: 'current'; checked: number }
    | { at: 'available'; version: string }
    | { at: 'failed'; message: string }
    | { at: 'unsupported' }
>({ at: 'idle' });

/** This app's version, as it was packaged (null in a development run). */
export const appVersion = () => {
    try {
        return shellInfo().version ?? null;
    } catch {
        return null;
    }
};

/** A system installation is owned and updated by the administrator. */
export const systemInstall =
    config.os === 'linux' && config.sedge.command === '/opt/sedge-desktop/sedge/sedge';
export const updateLabel = systemInstall ? 'Update instructions' : 'Check for Updates';
export const updatable = () => !systemInstall && appVersion() !== null;

/** Asks for a newer version: quietly (shows only an update), or as the user asked (every outcome). */
export async function checkForUpdates(quiet: boolean) {
    if (systemInstall) {
        if (!quiet) await openExternal(linuxSetup);
        return;
    }
    if (!updatable()) {
        updateState.set({ at: 'unsupported' });
        return;
    }
    updateState.set({ at: 'checking' });
    try {
        const found = await checkForUpdate();
        updateState.set(
            found
                ? { at: 'available', version: found.version }
                : { at: 'current', checked: Date.now() },
        );
        // NSH's prompt: the version and notes, then Install and Relaunch or Install on Quit.
        await promptForUpdate({ quiet });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        // Settings puts it in plain words (update-words.ts); the address and status are here.
        console.warn(`updates: the check failed: ${message}`);
        updateState.set({ at: 'failed', message });
    }
}

/** At launch (once the window has settled) and every six hours, unless checks are turned off. */
export function startUpdates() {
    if (systemInstall) return;
    void prefsLoaded.then(() => {
        const auto = () => prefs().updateChecks !== false;
        setTimeout(() => auto() && void checkForUpdates(true), 15_000);
        setInterval(() => auto() && void checkForUpdates(true), SIX_HOURS);
    });
}

/** DEV: checks, downloads and installs without the prompt, writing each step to `log` (a test build against a fake release). */
export async function installUpdateForTest(log: string) {
    const steps: string[] = [`running ${appVersion() ?? 'unpackaged'}`];
    const write = () => fs.writeFile(log, JSON.stringify(steps, null, 2)).catch(() => undefined);
    try {
        const found = await checkForUpdate();
        steps.push(
            found ? `found ${found.version} (canInstall ${found.canInstall})` : 'none found',
        );
        await write();
        if (!found) return;
        await downloadUpdate();
        steps.push('downloaded and checked');
        await write();
        await installAndRestart();
    } catch (error) {
        steps.push(`failed: ${error instanceof Error ? error.message : String(error)}`);
        await write();
    }
}
