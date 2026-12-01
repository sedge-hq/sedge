import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Runs the CLI as a user would, in a home of its own, and returns what it printed. */
const sedge = async (...args: Array<string>) => {
    const home = await mkdtemp(join(tmpdir(), 'sedge-help-'));
    const proc = Bun.spawn(['bun', join(import.meta.dirname, 'main.ts'), ...args], {
        env: { ...process.env, SEDGE_HOME: home, NO_COLOR: '1' },
        stdout: 'pipe',
        stderr: 'pipe',
    });
    const timer = setTimeout(() => proc.kill(), 20_000);
    const [out, err, code] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
    ]);
    clearTimeout(timer);
    return { out: out + err, code };
};

describe('help', () => {
    it('lists every command, and how to get each one’s help', async () => {
        const { out } = await sedge('--help');
        for (const command of [
            'dash',
            'start',
            'stop',
            'update',
            'doctor',
            'install',
            'uninstall',
            'pi',
            'completions',
        ])
            expect(out).toContain(`sedge ${command}`);
        expect(out).toContain('sedge <command> --help');
    });

    it('is there for the dashboard too, instead of opening it', async () => {
        const { out, code } = await sedge('dash', '--help');
        expect(code).toBe(0);
        expect(out).toContain('sedge dash [flags] [<tab>] [<agent>]');
        expect(out).toContain('The tab to open on');
    }, 30_000);
});

describe('completions', () => {
    it('cover the commands, the dashboard’s tabs and the TUI’s flags', async () => {
        const { out, code } = await sedge('completions', 'zsh');
        expect(code).toBe(0);
        expect(out.startsWith('#compdef sedge')).toBe(true);
        for (const word of ['dash', 'doctor', 'install', 'inbox', 'logs', '--model', '--print'])
            expect(out).toContain(word);
    }, 30_000);

    it('come for bash and fish as well', async () => {
        expect((await sedge('completions', 'bash')).out).toContain('complete');
        expect((await sedge('--completions', 'fish')).out).toContain('complete -c sedge');
    }, 30_000);
});
