// The default for new chats lives in pi's settings, beside everything else there; changing it
// moves the open chats that are still empty onto it (a new chat often reuses one), and no other.
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';

const agentDir = await mkdtemp(join(tmpdir(), 'sedge-chat-default-'));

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
        agentDir,
        sep: '/',
        sedge: { command: 'sedge', prefix: [] },
        workspace: '/w',
        env: {},
    },
    sessionFolder: () => '/w/sessions',
}));

const { setChatDefault, chatDefault } = await import('../src/chat-default');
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
    test("is saved in pi's settings, keeping the rest, and moves only empty chats", async () => {
        await writeFile(
            join(agentDir, 'settings.json'),
            JSON.stringify({
                defaultProvider: 'anthropic',
                defaultModel: 'claude-opus-5-5',
                packages: ['npm:x'],
            }),
        );
        const empty = chat(false);
        const talking = chat(true);

        await setChatDefault({ model: 'openai-codex/gpt-6.2-astra' });

        expect(JSON.parse(await readFile(join(agentDir, 'settings.json'), 'utf8'))).toEqual({
            defaultProvider: 'openai-codex',
            defaultModel: 'gpt-6.2-astra',
            packages: ['npm:x'],
        });
        expect(chatDefault().model).toBe('openai-codex/gpt-6.2-astra');
        expect(empty.c.model()).toBe('openai-codex/gpt-6.2-astra');
        expect(talking.sent).toEqual([]);
        expect(talking.c.model()).toBe('anthropic/claude-opus-5-5');
    });

    test('a thinking level is saved without touching the model', async () => {
        await setChatDefault({ thinking: 'low' });
        const saved = JSON.parse(await readFile(join(agentDir, 'settings.json'), 'utf8'));
        expect(saved).toMatchObject({ defaultModel: 'gpt-6.2-astra', defaultThinkingLevel: 'low' });
    });

    test("a settings file pi can't read isn't written over", async () => {
        await writeFile(join(agentDir, 'settings.json'), '{ broken');
        await expect(setChatDefault({ model: 'a/b' })).rejects.toThrow(/couldn't be read/);
        expect(await readFile(join(agentDir, 'settings.json'), 'utf8')).toBe('{ broken');
    });
});
