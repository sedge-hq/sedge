// How the desktop app takes a secret a tool asks for (apps/cli secret-dialog.ts: a bot token, a
// password, an endpoint's key): an input dialog whose title is this marker and the question, which
// the app shows as a hidden field. What is typed goes back to the tool only, never to the model.
// No imports, so the app can load it.

const MARK = 'sedge-secret:';

export type SecretInput = {
    readonly title: string;
    readonly detail?: string | undefined;
    /** Saving it empty is an answer (keep what's there, or none). */
    readonly optional?: boolean | undefined;
};

export const secretInputTitle = (input: SecretInput) => `${MARK}${JSON.stringify(input)}`;

export const readSecretInputTitle = (title: string): SecretInput | undefined => {
    if (!title.startsWith(MARK)) return undefined;
    try {
        const input = JSON.parse(title.slice(MARK.length)) as SecretInput;
        return typeof input.title === 'string' ? input : undefined;
    } catch {
        return undefined;
    }
};
