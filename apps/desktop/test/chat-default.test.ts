// The default for new chats lives in pi's settings, which the daemon reads and changes (the app's
// sandbox keeps it out of pi's folder); changing it moves the open chats that are still empty onto
// it (a new chat often reuses one), and no other.
import { describe, expect, test, vi } from 'vitest';

vi.mock('nsh', () => ({
    signal<T>(value: T) {
        const read = () => value;
        read.set = (next: T) => void (value = next);
        return read;
    },
}));
vi.mock('sedge-native', () => ({ Proc: {}, Paths: {} }));
vi.mock('../src/config', () => ({
    config: {
        agentDir: '/a',
        sep: '/',
        sedge: { command: 'sedge', prefix: [] },
        workspace: '/w',
        env: {},
    },
    sessionFolder: () => '/w/sessions',
}));
/** A stand-in daemon keeping pi's default as SetChatDefault would. */
const daemonCalls: Array<[string, unknown]> = [];
let saved = {
    model: 'anthropic/claude-opus-5-5' as string | null,
    thinking: 'high' as string | null,
};
vi.mock('../src/store', () => ({
    daemon: {
        call: async (tag: string, payload: { model?: string; thinking?: string } = {}) => {
            daemonCalls.push([tag, payload]);
            if (tag === 'SetChatDefault') {
                if (payload.model === 'nope/none')
                    throw new Error("isn't a model you're logged in to");
                saved = {
                    model: payload.model ?? saved.model,
                    thinking: payload.thinking ?? saved.thinking,
                };
            }
            return saved;
        },
    },
}));

const { setChatDefault, chatDefault, loadChatDefault, differsFromSedge, useSedgeDefault } =
    await import('../src/chat-default');
const { makeChat } = await import('../src/sessions');

/** An open chat with a stand-in pi that answers set_model and set_thinking_level. */
function chat(said: boolean) {
    const c = makeChat();
    const sent: Array<Record<string, unknown>> = [];
    c.state.set('ready');
    if (said) c.items.set([{ kind: 'user', id: 'u', text: 'hi', at: 0 }]);
    c.model.set('anthropic/claude-opus-5-5');
    (c as unknown as { child: unknown }).child = {
        write(line: string) {
            const r = JSON.parse(line) as Record<string, unknown>;
            sent.push(r);
            const data = r.type === 'set_model' ? { provider: r.provider, id: r.modelId } : null;
            queueMicrotask(() =>
                (c as unknown as { onLine(l: string): void }).onLine(
                    JSON.stringify({ type: 'response', id: r.id, command: r.type, data }),
                ),
            );
        },
    };
    return { c, sent };
}

describe('the default for new chats', () => {
    test("is read from the daemon, which has pi's settings", async () => {
        await loadChatDefault();
        expect(chatDefault()).toEqual({ model: 'anthropic/claude-opus-5-5', thinking: 'high' });
    });

    test('is changed through the daemon, and moves only empty chats', async () => {
        const empty = chat(false);
        const talking = chat(true);

        await setChatDefault({ model: 'openai-codex/gpt-6.2-astra' });

        expect(daemonCalls.at(-1)).toEqual([
            'SetChatDefault',
            { model: 'openai-codex/gpt-6.2-astra' },
        ]);
        expect(chatDefault().model).toBe('openai-codex/gpt-6.2-astra');
        expect(empty.c.model()).toBe('openai-codex/gpt-6.2-astra');
        expect(talking.sent).toEqual([]);
        expect(talking.c.model()).toBe('anthropic/claude-opus-5-5');
    });

    test('a change the daemon refuses fails, and the default stays as it was', async () => {
        const before = chatDefault();
        await expect(setChatDefault({ model: 'nope/none' })).rejects.toThrow(/logged in/);
        expect(chatDefault()).toEqual(before);
    });

    test("says when new chats don't start on sedge's default, and can match it", async () => {
        saved = { model: 'anthropic/claude-opus-5-5', thinking: 'high' };
        await loadChatDefault();
        const sedge = 'openai-codex/gpt-6.2-astra:medium';
        expect(differsFromSedge(chatDefault(), sedge)).toBe(true);
        // A thinking level only counts when sedge's default names one.
        expect(differsFromSedge(chatDefault(), 'anthropic/claude-opus-5-5')).toBe(false);
        expect(differsFromSedge(chatDefault(), 'anthropic/claude-opus-5-5:low')).toBe(true);
        expect(differsFromSedge(chatDefault(), null)).toBe(false);

        await useSedgeDefault(sedge);
        expect(daemonCalls.at(-1)).toEqual([
            'SetChatDefault',
            { model: 'openai-codex/gpt-6.2-astra', thinking: 'medium' },
        ]);
        expect(differsFromSedge(chatDefault(), sedge)).toBe(false);
    });
});
