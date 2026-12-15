import { chmod, cp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { AGENT_BROWSER_VERSION } from '../packages/core/src/pins';
import { packSearchTool } from './search-tools';
import { buildFor, downloadBuild } from '../packages/daemon/src/browser';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PHOTON_WASM } from '../packages/agent/src/images';
import { buildHelper, HELPER, signAdHoc } from './helper';
import { IDENTIFIER, notarize, sign, signing, staple } from './macos-sign';
import { CLI_PACKAGE, platformPackage, REPOSITORY } from '../packages/core/src/packages';

/*
 * Compiles `sedge` into one self-contained binary per platform and lays each out as an npm
 * package under dist/npm, next to the `sedge` launcher package that depends on all of them.
 *
 *   bun scripts/build.ts          this machine's platform only
 *   bun scripts/build.ts --all    every release platform
 *
 * pi's Bun binary reads its themes, assets, docs and HTML export templates from the directory the
 * executable is in, and a package.json there names the app; ours says `sedge`, so pi's TUI, title
 * and update notice carry Sedge's name and version.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cli = join(root, 'apps/cli');
const agent = join(root, 'packages/agent');
// The real path: pi's own dependencies resolve from its store directory, not the workspace link.
const pi = await realpath(resolve(cli, 'node_modules/@earendil-works/pi-coding-agent'));
const out = join(root, 'dist/npm');
const manifest = (await Bun.file(join(cli, 'package.json')).json()) as {
    version: string;
    description: string;
    license: string;
    repository: unknown;
    man: string;
};
const version = manifest.version;

export const TARGETS = [
    { os: 'darwin', cpu: 'arm64' },
    { os: 'darwin', cpu: 'x64' },
    { os: 'linux', cpu: 'x64' },
    { os: 'linux', cpu: 'arm64' },
    { os: 'windows', cpu: 'x64' },
    { os: 'windows', cpu: 'arm64' },
] as const;

const host = { os: process.platform === 'win32' ? 'windows' : process.platform, cpu: process.arch };
const targets = process.argv.includes('--all')
    ? TARGETS
    : TARGETS.filter((t) => t.os === host.os && t.cpu === host.cpu);
if (targets.length === 0) throw new Error(`No release target for ${host.os}-${host.cpu}`);

const sh = async (cmd: Array<string>, cwd = root) => {
    const proc = Bun.spawn(cmd, { cwd, stdout: 'inherit', stderr: 'inherit' });
    if ((await proc.exited) !== 0) throw new Error(`${cmd.join(' ')} failed`);
};

const resolvePackageFile = (spec: string) => Bun.resolveSync(spec, join(pi, 'package.json'));

// Checked before anything is built: a release that must be signed fails at once, not halfway.
const signer = targets.some((t) => t.os === 'darwin') ? signing() : undefined;
/** Signed macOS binaries, sent to Apple together once everything is built. */
const toNotarize: Array<string> = [];

await rm(out, { recursive: true, force: true });

// The helper app beside the macOS binaries: one for both architectures.
let helper: string | undefined;
/** Its copies, which get Apple's approval once it's notarized. */
const helpers: Array<string> = [];
if (targets.some((t) => t.os === 'darwin')) {
    if (process.platform === 'darwin') {
        helper = await buildHelper(join(root, 'dist/helper-release'), version);
        if (signer)
            await sign(helper, signer.identity, { identifier: 'sh.sedge.helper', jit: false });
        else await signAdHoc(helper);
        if (signer?.notary) toNotarize.push(helper);
    } else console.warn('No macOS helper app: building it needs macOS.');
}

for (const { os, cpu } of targets) {
    const name = platformPackage(os, cpu);
    const dir = join(out, `sedge-${os}-${cpu}`);
    const bin = join(dir, 'bin');
    await mkdir(bin, { recursive: true });
    console.log(`\n→ ${name}@${version}`);

    await sh(
        [
            'bun',
            'build',
            '--compile',
            '--minify',
            `--target=bun-${os}-${cpu}`,
            '--no-compile-autoload-bunfig',
            '--no-compile-autoload-dotenv',
            // Only public native app IDs can be distributed. Never embed a secret or token.
            ...['SEDGE_GITHUB_CLIENT_ID', 'SEDGE_MICROSOFT_CLIENT_ID'].flatMap((key) => {
                const id = process.env[key]?.trim();
                return id ? [`--define=process.env.${key}=${JSON.stringify(id)}`] : [];
            }),
            `--define=SEDGE_VERSION=${JSON.stringify(version)}`,
            '--root=.',
            'src/main.ts',
            'src/utils/image-resize-worker.ts',
            'src/extensions/codemode/worker.ts',
            `--outfile=${join(bin, os === 'windows' ? 'sedge.exe' : 'sedge')}`,
        ],
        cli,
    );
    if (os === 'darwin') {
        if (signer) {
            await sign(join(bin, 'sedge'), signer.identity);
            console.log(`  signed as ${IDENTIFIER}`);
            if (signer.notary) toNotarize.push(join(bin, 'sedge'));
            else console.warn('  not notarized: no App Store Connect API key');
        } else {
            console.warn('  not signed: set APPLE_SIGNING_IDENTITY to sign with a Developer ID');
        }
        if (helper) {
            await cp(helper, join(bin, HELPER), { recursive: true });
            helpers.push(join(bin, HELPER));
        }
    }

    // The files pi's own binary ships beside the executable.
    const dist = join(pi, 'dist');
    await cp(join(dist, 'modes/interactive/theme'), join(bin, 'theme'), {
        recursive: true,
        filter: (src) => !/\.(js|ts|map)$/.test(src),
    });
    await cp(join(dist, 'modes/interactive/assets'), join(bin, 'assets'), { recursive: true });
    await mkdir(join(bin, 'export-html'), { recursive: true });
    for (const file of ['template.html', 'template.css', 'template.js']) {
        await cp(join(dist, 'core/export-html', file), join(bin, 'export-html', file));
    }
    await cp(join(dist, 'core/export-html/vendor'), join(bin, 'export-html/vendor'), {
        recursive: true,
    });
    await cp(join(pi, 'docs'), join(bin, 'docs'), { recursive: true });
    await cp(join(pi, 'README.md'), join(bin, 'README.md'));
    // The skills sedge ships (core's builtin-skills.ts finds them here).
    await cp(join(root, 'skills'), join(bin, 'skills'), { recursive: true });
    // The app SDK, without its node_modules: the daemon installs it into sedge's home the first
    // time an app is built (app-build.ts finds it here).
    await cp(join(root, 'app-sdk'), join(bin, 'app-sdk'), {
        recursive: true,
        filter: (path) => !path.split(/[\\/]/).includes('node_modules'),
    });
    for (const tool of ['fd', 'rg'] as const) {
        const binary = await packSearchTool(bin, os, cpu, tool);
        if (os === 'darwin' && signer) {
            await sign(binary, signer.identity, { identifier: `sh.sedge.${tool}`, jit: false });
            if (signer.notary) toNotarize.push(binary);
        }
    }
    // The browser sedge drives (daemon/browser.ts looks beside sedge first): the pinned build,
    // checked against its checksum. Windows on ARM has none; there sedge says so when asked.
    const browserOs = os === 'windows' ? 'win32' : os;
    if (buildFor(browserOs, cpu)) {
        const exe = join(bin, os === 'windows' ? 'agent-browser.exe' : 'agent-browser');
        await writeFile(exe, await downloadBuild(browserOs, cpu));
        await chmod(exe, 0o755);
        if (os === 'darwin' && signer) {
            await sign(exe, signer.identity, { identifier: 'sh.sedge.agent-browser', jit: false });
            if (signer.notary) toNotarize.push(exe);
        }
        console.log(`  agent-browser ${AGENT_BROWSER_VERSION}`);
    }
    // "What's new" and /changelog read this: sedge's changes, not pi's.
    await cp(join(cli, 'CHANGELOG.md'), join(bin, 'CHANGELOG.md'));
    await cp(
        resolvePackageFile('@silvia-odwyer/photon-node/photon_rs_bg.wasm'),
        join(bin, 'photon_rs_bg.wasm'),
    );
    // pi-durable's Photon (a different build), which resizes images for the daemon's agent.
    await cp(
        Bun.resolveSync(
            '@silvia-odwyer/photon/photon_rs_bg.wasm',
            dirname(
                Bun.resolveSync('@earendil-works/pi-durable/images', join(agent, 'package.json')),
            ),
        ),
        join(bin, PHOTON_WASM),
    );
    await writeFile(
        join(bin, 'package.json'),
        `${JSON.stringify({ name: 'sedge', version, piConfig: { name: 'sedge', configDir: '.pi' } }, null, 4)}\n`,
    );

    await writeFile(
        join(dir, 'package.json'),
        `${JSON.stringify(
            {
                name,
                version,
                description: `The sedge binary for ${os}-${cpu}. Install \`${CLI_PACKAGE}\` instead.`,
                license: manifest.license,
                repository: manifest.repository,
                os: [os === 'windows' ? 'win32' : os],
                cpu: [cpu],
                files: ['bin'],
            },
            null,
            4,
        )}\n`,
    );
    // npm shows this on the package's page: say what it is, and where to go instead.
    const platform = { darwin: 'macOS', linux: 'Linux', windows: 'Windows' }[os] ?? os;
    await writeFile(
        join(dir, 'README.md'),
        `# ${name}\n\nThe [sedge](https://sedge.sh) binary for ${platform} on ${cpu}. You don't install this yourself: \`${CLI_PACKAGE}\` depends on it and npm picks the one for your machine.\n\n\`\`\`sh\nnpm i -g ${CLI_PACKAGE}\n\`\`\`\n\nOr \`curl -fsSL sedge.sh | sh\`. The docs are at [sedge.sh/docs](https://sedge.sh/docs).\n`,
    );
}

/**
 * npm shows the README with no access to the repository's files, so relative links and images
 * become absolute GitHub URLs: images from raw.githubusercontent.com, the rest on github.com.
 */
const forNpm = (readme: string) =>
    readme.replace(
        /(src="|srcset="|href="|\]\()(?!https?:|#|mailto:)([^")\s]+)/g,
        (_, before: string, path: string) => {
            const clean = path.replace(/^\.\//, '');
            const url = /\.(svg|png|jpe?g|gif|webp)$/.test(clean)
                ? `https://raw.githubusercontent.com/${REPOSITORY}/main/${clean}`
                : `https://github.com/${REPOSITORY}/blob/main/${clean}`;
            return `${before}${url}`;
        },
    );

// The package people install: the launcher, depending on every platform build.
const launcher = join(out, 'sedge');
await mkdir(join(launcher, 'bin'), { recursive: true });
await cp(join(cli, 'bin/sedge.js'), join(launcher, 'bin/sedge.js'));
// `man sedge` after `npm i -g`: npm links the package's man page into its prefix's share/man.
await sh(['bun', 'scripts/man.ts', join(launcher, manifest.man)]);
await writeFile(
    join(launcher, 'README.md'),
    forNpm(await readFile(join(root, 'README.md'), 'utf8')),
);
await cp(join(root, 'LICENSE'), join(launcher, 'LICENSE'));
await writeFile(
    join(launcher, 'package.json'),
    `${JSON.stringify(
        {
            name: CLI_PACKAGE,
            version,
            description: manifest.description,
            license: manifest.license,
            homepage: 'https://sedge.sh',
            repository: manifest.repository,
            bugs: `https://github.com/${REPOSITORY}/issues`,
            keywords: [
                'agent',
                'ai',
                'always-on',
                'daemon',
                'telegram',
                'pi',
                'coding-agent',
                'cli',
            ],
            bin: { sedge: 'bin/sedge.js' },
            man: manifest.man,
            files: ['bin', 'man'],
            engines: { node: '>=18' },
            optionalDependencies: Object.fromEntries(
                TARGETS.map(({ os, cpu }) => [platformPackage(os, cpu), version]),
            ),
        },
        null,
        4,
    )}\n`,
);

// Apple checks each submission on its own and can take minutes, so they wait side by side.
if (signer?.notary && toNotarize.length > 0) {
    const notary = signer.notary;
    console.log(
        `\n→ notarizing ${toNotarize.length} macOS binar${toNotarize.length === 1 ? 'y' : 'ies'}`,
    );
    await Promise.all(toNotarize.map((file) => notarize(file, notary)));
    for (const app of helpers) await staple(app);
}

console.log(`\nBuilt ${targets.length} platform package(s) and the launcher in ${out}`);
