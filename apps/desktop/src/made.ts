// What a chat made: an app, a dashboard or a workflow sedge saved in it, read from the tool call
// that saved it. The chat shows each as a card, and an app opens beside the chat (chat.tsx).

export type Made = { kind: 'app' | 'dashboard' | 'workflow'; name: string };

const SAVES = {
    save_app: 'app',
    save_dashboard: 'dashboard',
    save_workflow: 'workflow',
} as const;

/** The thing a finished tool call saved, or null (another tool, declined, refused, still running). */
export const madeBy = (call: {
    name: string;
    args: string;
    output: string;
    state: string;
}): Made | null => {
    // Saved from inside a script (codemode): what it said tells which app or dashboard.
    if (call.name === 'codemode' && call.state === 'ok') {
        const app = /Saved ([a-z0-9][a-z0-9-]*)\. It's under Apps/.exec(call.output);
        if (app) return { kind: 'app', name: app[1]! };
        const dashboard = /Saved the dashboard ([a-z0-9][a-z0-9-]*)\./.exec(call.output);
        if (dashboard) return { kind: 'dashboard', name: dashboard[1]! };
        return null;
    }
    if (!Object.hasOwn(SAVES, call.name)) return null;
    const kind = SAVES[call.name as keyof typeof SAVES];
    // The tools answer "Saved …" only when it was saved (app-tools.ts, workflow-tools.ts).
    if (!kind || call.state !== 'ok' || !call.output.startsWith('Saved')) return null;
    try {
        const name = (JSON.parse(call.args) as { name?: unknown }).name;
        return typeof name === 'string' && name ? { kind, name } : null;
    } catch {
        return null;
    }
};
