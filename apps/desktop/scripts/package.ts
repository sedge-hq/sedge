/**
 * Builds the desktop app for release on this machine's OS, with the `sedge` binary inside it, and
 * names the result for the GitHub release:
 *
 *   bun scripts/package.ts --sedge <dir> [--arch arm64|x64|universal] [--out dist]
 *
 * `--sedge` is the folder scripts/build.ts makes for this platform (`dist/npm/sedge-<os>-<cpu>/bin`:
 * the binary and pi's assets beside it). macOS: a universal build takes two such folders,
 * `--sedge <arm64 dir> --sedge-x64 <x64 dir>`, joined with lipo. Output:
 *
 *   macOS    sedge-desktop-<version>-macos-<arch>.dmg (and .zip of the .app), signed and notarized
 *            when APPLE_SIGNING_IDENTITY and the App Store Connect key are set (scripts/macos-sign.ts)
 *   Linux    sedge-desktop-<version>-linux-<arch>.tar.gz (no AppImage yet)
 *   Windows  sedge-desktop-<version>-windows-<arch>.zip
 */
import { cp, mkdir, readdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { notarize, signing } from '../../../scripts/macos-sign';

const here = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const flag = (name: string) => {
    const at = args.indexOf(`--${name}`);
    return at >= 0 ? args[at + 1] : undefined;
};
const sedgeDir = flag('sedge');
if (!sedgeDir) throw new Error('--sedge <dir with the sedge binary> is required');
const out = resolve(flag('out') ?? join(here, 'out'));
const os =
    process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : 'linux';
const arch = flag('arch') ?? (process.arch === 'arm64' ? 'arm64' : 'x64');
const version = ((await Bun.file(join(here, '../cli/package.json')).json()) as { version: string })
    .version;
const name = `sedge-desktop-${version}-${os}-${arch}`;

const sh = async (cmd: Array<string>, cwd = here) => {
    console.log(`$ ${cmd.join(' ')}`);
    const proc = Bun.spawn(cmd, { cwd, stdout: 'inherit', stderr: 'inherit' });
    if ((await proc.exited) !== 0) throw new Error(`${cmd[0]} failed`);
};

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await sh(['bun', 'scripts/configure.ts', 'release', '--version', version]);
// A release never carries the dev build's command file, throwaway paths or DEV badge.
const { BUILD } = (await import(join(here, 'src', 'build.gen.ts'))) as { BUILD: { dev: boolean } };
if (BUILD.dev)
    throw new Error('src/build.gen.ts is a dev build; a release must be configured with dev off.');
const nsh = process.env.NSH ?? 'nsh';
const build = join(out, 'build');
await sh([
    nsh,
    'package',
    '.',
    '--target',
    os,
    '-o',
    build,
    ...(os === 'macos' ? ['--arch', arch === 'x64' ? 'x86_64' : arch] : []),
]);

/** Puts the sedge folder where config.ts looks for it. */
const bundleSedge = async (dest: string) => {
    await rm(dest, { recursive: true, force: true });
    await mkdir(dest, { recursive: true });
    await cp(sedgeDir, dest, { recursive: true });
    const x64 = flag('sedge-x64');
    if (os === 'macos' && arch === 'universal' && x64) {
        // One binary for both: the two Bun builds joined.
        await sh([
            'lipo',
            '-create',
            join(sedgeDir, 'sedge'),
            join(x64, 'sedge'),
            '-output',
            join(dest, 'sedge'),
        ]);
    }
};

if (os === 'macos') {
    const app = join(build, 'Sedge.app');
    await bundleSedge(join(app, 'Contents', 'Resources', 'sedge'));
    const sign = signing();
    if (sign) {
        // The sedge inside is signed already (scripts/build.ts) unless lipo just made it, so sign it
        // again either way, then the app around it; no --deep.
        const { sign: signBinary } = await import('../../../scripts/macos-sign');
        await signBinary(join(app, 'Contents', 'Resources', 'sedge', 'sedge'), sign.identity);
        await sh([
            'codesign',
            '--force',
            '--sign',
            sign.identity,
            '--options',
            'runtime',
            '--timestamp',
            app,
        ]);
        await sh(['codesign', '--verify', '--strict', '--verbose=2', app]);
    } else {
        console.log('Not signing: APPLE_SIGNING_IDENTITY is not set (an ad hoc signature stays).');
        await sh(['codesign', '--force', '--sign', '-', app]);
    }
    const dmg = join(out, `${name}.dmg`);
    await sh([
        'hdiutil',
        'create',
        '-volname',
        'Sedge',
        '-srcfolder',
        app,
        '-ov',
        '-format',
        'UDZO',
        dmg,
    ]);
    if (sign?.notary) {
        await notarize(dmg, sign.notary);
        await sh(['xcrun', 'stapler', 'staple', dmg]);
    }
    await sh(['ditto', '-c', '-k', '--keepParent', app, join(out, `${name}.app.zip`)]);
} else {
    // Linux and Windows: a folder with the runner and the bundle; sedge goes in a folder beside it.
    const entries = await readdir(build, { withFileTypes: true });
    const folder = entries.find((e) => e.isDirectory());
    if (!folder) throw new Error(`nsh package made no folder in ${build}`);
    const dir = join(build, folder.name);
    await bundleSedge(join(dir, 'sedge'));
    if (os === 'windows') {
        await sh([
            'powershell',
            '-NoProfile',
            '-Command',
            `Compress-Archive -Path '${dir}\\*' -DestinationPath '${join(out, `${name}.zip`)}' -Force`,
        ]);
    } else {
        await sh(['tar', '-czf', join(out, `${name}.tar.gz`), '-C', build, folder.name]);
    }
}
await rm(build, { recursive: true, force: true });
// Each archive's SHA-256 beside it (`<asset>.sha256`, as `shasum -a 256 -c` reads it): the jobs
// run per platform, so each writes its own. The app's updater checks the signed manifest instead.
for (const file of await readdir(out)) {
    if (file.endsWith('.sha256')) continue;
    const hash = new Bun.CryptoHasher('sha256')
        .update(await Bun.file(join(out, file)).arrayBuffer())
        .digest('hex');
    await Bun.write(join(out, `${file}.sha256`), `${hash}  ${file}\n`);
}
console.log(`\n${(await readdir(out)).map((f) => join(out, f)).join('\n')}`);
