import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hasTerminals, isQuestion, runInTerminal, type Waiting } from './terminal-run';

/** Runs a bash script, answering each question in turn; gives what it printed and asked. */
const run = async (script: string, answers: Array<string> = [], signal?: AbortSignal) => {
    let output = '';
    const asked: Array<Waiting> = [];
    let type: (text: string) => void = () => undefined;
    const left = [...answers];
    const result = await runInTerminal({
        argv: ['/bin/bash', '-c', script],
        cwd: tmpdir(),
        env: process.env,
        signal,
        onData: (data) => (output += data.toString('utf8')),
        onStart: (typing) => (type = typing),
        onWaiting: (waiting) => {
            if (!waiting.asking) return;
            asked.push(waiting);
            const answer = left.shift();
            if (answer !== undefined) type(answer);
        },
    }).catch((error: Error) => ({ exitCode: error.message }));
    return { ...result, output: output.replaceAll('\r', ''), asked };
};
const until = async (check: () => Promise<boolean>) => {
    for (let i = 0; i < 300 && !(await check()); i++) await Bun.sleep(10);
};

describe('questions', () => {
    it('reads the usual prompts as ones, and a line still being written as not', () => {
        for (const line of [
            'Password:',
            'Continue? [Y/n] ',
            'Name? ',
            '>>> ',
            'package name: (app) ',
        ])
            expect(isQuestion(line), line).toBe(true);
        for (const line of ['', 'Downloading...', 'Compiling 12 files'])
            expect(isQuestion(line), line).toBe(false);
    });
});

describe.skipIf(!hasTerminals)('a command in a terminal', () => {
    it('answers what it asks, and shows it as a terminal does', async () => {
        const got = await run('read -p "Name? " n; echo "hi $n"; exit 3', ['ann\r']);
        expect(got.exitCode).toBe(3);
        expect(got.asked[0]).toMatchObject({ hidden: false, prompt: 'Name?' });
        expect(got.output).toBe('Name? ann\nhi ann\n');
    });

    // As sudo and ssh do: the question and the answer go through /dev/tty, with the echo off.
    it('takes a password through /dev/tty without it ever being in the output', async () => {
        const got = await run(
            'read -s -p "Password: " p < /dev/tty 2> /dev/tty; echo; echo "got ${#p}"',
            ['tr0ub4dor\r'],
        );
        expect(got.asked[0]).toMatchObject({ hidden: true, prompt: 'Password:' });
        expect(got.output).toBe('Password: \ngot 9\n');
    });

    it('lets a command that reads to the end of its input end', async () => {
        let type: (text: string) => void = () => undefined;
        let output = '';
        const done = runInTerminal({
            argv: ['/bin/bash', '-c', 'cat; echo end'],
            cwd: tmpdir(),
            env: process.env,
            onData: (data) => (output += data.toString('utf8')),
            onStart: (typing) => (type = typing),
        });
        type('one\r');
        await until(async () => output.includes('one\r\none\n'));
        type('\x04');
        expect((await done).exitCode).toBe(0);
        expect(output.replaceAll('\r', '')).toContain('one\none\n');
        expect(output).toMatch(/end\n$/);
    });

    it('prints to a pipe, so commands print as they do without a terminal', async () => {
        const got = await run('[ -t 0 ] && echo in; [ -t 1 ] || echo out; [ -t 2 ] || echo err');
        expect(got.output).toBe('in\nout\nerr\n');
    });

    it('keeps all of a long output', async () => {
        const got = await run('seq 1 50000');
        expect(got.output.split('\n').length).toBe(50001);
        expect(got.output).toMatch(/\n50000\n$/);
    });

    it('stops what waits for an answer, and what it started', async () => {
        const stop = new AbortController();
        const dir = await mkdtemp(join(tmpdir(), 'sedge-terminal-'));
        const done = run(
            // In the background of a script, so ^C alone doesn't end it.
            `sleep 30 & echo $! > ${dir}/pid; read -p "Name? " n; wait`,
            [],
            stop.signal,
        );
        await until(async () => (await readFile(`${dir}/pid`, 'utf8').catch(() => '')) !== '');
        stop.abort();
        expect((await done).exitCode).toBe('aborted');
        const pid = Number(await readFile(`${dir}/pid`, 'utf8'));
        expect(pid).toBeGreaterThan(1);
        const alive = () => {
            try {
                return process.kill(pid, 0);
            } catch {
                return false;
            }
        };
        await until(async () => !alive());
        expect(alive()).toBe(false);
    });

    it('leaves what it put in the background running, without waiting for it', async () => {
        const dir = await mkdtemp(join(tmpdir(), 'sedge-terminal-'));
        const started = performance.now();
        const got = await run(`(sleep 1; echo still > ${dir}/out) & echo started`);
        expect(got.output).toBe('started\n');
        expect(performance.now() - started).toBeLessThan(900);
        await until(async () => (await readFile(`${dir}/out`, 'utf8').catch(() => '')) !== '');
        expect(await readFile(`${dir}/out`, 'utf8')).toBe('still\n');
    });
});
