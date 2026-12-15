/**
 * Picks the build: writes `nsh.json` (from nsh.base.json, by manifest.ts) and `src/build.gen.ts`.
 *
 *   bun scripts/configure.ts release [--version 0.18.0] [--updater-url … --updater-key …]
 *       your sedge: ~/.sedge, pi's own agent folder, the `sedge` shipped inside the app.
 *   bun scripts/configure.ts dev [--home /tmp/sedge-nsh] [--bundled] [--plain-chrome] [--screenshots]
 *       a throwaway sedge home with its own agent folder (%TEMP%\sedge-nsh on Windows), sedge
 *       from this repo or the packaged CLI with `--bundled`, a DEV badge, the dev command file and an app id of its own
 *       (sh.sedge.desktop.dev). Never points at ~/.sedge.
 */
import { join, resolve } from 'node:path';
import { type Base, manifest } from './manifest';

const here = resolve(import.meta.dirname, '..');
const repo = resolve(here, '../..');
const [profile = 'dev', ...rest] = process.argv.slice(2);
const flag = (name: string) => {
    const at = rest.indexOf(`--${name}`);
    return at >= 0 ? rest[at + 1] : undefined;
};
if (profile !== 'dev' && profile !== 'release') throw new Error('Usage: configure.ts dev|release');

const base = (await Bun.file(join(here, 'nsh.base.json')).json()) as Base;
const version =
    flag('version') ??
    ((await Bun.file(join(repo, 'apps/cli/package.json')).json()) as { version: string }).version;
// Without the key the app doesn't update itself. `--updater-url` and `--updater-key` point a test
// build at a fake release.
const publicKey =
    flag('updater-key') ??
    (await Bun.file(join(here, 'updater.pub'))
        .text()
        .then((t) => t.trim())
        .catch(() => undefined));

const built = manifest(base, profile, {
    version,
    home: flag('home'),
    publicKey,
    updaterUrl: flag('updater-url'),
});
let build: Record<string, unknown> = { dev: false };
if (built.dev) {
    // A developer can be trying a packaged preview while taking the manual's screenshots.
    // Keep their single-instance registrations, window bounds and command files apart.
    if (rest.includes('--screenshots')) built.manifest.id += '.screenshots';
    build = {
        dev: true,
        sedgeHome: built.dev.home,
        appData: built.dev.appData,
        ...(rest.includes('--bundled')
            ? { bundled: true }
            : { bun: Bun.which('bun'), main: join(repo, 'apps/cli/src/main.ts') }),
        // `--plain-chrome`: the Windows and Linux layout (the system's title bar) on a Mac, to
        // see and screenshot it.
        plainChrome: rest.includes('--plain-chrome'),
        // `--screenshots`: the docs' screenshots (scripts/screenshots.ts): no DEV badge, a fixed
        // window size, nothing of a dev build in view.
        screenshots: rest.includes('--screenshots'),
        version,
    };
    await Bun.write(join(built.dev.appData, '.keep'), '');
}

await Bun.write(join(here, 'nsh.json'), `${JSON.stringify(built.manifest, null, 2)}\n`);
await Bun.write(
    join(here, 'src', 'build.gen.ts'),
    `// Written by scripts/configure.ts (${profile}); not checked in.\nexport const BUILD = ${JSON.stringify(build, null, 2)} as { dev: false } | { dev: true; sedgeHome: string; appData: string; plainChrome?: boolean; screenshots?: boolean; version?: string } & ({ bundled: true } | { bundled?: false; bun: string; main: string });\n`,
);
console.log(`configured a ${profile} build of Sedge ${version}`);
