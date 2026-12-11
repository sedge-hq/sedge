// What new chats start on: pi's own default model and thinking level (defaultProvider, defaultModel
// and defaultThinkingLevel in its settings.json), which the TUI's new sessions and the desktop app's
// chats use. The daemon reads and changes it for the app, whose sandbox keeps it out of pi's folder.
// pi's SettingsManager does the writing: it saves only what changed, under pi's own lock.
import type * as PiModule from '@earendil-works/pi-coding-agent';

type Pi = typeof PiModule;

export interface ChatDefault {
    /** `provider/model`, or null when pi has none (it then picks the first model you can use). */
    readonly model: string | null;
    readonly thinking: string | null;
}

export const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;

const settingsOf = (pi: Pi, agentDir: string, cwd: string) =>
    pi.SettingsManager.create(cwd, agentDir);

/** The default for new chats, as pi's settings have it. */
export const readChatDefault = (pi: Pi, agentDir: string, cwd: string): ChatDefault => {
    const settings = settingsOf(pi, agentDir, cwd);
    const provider = settings.getDefaultProvider();
    const model = settings.getDefaultModel();
    return {
        model: provider && model ? `${provider}/${model}` : null,
        thinking: settings.getDefaultThinkingLevel() ?? null,
    };
};

/** Sets the default for new chats (either part, or both), and returns it as it now is. */
export const writeChatDefault = async (
    pi: Pi,
    agentDir: string,
    cwd: string,
    change: { readonly model?: string | undefined; readonly thinking?: string | undefined },
): Promise<ChatDefault> => {
    const at = change.model?.indexOf('/') ?? -1;
    if (change.model !== undefined && at <= 0)
        throw new Error(`"${change.model}" isn't a model: give it as provider/model.`);
    if (
        change.thinking !== undefined &&
        !(THINKING_LEVELS as ReadonlyArray<string>).includes(change.thinking)
    )
        throw new Error(
            `"${change.thinking}" isn't a thinking level: ${THINKING_LEVELS.join(', ')}.`,
        );
    const settings = settingsOf(pi, agentDir, cwd);
    // A settings file pi can't read is left alone (pi won't write over it): say so, not "done".
    const [broken] = settings.drainErrors().filter((e) => e.scope === 'global');
    if (broken)
        throw new Error(
            `pi's settings (${broken.path ?? 'settings.json'}) couldn't be read, so nothing was changed: ${broken.error.message}`,
        );
    if (change.model !== undefined)
        settings.setDefaultModelAndProvider(change.model.slice(0, at), change.model.slice(at + 1));
    if (change.thinking !== undefined)
        settings.setDefaultThinkingLevel(change.thinking as (typeof THINKING_LEVELS)[number]);
    await settings.flush();
    const [error] = settings.drainErrors();
    if (error) throw error.error;
    return readChatDefault(pi, agentDir, cwd);
};
