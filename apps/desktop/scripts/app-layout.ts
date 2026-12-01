// Where the app is in what package.ts ships, as `nsh package` lays it out (checked against CI's
// artifacts):
//
//   macOS    <name>.app.zip  →  Sedge.app/Contents/MacOS/<executable>
//   Linux    <name>.tar.gz   →  Sedge/Sedge (beside nsh/, sedge/, install.sh)
//   Windows  <name>.zip      →  Sedge.exe (beside nsh\ and sedge\), no folder around it
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

type Platform = NodeJS.Platform;

/** The archive to unpack from package.ts's output folder: the one a user downloads and runs. */
export function archiveIn(files: string[], platform: Platform): string | undefined {
    const shipped = files.filter((f) => !f.endsWith('.sha256'));
    if (platform === 'darwin') return shipped.find((f) => f.endsWith('.app.zip'));
    if (platform === 'win32')
        return shipped.find((f) => f.endsWith('.zip') && !f.endsWith('-setup.zip'));
    return shipped.find((f) => f.endsWith('.tar.gz'));
}

const isExecutable = (path: string) => (statSync(path).mode & 0o111) !== 0;

/** The program to start in an unpacked app (the folder the archive was unpacked into). */
export function executableIn(dir: string, platform: Platform): string {
    const entries = readdirSync(dir, { withFileTypes: true });
    if (platform === 'darwin') {
        const app = entries.find((e) => e.isDirectory() && e.name.endsWith('.app'));
        if (!app) throw new Error(`no .app in ${dir}`);
        const macos = join(dir, app.name, 'Contents', 'MacOS');
        const exe = readdirSync(macos).find((f) => isExecutable(join(macos, f)));
        if (!exe) throw new Error(`no executable in ${macos}`);
        return join(macos, exe);
    }
    if (platform === 'win32') {
        const exe = entries.find((e) => e.isFile() && e.name.toLowerCase().endsWith('.exe'));
        if (exe) return join(dir, exe.name);
        // The same, one folder down (an archive that keeps its folder).
        for (const e of entries.filter(
            (e) => e.isDirectory() && e.name !== 'nsh' && e.name !== 'sedge',
        ))
            try {
                return executableIn(join(dir, e.name), platform);
            } catch {
                // Not this one.
            }
        throw new Error(`no .exe in ${dir}`);
    }
    // Linux: the folder the tarball holds, and in it the executable named as the folder.
    const folder = entries.find((e) => e.isDirectory() && e.name !== 'nsh' && e.name !== 'sedge');
    const inside = folder ? join(dir, folder.name) : dir;
    const files = readdirSync(inside, { withFileTypes: true }).filter(
        (e) => e.isFile() && isExecutable(join(inside, e.name)) && !e.name.endsWith('.sh'),
    );
    const exe = files.find((e) => e.name === folder?.name) ?? files[0];
    if (!exe) throw new Error(`no executable in ${inside}`);
    return join(inside, exe.name);
}
