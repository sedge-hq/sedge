/**
 * Builds libghostty, Ghostty's embedding library, which draws the terminal panel on macOS, into
 * ext/sedge-native/ghostty (not in git; build.rs links it when it's there): the library, its header,
 * and the resources Ghostty reads at run time (shell integration, its terminfo), which
 * scripts/package.ts puts in the app.
 *
 * Ghostty at GHOSTTY_COMMIT, built with the Zig GHOSTTY_ZIG names (downloaded and checked against
 * its checksum), both in core's pins.ts. Done once per pin and architecture: it says so and stops
 * when what's there is what they ask for.
 *
 *   bun scripts/ghostty.ts                    this Mac's architecture (a dev build)
 *   bun scripts/ghostty.ts --arch universal   Apple silicon and Intel in one (a release)
 *   bun scripts/ghostty.ts --metal            installs Xcode's Metal Toolchain if it's missing (CI)
 *
 * Elsewhere than macOS it does nothing: the terminal draws with ghostty-web there.
 */
import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GHOSTTY_COMMIT, GHOSTTY_VERSION, GHOSTTY_ZIG } from '../../../packages/core/src/pins';

if (process.platform !== 'darwin') {
    console.log(
        'ghostty: not on macOS, nothing to build (the terminal draws with ghostty-web here)',
    );
    process.exit(0);
}

const here = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(here, 'ext', 'sedge-native', 'ghostty');
const work = join(here, '.ghostty');
const args = process.argv.slice(2);
const arch = args.includes('--arch') ? args[args.indexOf('--arch') + 1] : 'native';
if (arch !== 'native' && arch !== 'universal')
    throw new Error(`--arch is native or universal, not ${arch}`);
const stamp = { ghostty: GHOSTTY_COMMIT, zig: GHOSTTY_ZIG.version, arch };

const run = async (cmd: string[], cwd?: string) => {
    const proc = Bun.spawn(cmd, { cwd, stdout: 'inherit', stderr: 'inherit' });
    if ((await proc.exited) !== 0) throw new Error(`${cmd.join(' ')} failed`);
};
const succeeds = async (cmd: string[]) =>
    (await Bun.spawn(cmd, { stdout: 'ignore', stderr: 'ignore' }).exited) === 0;

const built = Bun.file(join(out, 'stamp.json'));
if ((await built.exists()) && JSON.stringify(await built.json()) === JSON.stringify(stamp)) {
    console.log(`ghostty: ${GHOSTTY_VERSION} (${arch}) is built already`);
    process.exit(0);
}

// Ghostty's renderer is Metal: its shaders need Xcode's Metal Toolchain, a separate download.
if (!(await succeeds(['xcrun', '-sdk', 'macosx', 'metal', '-v']))) {
    if (!args.includes('--metal'))
        throw new Error(
            "Xcode's Metal Toolchain is missing: run `xcodebuild -downloadComponent MetalToolchain` (or pass --metal)",
        );
    await run(['xcodebuild', '-downloadComponent', 'MetalToolchain']);
}

// Zig, as pinned.
const host = process.arch === 'arm64' ? 'aarch64-macos' : 'x86_64-macos';
const zigName = `zig-${host}-${GHOSTTY_ZIG.version}`;
const zig = join(work, zigName, 'zig');
if (!(await Bun.file(zig).exists())) {
    await mkdir(work, { recursive: true });
    const url = `https://ziglang.org/download/${GHOSTTY_ZIG.version}/${zigName}.tar.xz`;
    console.log(`ghostty: downloading ${url}`);
    const tarball = Buffer.from(await (await fetch(url)).arrayBuffer());
    const sum = createHash('sha256').update(tarball).digest('hex');
    if (sum !== GHOSTTY_ZIG.sha256[host])
        throw new Error(`${url}: checksum ${sum} isn't the pinned one`);
    const file = join(work, `${zigName}.tar.xz`);
    await writeFile(file, tarball);
    await run(['tar', '-xJf', file, '-C', work]);
    await rm(file);
}

// Ghostty, at the pinned commit.
const src = join(work, 'ghostty');
if (!(await Bun.file(join(src, '.git', 'HEAD')).exists())) {
    await mkdir(src, { recursive: true });
    await run(['git', 'init', '--quiet'], src);
    await run(
        ['git', 'remote', 'add', 'origin', 'https://github.com/ghostty-org/ghostty.git'],
        src,
    );
}
await run(['git', 'fetch', '--quiet', '--depth', '1', 'origin', GHOSTTY_COMMIT], src);
await run(['git', 'checkout', '--quiet', '--force', GHOSTTY_COMMIT], src);

console.log(`ghostty: building ${GHOSTTY_VERSION} (${arch}); a few minutes`);
await run(
    [
        zig,
        'build',
        '-Doptimize=ReleaseFast',
        '-Demit-xcframework=true',
        '-Demit-macos-app=false',
        `-Dxcframework-target=${arch}`,
    ],
    src,
);

// The library and its header from the framework (one folder: this Mac's, or both architectures'),
// and the resources.
const framework = join(src, 'macos', 'GhosttyKit.xcframework');
const slice = (await readdir(framework)).find((name) => name.startsWith('macos-'));
if (!slice) throw new Error(`${framework} has no macOS library`);
await rm(out, { recursive: true, force: true });
await mkdir(join(out, 'lib'), { recursive: true });
await mkdir(join(out, 'include'), { recursive: true });
await mkdir(join(out, 'share'), { recursive: true });
// One architecture's is libghostty-internal.a, the universal one ghostty-internal.a.
const archive = (await readdir(join(framework, slice))).find((name) => name.endsWith('.a'));
if (!archive) throw new Error(`${join(framework, slice)} has no library`);
await cp(join(framework, slice, archive), join(out, 'lib', 'libghostty-internal.a'));
await cp(join(framework, slice, 'Headers', 'ghostty.h'), join(out, 'include', 'ghostty.h'));
for (const dir of ['ghostty', 'terminfo'])
    await cp(join(src, 'zig-out', 'share', dir), join(out, 'share', dir), { recursive: true });
await writeFile(join(out, 'stamp.json'), JSON.stringify(stamp));
console.log(`ghostty: ${GHOSTTY_VERSION} (${arch}) is in ${out}`);
