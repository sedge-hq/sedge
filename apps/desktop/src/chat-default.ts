// What new chats start on: pi's own default model and thinking level (defaultProvider,
// defaultModel and defaultThinkingLevel in its settings.json), which the TUI's new sessions use too.
// Separate from sedge's default model, which is the daemon's (agents, signals and channels).
// Changing it moves the chats that are open and empty onto it at once: a new chat often reuses one.
import fs from 'fs/promises';
import { signal } from 'nsh';
import { config } from './config';
import { readJson, writeJson } from './json-file';
import { sessions } from './sessions';

export type ChatDefault = { readonly model: string | null; readonly thinking: string | null };

const file = () => `${config.agentDir}${config.sep}settings.json`;

/** The default in pi's settings, as `provider/id`. */
export const chatDefaultOf = (settings: unknown): ChatDefault => {
    const s = (settings ?? {}) as Record<string, unknown>;
    const provider = typeof s.defaultProvider === 'string' ? s.defaultProvider : null;
    const model = typeof s.defaultModel === 'string' ? s.defaultModel : null;
    return {
        model: provider && model ? `${provider}/${model}` : null,
        thinking: typeof s.defaultThinkingLevel === 'string' ? s.defaultThinkingLevel : null,
    };
};

/** pi's settings with a new default, everything else as it was. */
export const withChatDefault = (
    settings: unknown,
    change: { readonly model?: string; readonly thinking?: string },
): Record<string, unknown> => {
    const next = { ...((settings ?? {}) as Record<string, unknown>) };
    if (change.model) {
        const at = change.model.indexOf('/');
        next.defaultProvider = change.model.slice(0, at);
        next.defaultModel = change.model.slice(at + 1);
    }
    if (change.thinking) next.defaultThinkingLevel = change.thinking;
    return next;
};

export const chatDefault = signal<ChatDefault>({ model: null, thinking: null });

/** Read again where it's shown: the TUI's /model can change it too. */
export const loadChatDefault = async () =>
    chatDefault.set(chatDefaultOf(await readJson(file()).catch(() => null)));

/** A model's name as pi lists it ("GPT-6.2 Astra"), or its id. */
export const modelName = (
    id: string | null,
    models: ReadonlyArray<{ provider: string; id: string; name?: string }>,
) =>
    !id
        ? "pi's own pick"
        : (models.find((m) => `${m.provider}/${m.id}` === id)?.name ?? id.split('/').pop() ?? id);

/** Picks a new default model for new chats. */
export const pickChatModel = (
    models: ReadonlyArray<{ provider: string; id: string }>,
    pick: (ids: string[], current: string | null, onPick: (id: string | null) => void) => void,
    failed: (error: unknown) => void,
) =>
    pick(
        models.map((m) => `${m.provider}/${m.id}`),
        chatDefault().model,
        (id) => void (id && setChatDefault({ model: id }).catch(failed)),
    );

/**
 * Saves a new default for new chats, and moves the open chats that have nothing in them yet onto
 * it. A chat with messages keeps the model it has.
 */
export async function setChatDefault(change: {
    readonly model?: string;
    readonly thinking?: string;
}) {
    const settings = await readJson(file()).catch(() => null);
    // A settings file that can't be read is pi's to repair: writing over it would lose the rest.
    if (
        settings === null &&
        (await fs.stat(file()).then(
            () => true,
            () => false,
        ))
    )
        throw new Error(`pi's settings (${file()}) couldn't be read, so nothing was changed.`);
    const next = withChatDefault(settings, change);
    await writeJson(file(), next, 2);
    chatDefault.set(chatDefaultOf(next));
    const at = change.model?.indexOf('/') ?? -1;
    await Promise.all(
        sessions()
            .filter(
                (chat) =>
                    (chat.state() === 'ready' || chat.state() === 'starting') &&
                    !chat.items().some((i) => i.kind === 'user'),
            )
            .map(async (chat) => {
                if (change.model && at > 0 && chat.model() !== change.model)
                    await chat.setModel(change.model.slice(0, at), change.model.slice(at + 1));
                if (change.thinking && chat.thinking() !== change.thinking)
                    await chat.setThinking(change.thinking);
            }),
    );
}
