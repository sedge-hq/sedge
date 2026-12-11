// Edit and resend, Retry and Branch fork a new session, and pi starts it on the model its history
// last recorded: a model picked since (after the first one refused) has to be put back.
import { describe, expect, test, vi } from 'vitest';

// NSH's signals are only there in the app: a plain stand-in does here.
vi.mock('nsh', () => ({
    signal<T>(value: T) {
        const read = () => value;
        read.set = (next: T) => void (value = next);
        return read;
    },
}));
// Nor are the native module and the build's config: nothing here starts a process or reads a file.
vi.mock('sedge-native', () => ({ Proc: {}, Paths: {} }));
vi.mock('../src/config', () => ({ config: {} }));

const { PiSession } = await import('../src/pi');
type PiSession = InstanceType<typeof PiSession>;

type Command = { id: string; type: string } & Record<string, unknown>;

/** A stand-in for pi's RPC mode: answers what PiSession asks, and forks back to `recorded`. */
function fakePi(session: PiSession, recorded: { model: string; thinking: string }) {
    let model = recorded.model;
    let thinking = recorded.thinking;
    const sent: Command[] = [];
    const reply = (c: Command, data: unknown) =>
        queueMicrotask(() =>
            (session as unknown as { onLine(line: string): void }).onLine(
                JSON.stringify({ type: 'response', id: c.id, command: c.type, data }),
            ),
        );
    const asModel = (m: string) => ({ provider: m.split('/')[0], id: m.split('/')[1] });
    const child = {
        write(line: string) {
            const c = JSON.parse(line) as Command;
            sent.push(c);
            switch (c.type) {
                case 'set_model':
                    model = `${String(c.provider)}/${String(c.modelId)}`;
                    return reply(c, asModel(model));
                case 'set_thinking_level':
                    thinking = c.level as string;
                    return reply(c, null);
                case 'fork':
                case 'clone':
                    // pi restores what the session file recorded, not what was picked since.
                    model = recorded.model;
                    thinking = recorded.thinking;
                    return reply(c, { text: 'hey', cancelled: false });
                case 'get_state':
                    return reply(c, { model: asModel(model), thinkingLevel: thinking });
                case 'get_messages':
                    return reply(c, { messages: [] });
                case 'get_fork_messages':
                    return reply(c, { messages: [] });
                default:
                    return reply(c, null);
            }
        },
    };
    (session as unknown as { child: unknown }).child = child;
    return { sent, now: () => ({ model, thinking }) };
}

describe('forking keeps the model you picked', () => {
    test('edit and resend sends on the model picked after the first one refused', async () => {
        const session = new PiSession({} as never, {});
        const pi = fakePi(session, { model: 'anthropic/claude-opus-5-5', thinking: 'high' });
        session.model.set('anthropic/claude-opus-5-5');
        session.thinking.set('high');
        session.items.set([{ kind: 'user', id: 'u1', text: 'Hey', at: 0, entryId: 'e1' }]);

        await session.setModel('openai-codex', 'gpt-6.2-astra');
        await session.setThinking('low');
        await session.editAndResend('u1', 'Hey there');

        expect(pi.now()).toEqual({ model: 'openai-codex/gpt-6.2-astra', thinking: 'low' });
        expect(session.model()).toBe('openai-codex/gpt-6.2-astra');
        // The new text goes out only once the model is back.
        const types = pi.sent.map((c) => c.type);
        expect(types.lastIndexOf('set_model')).toBeGreaterThan(types.indexOf('fork'));
        expect(types.indexOf('prompt')).toBeGreaterThan(types.lastIndexOf('set_model'));
    });

    test('a model id with a slash in it comes back whole', async () => {
        const session = new PiSession({} as never, {});
        const pi = fakePi(session, { model: 'anthropic/claude-opus-5-5', thinking: 'off' });
        session.thinking.set('off');
        session.model.set('openrouter/qwen/qwen3-coder');

        await session.forkAt('e1');

        const set = pi.sent.filter((c) => c.type === 'set_model').at(-1);
        expect(set).toMatchObject({ provider: 'openrouter', modelId: 'qwen/qwen3-coder' });
    });

    test("a fork on the model it already had doesn't set it again", async () => {
        const session = new PiSession({} as never, {});
        const pi = fakePi(session, { model: 'anthropic/claude-opus-5-5', thinking: 'high' });
        session.model.set('anthropic/claude-opus-5-5');
        session.thinking.set('high');

        await session.forkAt('e1');

        expect(pi.sent.map((c) => c.type)).not.toContain('set_model');
        expect(pi.sent.map((c) => c.type)).not.toContain('set_thinking_level');
    });
});
