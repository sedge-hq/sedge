// What a later launch of the app asks for (Windows and Linux hand it to the running app). No NSH
// imports, so the tests can run it.

/**
 * Whether a launch's arguments are a maintenance step (an installer's, an uninstaller's, NSH's
 * own flags) rather than someone opening the app: those never bring the window up. Anyone can
 * start the app with any arguments, so only plain launches and a pressed notification show it.
 */
export function isMaintenance(args: string[]): boolean {
    return args.some(
        (arg) =>
            /^--?nsh-/i.test(arg) ||
            /^(--?|\/)(un)?(install|register)\b/i.test(arg) ||
            /^(--?|\/)(silent|verysilent|quit|stop)$/i.test(arg),
    );
}
