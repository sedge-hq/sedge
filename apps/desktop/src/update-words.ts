// What Settings says about updates: a check that failed, and what a check found for a sedge the app
// didn't bring (one from the terminal's installer, npm, bun or pnpm). No NSH imports, so the tests
// can run it.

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

/**
 * Why a check failed and what to do about it, from the error NSH's updater or sedge gave. Those name
 * the address and the HTTP status ("https://…/latest.json: HTTP 404", "https://… answered 503"),
 * which the log keeps.
 */
export const checkFailedWords = (problem: string) => {
    const status = /\b(?:HTTP|answered) (\d{3})\b/.exec(problem)?.[1];
    if (status === '404')
        return "Couldn't check: the newest version's update isn't ready yet. Try again in an hour.";
    if (status)
        return `Couldn't check: the update server answered with an error (${status}). Try again later.`;
    if (problem.startsWith('update manifest:'))
        return "Couldn't check: the update information isn't valid, so it was ignored. Try again later, or download the app again from sedge.sh/docs/desktop.";
    // An address and no answer from it.
    if (/^https?:\/\//.test(problem))
        return "Couldn't check: the update server can't be reached. Check your internet connection, then try again.";
    return `Couldn't check: ${problem}`;
};

/** What a check found. Only a check that got an answer says you have the latest. */
export const updateWords = (found: UpdateAnswer) => {
    if (found.installMethod === 'app')
        return `Version ${found.current} came with the app, which updates it: use Check for Updates… above.`;
    if (found.installMethod === 'source')
        return 'It runs from source, so it has no updates of its own.';
    if (found.problem) return checkFailedWords(found.problem);
    return found.latest
        ? `Version ${found.latest} is out (you have ${found.current}). sedge update in a terminal installs it now.`
        : `You have the latest (${found.current}).`;
};
