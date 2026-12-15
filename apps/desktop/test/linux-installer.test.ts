import { execFileSync } from 'node:child_process';
import {
    chmodSync,
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

test.runIf(process.platform === 'linux')(
    'a partial Linux upgrade keeps the original app and uninstall keeps the workspace',
    () => {
        const home = mkdtempSync(join(tmpdir(), 'sedge-linux-'));
        const data = join(home, 'data with spaces');
        const target = join(home, 'opt/sedge-desktop');
        const entry = join(data, 'applications/sh.sedge.desktop.desktop');
        const release = join(home, 'release');
        const installer = join(release, 'install.sh');
        const install = (...args: string[]) =>
            execFileSync('/bin/sh', [installer, ...args], {
                env: { HOME: home, XDG_DATA_HOME: data, PATH: '/usr/bin:/bin' },
                stdio: 'pipe',
            });
        try {
            mkdirSync(join(home, '.sedge'));
            writeFileSync(join(home, '.sedge', 'example'), 'kept');
            mkdirSync(release);
            cpSync(join(import.meta.dirname, '../installer/install-linux.sh'), installer);
            for (const folder of ['nsh', 'sedge']) mkdirSync(join(release, folder));
            for (const file of [
                'Sedge',
                'sedge.png',
                'sh.sedge.desktop.desktop',
                'sh.sedge.desktop.metainfo.xml',
                'sh.sedge.desktop.png',
            ])
                writeFileSync(join(release, file), 'first');
            chmodSync(join(release, 'Sedge'), 0o755);
            install();
            expect(readFileSync(entry, 'utf8')).toContain(`Exec="${target}/Sedge"`);
            writeFileSync(join(release, 'Sedge'), 'second');
            const link = join(release, 'nsh', 'bad');
            symlinkSync(join(home, '.sedge'), link);
            expect(() => install()).toThrow();
            expect(readFileSync(join(target, 'Sedge'), 'utf8')).toBe('first');
            rmSync(link);
            install();
            expect(readFileSync(join(target, 'Sedge'), 'utf8')).toBe('second');
            install('--uninstall');
            expect(existsSync(target)).toBe(false);
            expect(existsSync(entry)).toBe(false);
            expect(readFileSync(join(home, '.sedge', 'example'), 'utf8')).toBe('kept');
        } finally {
            rmSync(home, { recursive: true });
        }
    },
);
