// Where the app is in what package.ts ships, as `nsh package` lays it out (checked against CI's
// artifacts and a local macOS package):
//
//   macOS    <name>.app.zip  →  Sedge.app/Contents/MacOS/Sedge
//   Linux    <name>.tar.gz   →  Sedge/Sedge (beside nsh/, sedge/, install.sh)
//   Windows  <name>.zip      →  Sedge\Sedge.exe (beside nsh\ and sedge\): one folder, as the
//                                app's updater takes it (older releases had no folder around it)
//
// The program is found by those names, never by permission bits, so the lookup gives the same
// answer for any target on any host (Windows has no exec bit).
import { existsSync, readdirSync } from 'node:fs';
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

/** The app's folders in `dir`: not the ones `nsh package` and package.ts put beside the program. */
const appFolders = (dir: string) =>
    readdirSync(dir, { withFileTypes: true }).filter(
        (e) => e.isDirectory() && e.name !== 'nsh' && e.name !== 'sedge',
    );

/** The program to start in an unpacked app (the folder the archive was unpacked into). */
export function executableIn(dir: string, platform: Platform): string {
    if (platform === 'darwin') {
        // Sedge.app/Contents/MacOS/Sedge: the program has the bundle's name.
        const app = appFolders(dir).find((e) => e.name.endsWith('.app'));
        if (!app) throw new Error(`no .app in ${dir}`);
        const exe = join(dir, app.name, 'Contents', 'MacOS', app.name.slice(0, -'.app'.length));
        if (!existsSync(exe)) throw new Error(`no ${exe}`);
        return exe;
    }
    if (platform === 'win32') {
        const exe = readdirSync(dir, { withFileTypes: true }).find(
            (e) => e.isFile() && e.name.toLowerCase().endsWith('.exe'),
        );
        if (exe) return join(dir, exe.name);
        // The same, one folder down (an archive that keeps its folder).
        for (const e of appFolders(dir))
            try {
                return executableIn(join(dir, e.name), platform);
            } catch {
                // Not this one.
            }
        throw new Error(`no .exe in ${dir}`);
    }
    // Linux: Sedge/Sedge, the program named as the folder the tarball holds.
    for (const e of appFolders(dir)) {
        const exe = join(dir, e.name, e.name);
        if (existsSync(exe)) return exe;
    }
    throw new Error(`no <folder>/<folder> program in ${dir}`);
}
