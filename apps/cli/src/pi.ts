import type { SedgePaths } from '@sedge-hq/core';
import { startDaemon } from '@sedge-hq/daemon';
import { Effect } from 'effect';
import { isListening } from './client';
import { sedgeExtension, sedgeHeader, setupFooter } from './extension';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SetupActions } from './first-run';
import { loadPi } from './load-pi';

/**
 * `sedge` and `sedge -p`: pi's interactive and print modes with the Sedge extension. The daemon
 * is never waited for: if it isn't running it is started in the background, and the extension
 * connects once its socket is up, so the TUI appears as fast as pi's own.
 */
export const runSedgeTui = async (paths: SedgePaths, args: Array<string>) => {
    skipPiVersionCheck();
    const piReady = loadPi();
    // SEDGE_NO_AUTOSTART: whoever started this runs the daemon (the desktop app's chat process),
    // so a sedge stopped on purpose stays stopped.
    if (!process.env.SEDGE_NO_AUTOSTART && !(await Effect.runPromise(isListening(paths)))) {
        void Effect.runPromise(startDaemon(paths));
    }
    const { main, SettingsManager, InteractiveMode } = await piReady;
    // pi draws its own header at first paint, but extensions (and so `setHeader`) only load after
    // it has found fd/rg and loaded your extensions, skills and MCP setup: a blank or pi-branded
    // header for a second or more. quietStartup makes pi's header blank (`--verbose` still shows
    // the startup details), and the hook below puts Sedge's in place at the same moment pi's would
    // have appeared. Only this process sees either change; pi's settings file is untouched.
    SettingsManager.prototype.getQuietStartup = () => true;
    // "What's new" is sedge's changelog (shipped beside the binary), by sedge's versions. pi keeps
    // the last version it showed in its settings, which pi itself shares and numbers its own way;
    // sedge keeps its own in its home, so neither shows the other's whole changelog.
    const seen = join(paths.home, 'changelog-seen');
    SettingsManager.prototype.getLastChangelogVersion = () => {
        try {
            return readFileSync(seen, 'utf8').trim() || undefined;
        } catch {
            return undefined;
        }
    };
    SettingsManager.prototype.setLastChangelogVersion = (version: string) => {
        try {
            mkdirSync(paths.home, { recursive: true });
            writeFileSync(seen, version);
        } catch {
            // Not worth failing the TUI over: it shows the changelog again next time.
        }
    };
    const actions: SetupActions = {};
    installStartupUI(InteractiveMode.prototype);
    connectSetup(InteractiveMode.prototype, actions);
    await main(args, { extensionFactories: [sedgeExtension(paths, actions)] });
    // pi returns once its session ends, but MCP connections, HTTP agents and the daemon client
    // can keep the event loop alive; the process is done either way.
    process.exit(process.exitCode ?? 0);
};

/** `sedge pi …`: pi's own CLI (packages, MCP servers, config, its help), unchanged. */
export const runPiCli = async (args: Array<string>) => {
    skipPiVersionCheck();
    const { main } = await loadPi();
    await main(args.length > 0 ? args : ['--help']);
};

/** pi would offer its own updates; Sedge ships pi inside its binary and updates itself. */
const skipPiVersionCheck = () => {
    process.env.PI_SKIP_VERSION_CHECK = '1';
};

/** pi draws before loading extensions. Use the setup footer from the first frame,
 * and add our header once pi has built its own. If these hooks change, the
 * extension still installs both at session_start. */
const installStartupUI = (proto: object) => {
    const target = proto as {
        init?: () => Promise<void>;
        isInitialized?: boolean;
        session?: { model?: { id: string } };
        setExtensionFooter?: (factory: typeof setupFooter) => void;
        options?: {
            modelFallbackMessage?: string;
            startupDiagnostics?: Array<{ type: string; message?: string }>;
        };
        setupKeyHandlers?: (...args: Array<unknown>) => unknown;
        setExtensionHeader?: (factory: typeof sedgeHeader) => void;
    };
    const init = target.init;
    if (typeof init === 'function' && typeof target.setExtensionFooter === 'function') {
        target.init = function (this: typeof target) {
            const model = this.session?.model;
            if (!this.isInitialized && (!model || model.id === 'unknown')) {
                this.setExtensionFooter?.(setupFooter);
            }
            return init.call(this);
        };
    }
    const original = target.setupKeyHandlers;
    if (typeof original !== 'function' || typeof target.setExtensionHeader !== 'function') return;
    target.setupKeyHandlers = function (this: typeof target, ...args: Array<unknown>) {
        this.setExtensionHeader?.(sedgeHeader);
        // This one startup diagnostic repeats the sign-in instructions from our header
        // plus paths into the install folder. Keep real model errors and fallback warnings.
        const signIn = 'No models available. Use /login ';
        if (this.options?.modelFallbackMessage?.startsWith(signIn))
            delete this.options.modelFallbackMessage;
        if (Array.isArray(this.options?.startupDiagnostics))
            this.options.startupDiagnostics = this.options.startupDiagnostics.filter(
                (d) => d.type !== 'warning' || !d.message?.startsWith(signIn),
            );
        return original.apply(this, args);
    };
};

/**
 * Only an editor submission should start setup. A global Enter shortcut would swallow
 * Enter in other extensions' dialogs, in autocomplete, and in pi's login prompts.
 * These selectors belong to the pinned pi version. Without them /sedge setup can
 * still leave /login or /model in the editor for the user to run.
 */
const connectSetup = (proto: object, actions: SetupActions) => {
    const mode = proto as {
        setupEditorSubmitHandler?: () => void;
        defaultEditor?: { onSubmit?: (text: string) => unknown };
        showModelSelector?: () => void;
        showLoginProviderSelector?: (mode: 'oauth' | 'api_key') => void;
    };
    const original = mode.setupEditorSubmitHandler;
    if (!original) return;
    mode.setupEditorSubmitHandler = function (this: typeof mode) {
        original.call(this);
        const editor = this.defaultEditor;
        const submit = editor?.onSubmit;
        if (!editor || !submit) return;
        if (
            typeof this.showModelSelector === 'function' &&
            typeof this.showLoginProviderSelector === 'function'
        ) {
            actions.open = (page) =>
                page === 'model'
                    ? this.showModelSelector?.()
                    : this.showLoginProviderSelector?.(page);
        }
        editor.onSubmit = (text) => {
            if (!actions.submit?.(text)) return submit(text);
        };
    };
};
