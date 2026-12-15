import type { Happening, Host, Message, Picked } from './src/effect';

/** Daemon side of the plugin API for connector integration tests. Keep the same host across restarts. */
export const testHost = () => {
    const memo = new Map<string, string>();
    const events: Happening[] = [];
    const messages: (Message | Picked)[] = [];
    const claims: string[] = [];
    const statuses: string[] = [];
    const files: { name: string; data: Uint8Array }[] = [];
    const host: Host = {
        memoGet: async (key) => memo.get(key),
        memoSet: async (key, value) => void memo.set(key, value),
        status: (line) => void statuses.push(line),
        received: async (event) => void messages.push(event),
        happened: async (event) => void events.push(event),
        claim: async (code, user) => {
            if (code !== 'join-once' || claims.length) return false;
            claims.push(user);
            return true;
        },
        save: async (name, data) => {
            files.push({ name, data });
            return '/received/' + name;
        },
    };
    const until = async (ready: () => boolean, ms = 4000) => {
        const end = Date.now() + ms;
        while (!ready()) {
            if (Date.now() > end)
                throw new Error('Timed out. Connection status was ' + statuses.at(-1));
            await Bun.sleep(5);
        }
    };
    return { memo, events, messages, claims, statuses, files, host, until };
};
