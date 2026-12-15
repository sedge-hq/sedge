import { readShellInputStatus, readShellInputTitle, type ShellWaiting } from '@sedge-hq/core';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { testFolder } from './test-folder';
import { hasTerminals } from './terminal-run';

type Line = {
    type: string;
    id?: string;
    method?: string;
    title?: string;
    statusKey?: string;
    statusText?: string;
    data?: { output?: string; exitCode?: number };
};

const MAIN = join(import.meta.dirname, 'main.ts');
const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
    for (const clean of cleanups.splice(0)) await clean();
});

/** sedge in a throwaway home with a stand-in model, as the desktop app runs it (or as others do). */
const sedge = async (inApp: boolean, answer: (waiting: ShellWaiting) => string | undefined) => {
    const asked: Array<string> = [];
    const model = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        fetch: async (request) => {
            asked.push(await request.text());
            const chunk = {
                choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }],
            };
            return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
                headers: { 'content-type': 'text/event-stream' },
            });
        },
    });
    cleanups.push(() => void model.stop(true));
    const dir = await testFolder('shell');
    const agent = join(dir, 'agent');
    const sessions = join(dir, 'sessions');
    for (const d of [agent, join(dir, 'work')]) await mkdir(d, { recursive: true });
    const baseUrl = `http://127.0.0.1:${model.port}/v1`;
    await writeFile(
        join(agent, 'models.json'),
        JSON.stringify({
            providers: {
                standin: {
                    baseUrl,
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
    const proc = Bun.spawn(['bun', MAIN, '--mode', 'rpc', '--session-dir', sessions], {
        cwd: join(dir, 'work'),
        env: {
            ...process.env,
            HOME: dir,
            SEDGE_HOME: join(dir, 'sedge'),
            SEDGE_CODING_AGENT_DIR: agent,
            PI_CODING_AGENT_DIR: agent,
            PI_OFFLINE: '1',
            SEDGE_NO_AUTOSTART: '1',
            SEDGE_SECRET_STORE: 'file',
            SEDGE_SHELL_INPUT: inApp ? '1' : '',
        },
        stdin: 'pipe',
        stdout: 'pipe',
        stderr: 'ignore',
    });
    cleanups.push(async () => {
        proc.kill();
        await proc.exited;
    });
    const send = (line: object) => {
        void proc.stdin.write(`${JSON.stringify(line)}\n`);
        void proc.stdin.flush();
    };
    const replies = new Map<string, (line: Line) => void>();
    const settled = Promise.withResolvers<void>();
    let dialog: string | undefined;
    void (async () => {
        let rest = '';
        const decoder = new TextDecoder();
        for await (const bytes of proc.stdout) {
            const lines = (rest + decoder.decode(bytes, { stream: true })).split('\n');
            rest = lines.pop() ?? '';
            for (const line of lines.filter(Boolean).map((l) => JSON.parse(l) as Line)) {
                if (line.type === 'response') replies.get(line.id ?? '')?.(line);
                if (line.type === 'agent_settled') settled.resolve();
                if (line.method === 'input' && readShellInputTitle(line.title ?? ''))
                    dialog = line.id;
                if (readShellInputStatus(line.statusKey ?? '') && line.statusText) {
                    const waiting = JSON.parse(line.statusText) as ShellWaiting;
                    const value = waiting.asking ? answer(waiting) : undefined;
                    if (value !== undefined)
                        send({ type: 'extension_ui_response', id: dialog, value });
                }
            }
        }
    })();
    let ids = 0;
    const request = (type: string, fields: object) =>
        new Promise<Line>((done) => {
            const id = `t${++ids}`;
            replies.set(id, done);
            send({ id, type, ...fields });
        });
    return {
        asked,
        bash: async (command: string) => (await request('bash', { command })).data!,
        say: async (message: string) => {
            await request('prompt', { message });
            await settled.promise;
        },
        session: async () => {
            const files = await readdir(sessions, { recursive: true });
            const texts = files
                .filter((f) => f.endsWith('.jsonl'))
                .map((f) => readFile(join(sessions, f), 'utf8'));
            return (await Promise.all(texts)).join('\n');
        },
    };
};

const PASSWORD = 'tr0ub4dor';
const ASK = 'read -s -p "Password: " p < /dev/tty 2> /dev/tty; echo; echo "got ${#p}"';

describe.skipIf(!hasTerminals)('a ! command', () => {
    it('gets the password typed in the app, which neither the model nor the chat does', async () => {
        const prompts: Array<ShellWaiting> = [];
        const s = await sedge(true, (waiting) => {
            prompts.push(waiting);
            return `${PASSWORD}\r`;
        });
        expect(await s.bash(ASK)).toMatchObject({ exitCode: 0, output: 'Password: \ngot 9\n' });
        expect(prompts).toEqual([{ hidden: true, asking: true, prompt: 'Password:' }]);
        await s.say('what did it print?');
        // The model read the command's output, so what it was sent is what to look through.
        expect(s.asked.join('\n')).toContain('got 9');
        expect(s.asked.join('\n')).not.toContain(PASSWORD);
        const session = await s.session();
        expect(session).toContain('got 9');
        expect(session).not.toContain(PASSWORD);
    }, 60_000);

    it('reads nothing where nobody could type: it ends instead of waiting for ever', async () => {
        const s = await sedge(false, () => undefined);
        expect(await s.bash('cat; echo end')).toMatchObject({ exitCode: 0, output: 'end\n' });
    }, 60_000);
});
