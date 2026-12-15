/**
 * Builds the desktop app for release on this machine's OS, with the `sedge` binary inside it, and
 * names the result for the GitHub release:
 *
 *   bun scripts/package.ts --sedge <dir> [--arch arm64|x64|universal] [--out dist] [--smoke]
 *   bun scripts/package.ts --dev [--sedge <dir>] [--home <dir>] [--smoke]   packaged for testing
 *   bun scripts/package.ts --compile-only [--arch …]   only the native program, for what comes after
 *
 * `--sedge` is the folder scripts/build.ts makes for this platform (`dist/npm/sedge-<os>-<cpu>/bin`:
 * the binary and pi's assets beside it). macOS: a universal build takes two such folders,
 * `--sedge <arm64 dir> --sedge-x64 <x64 dir>`, joined with lipo. Output:
 *
 *   macOS    sedge-desktop-<version>-macos-<arch>.dmg (and .zip of the .app), signed and notarized
 *            when APPLE_SIGNING_IDENTITY and the App Store Connect key are set (scripts/macos-sign.ts)
 *   Linux    sedge-desktop-<version>-linux-<arch>.tar.gz (no AppImage yet)
 *   Windows  sedge-desktop-<version>-windows-<arch>.zip, and -setup.exe with Inno Setup (ISCC)
 */
import { bundleRuntime } from './windows-runtime';
import { windowsSigning } from '../../../scripts/windows-sign';
import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { HELPER, HELPER_PROGRAM, signAdHoc } from '../../../scripts/helper';
import { notarize, signing } from '../../../scripts/macos-sign';

const here = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const flag = (name: string) => {
    const at = args.indexOf(`--${name}`);
    return at >= 0 ? args[at + 1] : undefined;
};
// `--dev`: a throwaway home, its own app id and a CLI from source or `--sedge`, packaged
// as a release would be but unsigned, with no disk image or installer, to try the real package
// on this machine. `--smoke`: then start it with scripts/smoke.ts, as CI does. `--compile-only`: stop
// once the app's native program is compiled, which is most of the work; the next run finds it
// (.github/actions/compile-desktop).
const dev = args.includes('--dev');
const smoke = args.includes('--smoke');
const compileOnly = args.includes('--compile-only');
const sedgeDir = flag('sedge');
if (!sedgeDir && !dev && !compileOnly)
    throw new Error('--sedge <dir with the sedge binary> is required');
const out = resolve(flag('out') ?? join(here, 'out'));
const os =
    process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : 'linux';
const arch = flag('arch') ?? (process.arch === 'arm64' ? 'arm64' : 'x64');
const version = ((await Bun.file(join(here, '../cli/package.json')).json()) as { version: string })
    .version;
const name = `sedge-desktop-${version}${dev ? '-dev' : ''}-${os}-${arch}`;

const sh = async (cmd: Array<string>, cwd = here) => {
    console.log(`$ ${cmd.join(' ')}`);
    const proc = Bun.spawn(cmd, { cwd, stdout: 'inherit', stderr: 'inherit' });
    if ((await proc.exited) !== 0) throw new Error(`${cmd[0]} failed`);
};

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const devHome = flag('home');
await sh([
    'bun',
    'scripts/configure.ts',
    dev ? 'dev' : 'release',
    '--version',
    version,
    ...(dev && sedgeDir ? ['--bundled'] : []),
    ...(dev && devHome ? ['--home', resolve(devHome)] : []),
]);
// A release never carries the dev build's command file, throwaway paths or DEV badge.
const { BUILD } = (await import(join(here, 'src', 'build.gen.ts'))) as { BUILD: { dev: boolean } };
if (BUILD.dev !== dev)
    throw new Error(
        dev
            ? 'src/build.gen.ts is not a dev build.'
            : 'src/build.gen.ts is a dev build; a release must be configured with dev off.',
    );
// On macOS Ghostty draws the terminal: its library must be built (scripts/ghostty.ts) before the app's
// program is compiled, for every architecture the app is for, or the app would quietly draw it with
// ghostty-web instead.
const ghostty = join(here, 'ext', 'sedge-native', 'ghostty');
if (os === 'macos') {
    const lib = join(ghostty, 'lib', 'libghostty-internal.a');
    const fix = `bun scripts/ghostty.ts${arch === 'universal' ? ' --arch universal' : ''}`;
    if (!existsSync(lib)) throw new Error(`Ghostty isn't built: run \`${fix}\` first`);
    const has = (await new Response(Bun.spawn(['lipo', '-archs', lib]).stdout).text()).split(/\s+/);
    const wants = arch === 'universal' ? ['arm64', 'x86_64'] : [arch === 'x64' ? 'x86_64' : arch];
    for (const a of wants)
        if (!has.includes(a)) throw new Error(`Ghostty is built without ${a}: run \`${fix}\``);
}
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
if (compileOnly) {
    await rm(out, { recursive: true, force: true });
    process.exit(0);
}

/**
 * The .dmg as an installer window: the app on the left, an Applications link on the right to drag
 * it onto, over the background scripts/dmg-background.ts draws (1× and 2× in one TIFF, sharp on
 * Retina), 660×400 with 128-point icons and no toolbar, sidebar or status bar, the app's icon on the
 * volume. dmgbuild writes the window's layout itself instead of driving Finder, which CI can't.
 */
async function buildDmg(app: string, dmg: string) {
    const venv = join(here, '.nsh', 'dmgbuild');
    if (!(await Bun.file(join(venv, 'bin', 'dmgbuild')).exists())) {
        await sh(['python3', '-m', 'venv', venv]);
        await sh([
            join(venv, 'bin', 'pip'),
            'install',
            '--quiet',
            '--require-hashes',
            '-r',
            join(here, 'scripts', 'dmgbuild-requirements.txt'),
        ]);
    }
    const work = join(build, 'dmg');
    await mkdir(work, { recursive: true });
    const background = join(work, 'background.tiff');
    await sh([
        'tiffutil',
        '-cathidpicheck',
        join(here, 'assets', 'dmg', 'background.png'),
        join(here, 'assets', 'dmg', 'background@2x.png'),
        '-out',
        background,
    ]);
    const settings = join(work, 'settings.py');
    await Bun.write(
        settings,
        [
            "app = defines['app']",
            'files = [app]',
            "symlinks = {'Applications': '/Applications'}",
            "icon = defines['icon']",
            "background = defines['background']",
            "format = 'UDZO'",
            'window_rect = ((200, 120), (660, 400))',
            "default_view = 'icon-view'",
            'show_toolbar = False',
            'show_sidebar = False',
            'show_status_bar = False',
            'show_tab_view = False',
            'show_pathbar = False',
            'icon_size = 128',
            'text_size = 13',
            "icon_locations = {'Sedge.app': (170, 190), 'Applications': (490, 190)}",
            "hide_extensions = ['Sedge.app']",
            '',
        ].join('\n'),
    );
    await sh([
        join(venv, 'bin', 'dmgbuild'),
        '-s',
        settings,
        '-D',
        `app=${app}`,
        '-D',
        `icon=${join(app, 'Contents', 'Resources', 'AppIcon.icns')}`,
        '-D',
        `background=${background}`,
        'Sedge',
        dmg,
    ]);
}

/** Puts the sedge folder where config.ts looks for it. */
const bundleSedge = async (dest: string) => {
    // Without a supplied binary a dev build uses this checkout.
    if (!sedgeDir) return;
    await rm(dest, { recursive: true, force: true });
    await mkdir(dest, { recursive: true });
    await cp(sedgeDir, dest, { recursive: true });
    const x64 = flag('sedge-x64');
    if (os === 'macos' && arch === 'universal' && x64) {
        // All of the programs inside a universal app must run on Intel too. Older
        // development bundles can lack the optional helpers.
        for (const exe of ['sedge', 'agent-browser', 'search-tools/fd', 'search-tools/rg']) {
            if (exe !== 'sedge' && !existsSync(join(sedgeDir, exe))) continue;
            await sh([
                'lipo',
                '-create',
                join(sedgeDir, exe),
                join(x64, exe),
                '-output',
                join(dest, exe),
            ]);
        }
    }
};

if (os === 'macos') {
    const app = join(build, 'Sedge.app');
    await bundleSedge(join(app, 'Contents', 'Resources', 'sedge'));
    // What Ghostty reads as it runs: its shell integration (Resources/ghostty, which the native
    // module points it at) and its terminfo beside that, where Ghostty looks for it.
    for (const dir of ['ghostty', 'terminfo'])
        await cp(join(ghostty, 'share', dir), join(app, 'Contents', 'Resources', dir), {
            recursive: true,
        });
    const sign = dev ? null : signing();
    // sedge's helper also goes beside the app's own program, signed as the app: the notifications it
    // shows while the app is closed are then the app's (packages/daemon/src/helper.ts).
    const helper = join(app, HELPER_PROGRAM);
    const shipped = join(app, 'Contents', 'Resources', 'sedge', HELPER, HELPER_PROGRAM);
    const hasHelper = existsSync(shipped);
    if (hasHelper) await cp(shipped, helper);
    const { id } = (await Bun.file(join(here, 'nsh.json')).json()) as { id: string };
    // In order: the sedge inside and the helper, then the app around it (no --deep), then the app notarized and
    // stapled, then the disk image around it, signed, notarized and stapled too.
    if (sign) {
        // The sedge inside is signed already (scripts/build.ts) unless lipo just made it, so sign it
        // again either way.
        const { sign: signBinary } = await import('../../../scripts/macos-sign');
        await signBinary(join(app, 'Contents', 'Resources', 'sedge', 'sedge'), sign.identity);
        if (arch === 'universal') {
            for (const exe of ['agent-browser', 'search-tools/fd', 'search-tools/rg']) {
                const file = join(app, 'Contents', 'Resources', 'sedge', exe);
                if (existsSync(file))
                    await signBinary(file, sign.identity, {
                        identifier: `sh.sedge.${exe.split('/').at(-1)}`,
                        jit: false,
                    });
            }
        }
        if (hasHelper) await signBinary(helper, sign.identity, { identifier: id, jit: false });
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
        if (sign.notary) {
            await notarize(app, sign.notary);
            await sh(['xcrun', 'stapler', 'staple', app]);
        }
    } else {
        console.log('Not signing: APPLE_SIGNING_IDENTITY is not set (an ad hoc signature stays).');
        if (hasHelper) await signAdHoc(helper, id);
        await sh(['codesign', '--force', '--sign', '-', app]);
    }
    await sh(['ditto', '-c', '-k', '--keepParent', app, join(out, `${name}.app.zip`)]);
    const dmg = join(out, `${name}.dmg`);
    if (!dev) await buildDmg(app, dmg);
    if (sign) {
        await sh(['codesign', '--force', '--sign', sign.identity, '--timestamp', dmg]);
        if (sign.notary) {
            await notarize(dmg, sign.notary);
            await sh(['xcrun', 'stapler', 'staple', dmg]);
        }
    }
} else {
    // Linux and Windows: a folder with the runner and the bundle; sedge goes in a folder beside it.
    const entries = await readdir(build, { withFileTypes: true });
    const folder = entries.find((e) => e.isDirectory());
    if (!folder) throw new Error(`nsh package made no folder in ${build}`);
    const dir = join(build, folder.name);
    await bundleSedge(join(dir, 'sedge'));
    if (os === 'windows') {
        await bundleRuntime(dir, arch);
        const signer = dev ? undefined : windowsSigning();
        if (signer) {
            if (!process.env.ISCC)
                throw new Error('Install Inno Setup before building a signed release.');
            // The shipped CLI is the Windows job's signed release. Do not sign other vendors' tools.
            await signer.verify(join(dir, 'sedge', 'sedge.exe'));
            await signer.sign(join(dir, 'Sedge.exe'));
        }
        // The folder itself, not what's in it: the app's updater takes an archive that holds one
        // folder, the app, and refuses one with Sedge.exe at the top.
        await sh([
            'powershell',
            '-NoProfile',
            '-Command',
            `Compress-Archive -Path '${dir}' -DestinationPath '${join(out, `${name}.zip`)}' -Force`,
        ]);
        // The installer beside the zip (the zip stays the portable download and the updater's),
        // when Inno Setup's compiler is here: ISCC names it, as the release job sets it.
        const iscc = dev ? undefined : process.env.ISCC;
        if (iscc) {
            await sh([
                iscc,
                ...(signer?.installer ?? []),
                `/DAppVersion=${version}`,
                `/DSourceDir=${dir}`,
                `/DOutputDir=${out}`,
                `/DOutputName=${name}-setup`,
                join(here, 'installer', 'sedge.iss'),
            ]);
            if (signer) await signer.verify(join(out, name + '-setup.exe'));
        } else console.log("No installer: set ISCC to Inno Setup 6's ISCC.exe to build one.");
    } else {
        // An install script and the icon for its launcher entry (installer/install-linux.sh).
        await cp(join(here, 'installer', 'install-linux.sh'), join(dir, 'install.sh'));
        await sh(['chmod', '+x', join(dir, 'install.sh')]);
        await cp(join(here, 'assets', 'icon-windows.png'), join(dir, 'sedge.png'));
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
if (smoke) await sh(['bun', 'scripts/smoke.ts', '--out', out]);
