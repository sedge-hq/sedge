// What Settings says about updates for a sedge the app didn't bring: one from the terminal's
// installer, npm, bun or pnpm. No NSH imports, so the tests can run it.

export type UpdateAnswer = {
    current: string;
    latest: string | null;
    installMethod: string;
    problem?: string;
};

/**
 * Whether the sedge running updates itself, apart from the app: then Settings has a row for it.
 * The app's own is updated with the app, whose row says so. An older sedge doesn't say which it is.
 */
export const updatesItself = (installMethod: string | undefined) =>
    installMethod !== 'app' && installMethod !== 'source';

/** What a check found. Only a check that got an answer says you have the latest. */
export const updateWords = (found: UpdateAnswer) => {
    if (found.installMethod === 'app')
        return `Version ${found.current} came with the app, which updates it: use Check for Updates… above.`;
    if (found.installMethod === 'source')
        return 'It runs from source, so it has no updates of its own.';
    if (found.problem) return `Couldn't check: ${found.problem}`;
    return found.latest
        ? `Version ${found.latest} is out (you have ${found.current}). sedge update in a terminal installs it now.`
        : `You have the latest (${found.current}).`;
};
