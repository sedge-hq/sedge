import { mkdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { daemonFor } from './client';
import { testFolder } from './test-folder';

it('reports a new startup failure promptly on stderr without a stack or a previous error', async () => {
    const home = await testFolder('start');
    const logs = join(home, 'logs');
    await mkdir(logs);
    await writeFile(join(logs, 'daemon.log'), '[01:30:00.000] ERROR (#1): ENOSPC\n');
    await writeFile(join(home, 'config.json'), '{invalid');
    const proc = Bun.spawn(['bun', join(import.meta.dirname, 'main.ts'), 'start'], {
        env: {
            ...process.env,
            HOME: home,
            SEDGE_HOME: home,
            SEDGE_INSTALLED_BY: '',
            SEDGE_NO_UPDATE: '1',
            NO_COLOR: '1',
        },
        stdout: 'pipe',
        stderr: 'pipe',
    });
    const timer = setTimeout(() => proc.kill(), 25_000);
    try {
        const [code, stdout, stderr] = await Promise.all([
            proc.exited,
            new Response(proc.stdout).text(),
            new Response(proc.stderr).text(),
        ]);
        expect(code).toBe(1);
        expect(stdout).toBe('');
        expect(stderr.trim()).toMatch(/^sedge: Invalid JSON\..*config\.json.*daemon\.log\.$/);
        // A new desktop chat must still have a working directory on the first launch.
        expect((await stat(join(home, 'workspace'))).isDirectory()).toBe(true);
    } finally {
        clearTimeout(timer);
    }
}, 30_000);

describe('the daemon that already runs', () => {
    const mine = { version: '0.17.8', protocol: 'a' };
    const running = (version: string, protocol: string | undefined) =>
        daemonFor(mine, { version, protocol }, false);

    it('is replaced when it is older, with the same protocol or another', () => {
        expect(running('0.17.7', 'a')).toBe('replace');
        expect(running('0.9.0', undefined)).toBe('replace');
    });

    it('is left alone when it is newer: an old sedge never takes the place of a new one', () => {
        expect(running('0.17.10', 'a')).toBe('use');
        expect(running('0.17.10', 'b')).toBe('too new');
    });

    it('is used when it is the same', () => {
        expect(running('0.17.8', 'a')).toBe('use');
    });

    it('from source, is replaced when the protocol changed', () => {
        const dev = { version: '0.0.0-dev', protocol: 'b' };
        expect(daemonFor(dev, { ...dev, protocol: 'a' }, true)).toBe('replace');
        expect(daemonFor(dev, dev, true)).toBe('use');
    });
});
