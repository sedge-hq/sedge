// The chats that are open, each with a process of its own: sedge's TUI in RPC mode (pi.ts). `pi` is
// always the chat in front: what reads it follows when another comes to the front. Something that
// goes on for a while (and so could outlast that) takes `front()` first and stays with it.
import { signal } from 'nsh';
import { config, sessionFolder } from './config';
import { PiSession } from './pi';

/** A chat that isn't started yet, in sedge's workspace to begin with; projects.ts moves it. */
export const makeChat = () => {
    const chat = new PiSession(
        {
            command: config.sedge.command,
            args: [
                ...config.sedge.prefix,
                '--mode',
                'rpc',
                '--session-dir',
                sessionFolder(config.workspace),
            ],
            cwd: config.workspace,
        },
        // The chat never starts the daemon itself (SEDGE_NO_AUTOSTART): the app does that once, at
        // start (lifecycle.ts). A chat process restarted after sedge was stopped on purpose (by
        // `sedge stop`, or an uninstaller) must not bring it back.
        // SEDGE_SHELL_INPUT: this app can type into a `!` command (packages/core shell-input.ts);
        // SEDGE_SECRET_INPUT: it shows a hidden field for a secret a tool asks for (secret-input.ts).
        {
            ...config.env,
            SEDGE_NO_AUTOSTART: '1',
            SEDGE_SHELL_INPUT: '1',
            SEDGE_SECRET_INPUT: '1',
        },
    );
    sessions.set([...sessions(), chat]);
    return chat;
};

/** Every chat there is a process for, or was: open in a tab, or still finishing after its tab closed. */
export const sessions = signal<PiSession[]>([]);

const first = makeChat();
const inFront = signal<PiSession>(first);
export const front = () => inFront();
export const bringToFront = (chat: PiSession) => inFront.set(chat);

export const pi: PiSession = new Proxy(first, {
    get(_, key) {
        const chat = inFront();
        const value = Reflect.get(chat, key, chat) as unknown;
        // Its signals are functions too, and stay themselves.
        return typeof value === 'function' && key in PiSession.prototype
            ? (value as (...args: unknown[]) => unknown).bind(chat)
            : value;
    },
});

/** Bumped when any chat settles or changes: lists of chats are read again. */
export const anyChanged = () => sessions().reduce((sum, chat) => sum + chat.sessionsChanged(), 0);

export const chatWith = (file: string) => sessions().find((chat) => chat.sessionFile() === file);

const blank = (chat: PiSession) => !chat.items().some((i) => i.kind === 'user');

/**
 * Where a chat's unsent text is kept: its file once something was said in it. Of the empty ones, the
 * first has "new" (the sidebar's Draft, and what a new chat starts with); the others have their own.
 */
export const draftKey = (chat: PiSession) => {
    if (!blank(chat)) return chat.sessionFile() ?? 'new';
    const first = sessions()
        .filter(blank)
        .reduce<PiSession | undefined>((a, b) => (a && a.id < b.id ? a : b), undefined);
    return !first || first === chat ? 'new' : `new:${chat.id}`;
};

/** Ends a chat for good. */
export function endChat(chat: PiSession) {
    chat.stop();
    sessions.set(sessions().filter((c) => c !== chat));
}
