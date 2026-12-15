import { mkdir, readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { publishConnectors } from './publish-connectors';
import { CLI_PACKAGE } from '../packages/core/src/packages';

/*
 * Publishes the version in apps/cli/package.json, which `changeset version` has just bumped.
 * When that version is already on npm it does nothing, so only merging the "chore: release" PR
 * actually ships.
 *
 * `--check` publishes nothing and prints `true` or `false`: whether there's something to publish. The
 * workflow asks on Linux first, and only then for a macOS machine.
 *
 * Order matters: kit and connectors first, platform packages next, the launcher last. Avoid a
 * launcher whose binaries aren't on the registry yet. Then a git tag and a GitHub release.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = (await Bun.file(join(root, 'apps/cli/package.json')).json()) as {
    version: string;
};

const run = async (cmd: Array<string>, cwd = root) => {
    console.log(`$ ${cmd.join(' ')}`);
    const proc = Bun.spawn(cmd, { cwd, stdout: 'inherit', stderr: 'inherit' });
    if ((await proc.exited) !== 0) throw new Error(`${cmd[0]} exited with an error`);
};

/** The section `changeset version` wrote for `version` in the CLI's changelog. */
const changelogFor = async (version: string) => {
    const changelog = await Bun.file(join(root, 'apps/cli/CHANGELOG.md')).text();
    const start = changelog.indexOf(`\n## ${version}\n`);
    if (start === -1) return '';
    const body = changelog.slice(start + `\n## ${version}\n`.length);
    const end = body.search(/\n## /);
    return (end === -1 ? body : body.slice(0, end)).trim();
};

const out = join(root, 'dist/npm');
// Provenance needs the OIDC token GitHub Actions provides; skip it for a manual local publish.
const provenance = process.env.GITHUB_ACTIONS ? ['--provenance'] : [];
const onNpm = (name: string, version: string) =>
    Bun.spawnSync(['npm', 'view', `${name}@${version}`, 'version'], { stderr: 'ignore' })
        .stdout.toString()
        .trim() === version;

/**
 * `npm publish`, where a version npm already has but doesn't show yet (it takes minutes after a
 * publish, or it's staged) counts as published: npm refuses it again, in one wording or another.
 */
const npmPublish = (args: Array<string>, cwd: string, name: string) => {
    console.log(`$ npm publish ${args.join(' ')}`);
    const publish = Bun.spawnSync(['npm', 'publish', ...args], {
        cwd,
        stdout: 'inherit',
        stderr: 'pipe',
    });
    const stderr = publish.stderr.toString();
    process.stderr.write(stderr);
    if (publish.exitCode === 0) return;
    if (/cannot publish over (the )?previously (published|staged)/i.test(stderr)) {
        console.log(`${name} is on npm already, not shown yet.`);
        return;
    }
    throw new Error(`Publishing ${name} failed`);
};

// A tag means this version went out already, even if npm doesn't show it yet (a staged publish
// waiting for approval): publishing again would fail, and so would tagging.
const tagged = (tag: string) =>
    Bun.spawnSync(['git', 'ls-remote', '--exit-code', '--tags', 'origin', tag], { cwd: root })
        .exitCode === 0;

const released = () =>
    onNpm(CLI_PACKAGE, version) || (!!process.env.GITHUB_ACTIONS && tagged(`v${version}`));

/*
 * The kit and the packages built on it (`@sedge-hq/kit`, then oauth, telegram, slack, whatsapp, imessage, discord, ntfy, github, web, local, mqtt, mail and calendar) version on their own,
 * kit first since the others depend on it.
 */
const PACKAGES = [
    'packages/kit',
    'packages/oauth',
    'packages/telegram',
    'packages/slack',
    'packages/whatsapp',
    'packages/imessage',
    'packages/discord',
    'packages/ntfy',
    'packages/github',
    'packages/web',
    'packages/local',
    'packages/mqtt',
    'packages/mail',
    'packages/calendar',
];
const packageAt = async (dir: string) =>
    (await Bun.file(join(root, dir, 'package.json')).json()) as {
        name: string;
        version: string;
        private?: boolean;
        dependencies?: Record<string, string>;
    };

if (process.argv.includes('--check')) {
    let publish = !released();
    for (const dir of PACKAGES) {
        const pkg = await packageAt(dir);
        publish ||= !pkg.private && !onNpm(pkg.name, pkg.version);
    }
    console.log(publish);
    process.exit(0);
}

const publishCli = !released();
if (publishCli) await run(['bun', 'scripts/build.ts', '--all']);

// Keep these tarballs apart from the per-platform package directories.
const connectors = join(root, 'dist/connectors');
await mkdir(connectors, { recursive: true });
const packages = await Promise.all(
    PACKAGES.map(async (dir) => ({ dir, ...(await packageAt(dir)) })),
);
await publishConnectors(
    packages.filter((p) => !p.private),
    async (pkg) => {
        if (onNpm(pkg.name, pkg.version)) return;
        const pack = Bun.spawnSync(['bun', 'pm', 'pack', '--destination', connectors, '--quiet'], {
            cwd: join(root, pkg.dir),
        });
        if (pack.exitCode !== 0)
            throw new Error('Could not pack ' + pkg.name + ' ' + pack.stderr.toString().trim());
        const tarball = pack.stdout.toString().trim().split('\n').pop();
        if (!tarball) throw new Error('Missing tarball for ' + pkg.name);
        const file = resolve(connectors, tarball);
        if (!(await Bun.file(file).exists())) throw new Error('Missing ' + file);
        npmPublish([file, '--access', 'public', ...provenance], root, `${pkg.name}@${pkg.version}`);
        console.log(`Released ${pkg.name}@${pkg.version}`);
    },
);
if (!publishCli) {
    console.log(`${CLI_PACKAGE}@${version} is already released.`);
} else {
    const platforms = (await readdir(out)).filter((name) => name !== 'sedge');
    const nameOf = async (dir: string) =>
        ((await Bun.file(join(dir, 'package.json')).json()) as { name: string }).name;
    const publish = async (dir: string) => {
        const pkg = await nameOf(dir);
        // A release that failed partway published some already; npm refuses those a second time.
        if (onNpm(pkg, version)) {
            console.log(`${pkg}@${version} is on npm already.`);
            return;
        }
        npmPublish(['--access', 'public', ...provenance], dir, `${pkg}@${version}`);
    };
    // Binaries first, the launcher last. npm can take minutes to show a new version to installs;
    // one in that gap gets the launcher without its binary, and the launcher says to reinstall.
    for (const name of platforms) await publish(join(out, name));
    await publish(join(out, 'sedge'));

    if (process.env.GITHUB_ACTIONS) {
        const tag = `v${version}`;
        const archives: Array<string> = [];
        for (const name of platforms) {
            const archive = join(out, `${name}.tar.gz`);
            await run(['tar', '-czf', archive, '-C', join(out, name), 'bin']);
            archives.push(archive);
        }
        await run(['git', 'tag', tag]);
        await run(['git', 'push', 'origin', tag]);
        // This version's changelog (each entry links its commit or PR and its author), followed by
        // GitHub's own notes: the merged PRs and a link to the full diff since the last release.
        // Not "latest" yet: the workflow's last job marks it, once the desktop app's files and its
        // update manifest are attached (apps/desktop/scripts/latest.ts).
        await run([
            'gh',
            'release',
            'create',
            tag,
            '--title',
            tag,
            '--notes',
            await changelogFor(version),
            '--generate-notes',
            '--verify-tag',
            '--latest=false',
            ...archives,
        ]);
        // Tells the workflow this run released a version, so the desktop app is built for it.
        await Bun.write(join(root, 'dist', 'released'), version);
    }
    console.log(`Released ${CLI_PACKAGE}@${version}`);
}
