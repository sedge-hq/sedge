// What new chats start on: pi's own default model and thinking level (defaultProvider,
// defaultModel and defaultThinkingLevel in its settings.json), which the TUI's new sessions use too.
// Separate from sedge's default model, which is the daemon's (agents, signals and channels), and
// shown beside it. The daemon reads and changes it (ChatDefault, SetChatDefault): the app's sandbox
// keeps it out of pi's folder. Changing it moves the chats that are open and empty onto it at once:
// a new chat often reuses one.
import { signal } from 'nsh';
import { sessions } from './sessions';
import { daemon } from './store';

export type ChatDefault = { readonly model: string | null; readonly thinking: string | null };

export const chatDefault = signal<ChatDefault>({ model: null, thinking: null });

/** Read again where it's shown: the TUI's /model can change it too. */
export const loadChatDefault = () =>
    daemon.call<ChatDefault>('ChatDefault').then(
        (now) => chatDefault.set(now),
        () => undefined,
    );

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
    chatDefault.set(await daemon.call<ChatDefault>('SetChatDefault', change));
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

/** sedge's default model (`provider/model:level`, as the daemon keeps it) as a chat default. */
export const fromSedgeDefault = (setting: string | null | undefined): ChatDefault => {
    if (!setting) return { model: null, thinking: null };
    const at = setting.lastIndexOf(':');
    const level = at > 0 ? setting.slice(at + 1) : '';
    return ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(level)
        ? { model: setting.slice(0, at), thinking: level }
        : { model: setting, thinking: null };
};

/**
 * Whether new chats start somewhere other than sedge's default: a different model, or a different
 * thinking level when sedge's default names one. Shown beside both, so they don't drift apart
 * unnoticed.
 */
export const differsFromSedge = (chat: ChatDefault, setting: string | null | undefined) => {
    const sedge = fromSedgeDefault(setting);
    return (
        !!sedge.model &&
        (sedge.model !== chat.model || (!!sedge.thinking && sedge.thinking !== chat.thinking))
    );
};

/** Starts new chats on sedge's default model, and its thinking level if it names one. */
export const useSedgeDefault = (setting: string | null | undefined) => {
    const sedge = fromSedgeDefault(setting);
    return sedge.model
        ? setChatDefault({
              model: sedge.model,
              ...(sedge.thinking ? { thinking: sedge.thinking } : {}),
          })
        : Promise.resolve();
};
