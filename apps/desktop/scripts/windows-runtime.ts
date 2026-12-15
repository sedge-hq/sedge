import { copyFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

// A Windows build machine already has these installed, so running the packaged app there
// doesn't catch the loader error on a fresh PC. Use only the redistributable release CRT
// shipped with the build tools. Keep the two DLLs alongside Sedge.exe through updates.
export const runtimeFiles = ['vcruntime140.dll', 'vcruntime140_1.dll'] as const;

async function redistRoot() {
    const vswhere = join(
        process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)',
        'Microsoft Visual Studio',
        'Installer',
        'vswhere.exe',
    );
    const result = Bun.spawnSync([
        vswhere,
        '-latest',
        '-products',
        '*',
        '-requires',
        'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
        '-property',
        'installationPath',
        '-utf8',
    ]);
    const vs = result.stdout.toString().trim();
    if (result.exitCode !== 0 || !vs)
        throw new Error('Cannot find the Visual Studio C++ build tools.');
    return join(vs, 'VC', 'Redist', 'MSVC');
}

export async function bundleRuntime(dest: string, arch: string, redist?: string) {
    if (arch !== 'x64' && arch !== 'arm64') throw new Error('Unknown Windows architecture ' + arch);
    const root = redist ?? (await redistRoot());
    const versions = (await readdir(root))
        .filter((v) => /^\d+(\.\d+)+$/.test(v))
        .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
    for (const version of versions) {
        const base = join(root, version, arch);
        const folders = await readdir(base).catch(() => []);
        for (const name of folders.filter((f) => /^Microsoft\.VC\d+\.CRT$/i.test(f))) {
            const source = join(base, name);
            const files = await readdir(source);
            if (!runtimeFiles.every((dll) => files.some((file) => file.toLowerCase() === dll)))
                continue;
            for (const dll of runtimeFiles)
                await copyFile(
                    join(
                        source,
                        files.find((file) => file.toLowerCase() === dll)!,
                    ),
                    join(dest, dll),
                );
            return;
        }
    }
    throw new Error(
        'Missing ' +
            arch +
            ' Visual C++ redistributable DLLs in ' +
            root +
            '. Install the C++ runtime libraries in Visual Studio Installer.',
    );
}
