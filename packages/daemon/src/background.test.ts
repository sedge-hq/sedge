import { isProcessAlive } from '@sedge-hq/core';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { check, files, type Job, launch, report } from './background';

const job = (dir: string, pid: number, deadline = Date.now() + 60_000): Job => ({
    id: 'abc12345',
    thread: 'main',
    command: 'the command',
    label: '"tests" (abc12345)',
    cwd: tmpdir(),
    untrusted: false,
    dir,
    pid,
    startedAt: Date.now(),
    deadline,
    timeout: '1m',
});

/** Checks until it ends. */
const ended = async (j: Job) => {
    for (let i = 0; i < 300; i++) {
        const result = await check(j);
        if (result) return result;
        await Bun.sleep(50);
    }
    throw new Error('It never ended.');
};

describe.skipIf(process.platform === 'win32')('a background command', () => {
    it('says how it ended, with the end of its output, and keeps all of it in a file', async () => {
        const dir = join(await mkdtemp(join(tmpdir(), 'sedge-bg-')), 'job');
        const pid = launch({
            argv: ['/bin/sh', '-c', 'for i in 1 2 3; do echo line $i; done; echo oops >&2; exit 3'],
            command: '',
            cwd: tmpdir(),
            dir,
        });
        const result = await ended(job(dir, pid));
        expect(result).toMatchObject({ code: 3, how: 'finished' });
        expect(result.tail).toContain('line 3');
        expect(result.tail).toContain('oops');
        expect(report(job(dir, pid), result)).toContain(`failed with exit code 3`);
        expect(await Bun.file(files(dir).log).text()).toContain('line 1');
    });

    it('keeps running after the process that started it is gone, and its result can be read later', async () => {
        const dir = join(await mkdtemp(join(tmpdir(), 'sedge-bg-')), 'job');
        // A stand-in for the daemon: it starts the command, prints its pid and exits at once.
        const launcher = Bun.spawnSync(
            [
                process.execPath,
                '-e',
                `const { launch } = await import(${JSON.stringify(join(import.meta.dirname, 'background.ts'))}); console.log(launch({ argv: ['/bin/sh', '-c', 'sleep 1; echo built; exit 0'], command: '', cwd: ${JSON.stringify(tmpdir())}, dir: ${JSON.stringify(dir)} })); process.exit(0);`,
            ],
            { stdout: 'pipe', stderr: 'pipe' },
        );
        expect(launcher.exitCode).toBe(0);
        const pid = Number(launcher.stdout.toString().trim());
        expect(isProcessAlive(pid)).toBe(true);
        const result = await ended(job(dir, pid));
        expect(result).toMatchObject({ code: 0, how: 'finished', tail: 'built' });
    });

    it('stops the whole of a command at its timeout, and tells a lost one apart', async () => {
        const dir = join(await mkdtemp(join(tmpdir(), 'sedge-bg-')), 'job');
        // A child of the shell holds on: stopping only the shell would leave it running.
        const pid = launch({
            argv: ['/bin/sh', '-c', 'sleep 30 & wait'],
            command: '',
            cwd: tmpdir(),
            dir,
        });
        await Bun.sleep(200);
        const timedOut = await check(job(dir, pid, Date.now() - 1));
        expect(timedOut).toMatchObject({ how: 'timed-out', code: undefined });
        for (let i = 0; i < 100 && isProcessAlive(pid); i++) await Bun.sleep(20);
        expect(isProcessAlive(pid)).toBe(false);
        expect(
            Bun.spawnSync(['pgrep', '-g', String(pid)])
                .stdout.toString()
                .trim(),
        ).toBe('');

        const other = join(dir, '..', 'lost');
        const gone = launch({
            argv: ['/bin/sh', '-c', 'sleep 30'],
            command: '',
            cwd: tmpdir(),
            dir: other,
        });
        process.kill(-gone, 'SIGKILL');
        for (let i = 0; i < 100 && isProcessAlive(gone); i++) await Bun.sleep(20);
        expect(await check(job(other, gone))).toMatchObject({ how: 'lost' });
    });
});
