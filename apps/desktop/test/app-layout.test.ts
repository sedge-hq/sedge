import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { archiveIn, executableIn } from '../scripts/app-layout';

/**
 * A folder holding `files` (relative paths), all plain files with no exec bit: the lookup goes by
 * the layout's names, so it holds on a Windows host for every target.
 */
function tree(files: string[]) {
    const root = mkdtempSync(join(tmpdir(), 'sedge-layout-'));
    for (const f of files) {
        const path = join(root, f);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, '');
    }
    return root;
}

// As in CI's artifacts (run 46685690905 and 46680537395), the sedge folder cut short.
describe('finding the app in what package.ts ships', () => {
    it('picks the archive a user downloads', () => {
        const out = (name: string) => [name, `${name}.sha256`];
        expect(
            archiveIn(
                [
                    ...out('sedge-desktop-1.0.0-macos-universal.app.zip'),
                    ...out('sedge-desktop-1.0.0-macos-universal.dmg'),
                ],
                'darwin',
            ),
        ).toBe('sedge-desktop-1.0.0-macos-universal.app.zip');
        expect(
            archiveIn(
                [
                    ...out('sedge-desktop-1.0.0-windows-x64-setup.exe'),
                    ...out('sedge-desktop-1.0.0-windows-x64.zip'),
                ],
                'win32',
            ),
        ).toBe('sedge-desktop-1.0.0-windows-x64.zip');
        expect(archiveIn(out('sedge-desktop-1.0.0-linux-x64.tar.gz'), 'linux')).toBe(
            'sedge-desktop-1.0.0-linux-x64.tar.gz',
        );
    });

    it('finds Sedge in the Linux tarball’s folder, not its install script', () => {
        const root = tree([
            'Sedge/install.sh',
            'Sedge/Sedge',
            'Sedge/sedge.png',
            'Sedge/sh.sedge.desktop.desktop',
            'Sedge/nsh/bundle.nshc',
            // The real one has Sedge/sedge/ too, which a case-insensitive disk can't hold beside
            // Sedge/Sedge.
            'Sedge/other/tool',
        ]);
        expect(executableIn(root, 'linux')).toBe(join(root, 'Sedge', 'Sedge'));
    });

    it('finds Sedge.exe at the top of the Windows zip', () => {
        const root = tree(['Sedge.exe', 'nsh/bundle.nshc', 'nsh/icon.ico', 'sedge/sedge.exe']);
        expect(executableIn(root, 'win32')).toBe(join(root, 'Sedge.exe'));
    });

    it('finds the program inside the Mac app', () => {
        const root = tree([
            'Sedge.app/Contents/Info.plist',
            'Sedge.app/Contents/MacOS/Sedge',
            'Sedge.app/Contents/Resources/sedge/sedge',
        ]);
        expect(executableIn(root, 'darwin')).toBe(
            join(root, 'Sedge.app', 'Contents', 'MacOS', 'Sedge'),
        );
    });

    it('says what it looked for when the app isn’t there', () => {
        const root = tree(['nothing.txt']);
        expect(() => executableIn(root, 'darwin')).toThrow(/no \.app/);
        expect(() => executableIn(root, 'win32')).toThrow(/no \.exe/);
    });
});
