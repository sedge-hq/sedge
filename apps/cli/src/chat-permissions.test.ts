import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { testFolder } from './test-folder';

type Line = {
    type: string;
    id?: string;
    method?: string;
    title?: string;
    options?: Array<string>;
    statusKey?: string;
    statusText?: string;
    message?: string;
    data?: Record<string, unknown>;
};

const MAIN = join(import.meta.dirname, 'main.ts');
const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
    for (const clean of cleanups.splice(0)) await clean();
});

/** A stand-in model: asked anything, it writes the next of `files`, until it has the results. */
const model = (files: Array<string>) =>
    Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        fetch: async (request) => {
            const body = (await request.json()) as { messages: Array<{ role: string }> };
            const answered = body.messages.at(-1)?.role === 'tool';
            const delta = answered
                ? { content: 'Done.' }
                : {
                      tool_calls: files.map((path, index) => ({
                          index,
                          id: `call_${Math.random().toString(36).slice(2)}`,
                          type: 'function',
                          function: {
                              name: 'write',
                              arguments: JSON.stringify({ path, content: 'hello' }),
                          },
                      })),
                  };
            const chunk = (choice: object) =>
                `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', model: 'm', choices: [{ index: 0, ...choice }] })}\n\n`;
            return new Response(
                `${chunk({ delta: { role: 'assistant', ...delta } })}${chunk({ delta: {}, finish_reason: answered ? 'stop' : 'tool_calls' })}data: [DONE]\n\n`,
                { headers: { 'content-type': 'text/event-stream' } },
            );
        },
    });

/** A throwaway home with the stand-in as its model, and `permissions.chat` if given. */
const home = async (files: Array<string>, chat?: 'ask' | 'allow') => {
    const dir = await testFolder('chat');
    const server = model(files);
    cleanups.push(() => void server.stop(true));
    const agent = join(dir, 'agent');
    const work = join(dir, 'work');
    for (const d of [agent, work, join(dir, 'sedge')]) await mkdir(d, { recursive: true });
    await writeFile(
        join(agent, 'models.json'),
        JSON.stringify({
            providers: {
                standin: {
                    baseUrl: `http://127.0.0.1:${server.port}/v1`,
                    api: 'openai-completions',
                    apiKey: 'none',
                    models: [{ id: 'm', name: 'M' }],
                },
            },
        }),
    );
    await writeFile(
        join(agent, 'settings.json'),
        JSON.stringify({ defaultProvider: 'standin', defaultModel: 'm' }),
    );
    if (chat)
        await writeFile(
            join(dir, 'sedge', 'config.json'),
            JSON.stringify({ permissions: { chat } }),
        );
    const env = {
        ...process.env,
        HOME: dir,
        SEDGE_HOME: join(dir, 'sedge'),
        SEDGE_CODING_AGENT_DIR: agent,
        PI_CODING_AGENT_DIR: agent,
        PI_OFFLINE: '1',
        SEDGE_NO_AUTOSTART: '1',
        SEDGE_SECRET_STORE: 'file',
    };
    return { work, env, sessions: join(dir, 'sessions') };
};

/** sedge as the desktop app runs it, answering its questions with `answer`. */
const chat = (
    where: Awaited<ReturnType<typeof home>>,
    answer: (question: Line) => string | null,
    args: Array<string> = [],
) => {
    const proc = Bun.spawn(
        ['bun', MAIN, '--mode', 'rpc', '--session-dir', where.sessions, ...args],
        { cwd: where.work, env: where.env, stdin: 'pipe', stdout: 'pipe', stderr: 'ignore' },
    );
    cleanups.push(async () => {
        proc.kill();
        await proc.exited;
    });
    const seen: Array<Line> = [];
    const questions: Array<Line> = [];
    const waiting: Array<{ match: (line: Line) => boolean; done: (line: Line) => void }> = [];
    const send = (line: object) => {
        void proc.stdin.write(`${JSON.stringify(line)}\n`);
        void proc.stdin.flush();
    };
    void (async () => {
        let rest = '';
        const decoder = new TextDecoder();
        for await (const bytes of proc.stdout) {
            const lines = (rest + decoder.decode(bytes, { stream: true })).split('\n');
            rest = lines.pop() ?? '';
            for (const text of lines.filter(Boolean)) {
                const line = JSON.parse(text) as Line;
                seen.push(line);
                if (line.type === 'extension_ui_request' && line.method === 'select') {
                    questions.push(line);
                    const value = answer(line);
                    send({
                        type: 'extension_ui_response',
                        id: line.id,
                        ...(value === null ? { cancelled: true } : { value }),
                    });
                }
                for (const w of waiting.filter((w) => w.match(line))) {
                    waiting.splice(waiting.indexOf(w), 1);
                    w.done(line);
                }
            }
        }
    })();
    const next = (match: (line: Line) => boolean) =>
        new Promise<Line>((done) => waiting.push({ match, done }));
    let ids = 0;
    const request = async (type: string, fields: object = {}) => {
        const id = `t${++ids}`;
        const reply = next((line) => line.type === 'response' && line.id === id);
        send({ id, type, ...fields });
        return reply;
    };
    return {
        questions,
        request,
        command: (message: string) => request('prompt', { message }),
        /** Says something and waits for the whole answer. */
        say: async (message: string) => {
            const settled = next((line) => line.type === 'agent_settled');
            await request('prompt', { message });
            await settled;
        },
        status: () => seen.findLast((line) => line.statusKey === 'sedge-permissions')?.statusText,
    };
};

describe('a chat', () => {
    it('runs tools without asking unless it is told to ask', async () => {
        const where = await home(['a.txt']);
        const c = chat(where, () => 'Deny');
        await c.say('go');
        expect(c.questions).toEqual([]);
        expect(existsSync(join(where.work, 'a.txt'))).toBe(true);
    }, 60_000);

    it('told to ask first, shows the whole call and does nothing on a no', async () => {
        const where = await home(['a.txt']);
        const c = chat(where, () => 'Deny');
        await c.command('/permissions ask');
        expect(c.status()).toBe('asks first');
        await c.say('go');
        expect(c.questions).toHaveLength(1);
        expect(c.questions[0]!.title).toContain('a.txt');
        expect(c.questions[0]!.title).toContain('hello');
        expect(existsSync(join(where.work, 'a.txt'))).toBe(false);
    }, 60_000);

    it('asks once for a kind of call it may make from then on, in calls made together too', async () => {
        const where = await home(['a.txt', 'b.txt']);
        const c = chat(where, (q) => q.options!.find((o) => o.includes('in this chat'))!);
        await c.command('/permissions ask');
        await c.say('go');
        expect(c.questions).toHaveLength(1);
        expect(existsSync(join(where.work, 'a.txt'))).toBe(true);
        expect(existsSync(join(where.work, 'b.txt'))).toBe(true);
    }, 60_000);

    it('still asks in a fork from before it was told to, and when it is opened again', async () => {
        const where = await home(['a.txt']);
        const c = chat(where, () => 'Deny');
        await c.say('go');
        await Bun.file(join(where.work, 'a.txt')).delete();
        await c.command('/permissions ask');
        const { data } = await c.request('get_fork_messages');
        const [first] = (data as { messages: Array<{ entryId: string }> }).messages;
        await c.request('fork', { entryId: first!.entryId });
        await c.say('go');
        expect(c.questions).toHaveLength(1);
        const state = await c.request('get_state');
        const again = chat(where, () => null, ['--session', String(state.data!.sessionFile)]);
        await again.say('go');
        expect(again.questions).toHaveLength(1);
        expect(existsSync(join(where.work, 'a.txt'))).toBe(false);
    }, 90_000);

    it('follows permissions.chat, and refuses when there is nobody to ask', async () => {
        const where = await home(['a.txt'], 'ask');
        const c = chat(where, () => 'Allow');
        await c.say('go');
        expect(c.questions).toHaveLength(1);
        expect(await readFile(join(where.work, 'a.txt'), 'utf8')).toBe('hello');
        await Bun.file(join(where.work, 'a.txt')).delete();
        const print = Bun.spawn(['bun', MAIN, '-p', 'go'], {
            cwd: where.work,
            env: where.env,
            stdin: 'ignore',
            stdout: 'ignore',
            stderr: 'ignore',
        });
        cleanups.push(async () => {
            print.kill();
            await print.exited;
        });
        await print.exited;
        expect(existsSync(join(where.work, 'a.txt'))).toBe(false);
    }, 90_000);
});

/** The commands pi's terminal has and its RPC mode doesn't (app-commands.ts). */
describe('the desktop app’s chat', () => {
    it('saves a chat to a file and opens it again as a chat of its own', async () => {
        const where = await home(['a.txt']);
        const c = chat(where, () => null);
        await c.say('go');
        await c.command('/export saved.jsonl');
        await c.request('new_session');
        await c.command('/import saved.jsonl');
        const { data } = await c.request('get_fork_messages');
        expect((data as { messages: Array<{ text: string }> }).messages.map((m) => m.text)).toEqual(
            ['go'],
        );
        const state = await c.request('get_state');
        expect(String(state.data!.sessionFile)).toContain('saved.jsonl');
        expect(String(state.data!.sessionFile).startsWith(where.sessions)).toBe(true);
    }, 60_000);

    it('keeps the model new chats use when you pick others to list first', async () => {
        const where = await home([]);
        const c = chat(where, () => null);
        await c.command('/scoped-models other/one');
        const settings = join(where.env.PI_CODING_AGENT_DIR, 'settings.json');
        expect(JSON.parse(await readFile(settings, 'utf8')).enabledModels).toEqual([
            'standin/m',
            'other/one',
        ]);
        await c.command('/scoped-models');
        expect(JSON.parse(await readFile(settings, 'utf8')).enabledModels).toBeUndefined();
    }, 60_000);
});
