/**
 * Picks the build: writes `nsh.json` (from nsh.base.json) and `src/build.gen.ts`.
 *
 *   bun scripts/configure.ts release [--version 0.18.0] [--updater-url … --updater-key …]
 *       your sedge: ~/.sedge, pi's own agent folder, the `sedge` shipped inside the app.
 *   bun scripts/configure.ts dev [--home /tmp/sedge-nsh]
 *       a throwaway sedge home with its own agent folder, sedge from this repo's source, a DEV
 *       badge, and the dev command file. Never points at ~/.sedge.
 */
import { join, resolve } from 'node:path';

const here = resolve(import.meta.dirname, '..');
const repo = resolve(here, '../..');
const [profile = 'dev', ...rest] = process.argv.slice(2);
const flag = (name: string) => {
    const at = rest.indexOf(`--${name}`);
    return at >= 0 ? rest[at + 1] : undefined;
};
if (profile !== 'dev' && profile !== 'release') throw new Error('Usage: configure.ts dev|release');

const base = (await Bun.file(join(here, 'nsh.base.json')).json()) as {
    version: string;
    capabilities: { fs: { read: Array<string>; write: Array<string> } };
};
const version =
    flag('version') ??
    ((await Bun.file(join(repo, 'apps/cli/package.json')).json()) as { version: string }).version;
base.version = version;

let build: Record<string, unknown> = { dev: false };
if (profile === 'dev') {
    const home = flag('home') ?? '/tmp/sedge-nsh';
    if (home.endsWith('/.sedge'))
        throw new Error('A dev build runs on a throwaway home, never ~/.sedge.');
    const appData = join(home, 'desktop');
    build = {
        dev: true,
        sedgeHome: home,
        appData,
        bun: Bun.which('bun'),
        main: join(repo, 'apps/cli/src/main.ts'),
    };
    // The throwaway home instead of yours.
    base.capabilities.fs.read = [appData, home, join(home, 'pi-agent', 'sessions')];
    base.capabilities.fs.write = [appData, join(home, 'memory')];
    await Bun.write(join(appData, '.keep'), '');
}

// Updates: NSH's updater, from the GitHub release's signed manifest (latest.json), checked with
// the public key in updater.pub (its secret signs the manifest in the release job). Without the
// key the app doesn't update itself. `--updater-url` and `--updater-key` point a test build at a
// fake release.
const publicKey =
    flag('updater-key') ??
    (await Bun.file(join(here, 'updater.pub'))
        .text()
        .then((t) => t.trim())
        .catch(() => undefined));
if (publicKey)
    (base as Record<string, unknown>).updater = {
        ...(flag('updater-url') ? { url: flag('updater-url') } : { github: 'sedge-hq/sedge' }),
        publicKey,
    };

await Bun.write(join(here, 'nsh.json'), `${JSON.stringify(base, null, 2)}\n`);
await Bun.write(
    join(here, 'src', 'build.gen.ts'),
    `// Written by scripts/configure.ts (${profile}); not checked in.\nexport const BUILD = ${JSON.stringify(build, null, 2)} as { dev: false } | { dev: true; sedgeHome: string; appData: string; bun: string; main: string };\n`,
);
console.log(`configured a ${profile} build of Sedge ${version}`);
