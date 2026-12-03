import {
    CLI_PACKAGE,
    compareVersions,
    hostPlatformPackage,
    isCompiled,
    isDevBuild,
    registryPath,
    REPOSITORY,
    type SedgePaths,
    VERSION,
} from '@sedge-hq/core';
import { canonical } from '@sedge-hq/agent';
import { Context, Effect, Layer, Schema } from 'effect';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { chmod, cp, mkdtemp, readdir, rename, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, sep } from 'node:path';

const REGISTRY = process.env.SEDGE_REGISTRY ?? 'https://registry.npmjs.org';

export type InstallMethod = 'npm' | 'bun' | 'pnpm' | 'standalone' | 'app' | 'source';

/**
 * Where the running binary came from decides how it gets replaced. Paths are compared as they
 * really are: a home reached through a link (macOS's /var is /private/var) is still the install.
 */
export const detectInstallMethod = (
    paths: SedgePaths,
    exe: string = process.execPath,
    compiled: boolean = isCompiled(),
    env: Readonly<Record<string, string | undefined>> = process.env,
): InstallMethod => {
    if (!compiled) return 'source';
    // The desktop app's own sedge (it says so when it starts it, and it sits in the app: macOS's
    // Sedge.app/Contents/Resources/sedge, a `sedge` folder beside the app's runner elsewhere).
    // The app updates it, with itself.
    if (
        env.SEDGE_INSTALLED_BY === 'desktop' ||
        /\.app[\\/]Contents[\\/]Resources[\\/]sedge[\\/]/.test(exe) ||
        besideAppRunner(dirname(dirname(exe)))
    )
        return 'app';
    if (exe.includes(`${sep}node_modules${sep}`)) {
        if (exe.includes(`${sep}.bun${sep}`)) return 'bun';
        if (exe.includes(`${sep}pnpm${sep}`)) return 'pnpm';
        return 'npm';
    }
    const bin = canonical(paths.bin);
    const real = canonical(exe);
    return real === bin || real.startsWith(`${bin}${sep}`) ? 'standalone' : 'source';
};

/** The folder of the desktop app on Linux (its `.desktop` file) or Windows (`Sedge.exe`). */
const besideAppRunner = (folder: string) => {
    if (existsSync(join(folder, 'Sedge.exe'))) return true;
    try {
        return readdirSync(folder).some((name) => name.endsWith('.desktop'));
    } catch {
        return false;
    }
};

export class UpdateError extends Schema.TaggedError<UpdateError>()('UpdateError', {
    message: Schema.String,
}) {}

/** An error in its own words, without the names of the classes it went through. */
const inWords = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

const fetchJson = (url: string) =>
    Effect.tryPromise({
        try: async (signal) => {
            const response = await fetch(url, {
                signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
                headers: { accept: 'application/json' },
            });
            if (!response.ok) throw new Error(`${url} answered ${response.status}`);
            return (await response.json()) as unknown;
        },
        catch: (cause) => new UpdateError({ message: inWords(cause) }),
    });

const LatestManifest = Schema.Struct({ version: Schema.String });

type Manager = 'npm' | 'bun' | 'pnpm';

/**
 * Whether installs can see `name@version` yet. npm accepts a publish minutes before it shows it,
 * and an install in between gets the launcher without this machine's binary, without a word.
 */
export const onRegistry = async (name: string, version: string, registry = REGISTRY) => {
    const response = await fetch(`${registry}/${registryPath(name)}/${version}?t=${Date.now()}`, {
        headers: { 'cache-control': 'no-cache' },
        signal: AbortSignal.timeout(15_000),
    }).catch(() => undefined);
    return response?.ok ?? false;
};

const versionAt = (file: string) => {
    try {
        return (JSON.parse(readFileSync(file, 'utf8')) as { version?: string }).version;
    } catch {
        return undefined;
    }
};

/**
 * What a global install holds: the launcher's version, and that of this machine's binary as the
 * launcher would find it. Either is undefined when it isn't there.
 */
export const installedVersions = (root: string, platform = hostPlatformPackage()) => {
    const launcher = join(root, ...CLI_PACKAGE.split('/'), 'package.json');
    let binary: string | undefined;
    try {
        binary = versionAt(createRequire(launcher).resolve(`${platform}/package.json`));
    } catch {
        binary = undefined;
    }
    return { launcher: versionAt(launcher), binary };
};

const run = (cmd: Array<string>) =>
    Effect.tryPromise({
        try: async () => {
            const proc = Bun.spawn(cmd, { stdout: 'ignore', stderr: 'pipe' });
            const [code, stderr] = await Promise.all([
                proc.exited,
                new Response(proc.stderr).text(),
            ]);
            if (code !== 0) throw new Error(`${cmd.join(' ')} exited ${code}: ${stderr.trim()}`);
        },
        catch: (cause) => new UpdateError({ message: String(cause) }),
    });

/** What a command printed, or why it failed. */
const capture = (cmd: Array<string>) =>
    Effect.tryPromise({
        try: async () => {
            const proc = Bun.spawn(cmd, { stdout: 'pipe', stderr: 'pipe' });
            const [code, out, err] = await Promise.all([
                proc.exited,
                new Response(proc.stdout).text(),
                new Response(proc.stderr).text(),
            ]);
            if (code !== 0) throw new Error(`${cmd.join(' ')} exited ${code}: ${err.trim()}`);
            return out.trim();
        },
        catch: (cause) => new UpdateError({ message: String(cause) }),
    });

/** Where a package manager keeps its global packages. */
const globalRoot = (manager: Manager) =>
    manager === 'bun'
        ? Effect.succeed(
              join(
                  process.env.BUN_INSTALL ?? join(homedir(), '.bun'),
                  'install',
                  'global',
                  'node_modules',
              ),
          )
        : capture([manager, 'root', '-g']);

const INSTALL: Record<Manager, (spec: string) => Array<string>> = {
    // Fresh metadata: a cached copy from before the release can leave the binary out.
    npm: (spec) => ['npm', 'install', '-g', spec, '--prefer-online'],
    bun: (spec) => ['bun', 'add', '-g', spec],
    pnpm: (spec) => ['pnpm', 'add', '-g', spec],
};

/**
 * An update through npm, bun or pnpm, with the checks they don't make: the binary for this
 * machine has to be on the registry first, Windows can't overwrite the running sedge.exe, and
 * afterwards both the launcher and the binary have to be there, or it says how to fix it.
 */
const updateWith = (manager: Manager, version: string, paths: SedgePaths) =>
    Effect.gen(function* () {
        const platform = hostPlatformPackage();
        const spec = `${CLI_PACKAGE}@${version}`;
        if (!(yield* Effect.promise(() => onRegistry(platform, version)))) {
            return yield* new UpdateError({
                message: `${platform}@${version} isn't on npm yet; the next check tries again.`,
            });
        }
        // Windows won't replace a program that's running, and the package manager would leave the
        // binary out without saying so: the running one moves aside first.
        const aside =
            process.platform === 'win32'
                ? join(paths.home, `sedge-replaced-${Date.now()}.exe`)
                : undefined;
        if (aside) {
            yield* Effect.promise(() => rename(process.execPath, aside).catch(() => undefined));
        }
        const installed = yield* run(INSTALL[manager](spec)).pipe(
            Effect.tapError(() =>
                Effect.promise(async () => {
                    if (aside && !existsSync(process.execPath))
                        await rename(aside, process.execPath).catch(() => undefined);
                }),
            ),
            Effect.andThen(globalRoot(manager)),
            Effect.map((root) => installedVersions(root, platform)),
        );
        if (installed.launcher !== version || installed.binary !== version) {
            return yield* new UpdateError({
                message: `${manager} installed ${CLI_PACKAGE}@${installed.launcher ?? '(none)'} with ${platform}@${installed.binary ?? '(none)'}, not ${version}. Stop sedge and run: ${INSTALL[manager](spec).join(' ')}`,
            });
        }
    });

const GITHUB_API = process.env.SEDGE_GITHUB_API ?? 'https://api.github.com';

const Release = Schema.Struct({
    tag_name: Schema.String,
    assets: Schema.Array(
        Schema.Struct({
            name: Schema.String,
            browser_download_url: Schema.String,
            digest: Schema.optional(Schema.NullOr(Schema.String)),
        }),
    ),
});

const fetchRelease = (path: string) =>
    fetchJson(`${GITHUB_API}/repos/${REPOSITORY}/releases/${path}`).pipe(
        Effect.flatMap(Schema.decodeUnknownEffect(Release)),
        Effect.mapError((e) => new UpdateError({ message: inWords(e) })),
    );

/** The release archive for this machine, as `scripts/release.ts` names them. */
const hostAsset = () =>
    `sedge-${process.platform === 'win32' ? 'windows' : process.platform}-${process.arch}.tar.gz`;

/**
 * Replaces the standalone install (`curl -fsSL sedge.sh | sh`) in place: download this machine's
 * archive from the GitHub release, check it against the sha256 GitHub records for it, refresh
 * pi's assets beside the binary (themes, docs and templates change between versions), then rename
 * the new binary over the running one. Unix keeps the old inode alive for the running process;
 * Windows needs the old file moved aside first.
 */
const replaceStandalone = (version: string) =>
    Effect.gen(function* () {
        const release = yield* fetchRelease(`tags/v${version}`);
        const asset = release.assets.find((a) => a.name === hostAsset());
        if (!asset?.digest?.startsWith('sha256:')) {
            return yield* new UpdateError({
                message: `Release v${version} has no checksummed ${hostAsset()}`,
            });
        }
        const archive = yield* Effect.tryPromise({
            try: async (signal) => {
                const response = await fetch(asset.browser_download_url, { signal });
                if (!response.ok) throw new Error(`download answered ${response.status}`);
                return new Uint8Array(await response.arrayBuffer());
            },
            catch: (cause) => new UpdateError({ message: String(cause) }),
        });
        if (createHash('sha256').update(archive).digest('hex') !== asset.digest.slice(7)) {
            return yield* new UpdateError({ message: 'The download failed its checksum' });
        }

        const dir = yield* Effect.promise(() => mkdtemp(join(tmpdir(), 'sedge-update-')));
        yield* Effect.gen(function* () {
            yield* Effect.promise(() => Bun.write(join(dir, 'sedge.tar.gz'), archive));
            yield* run(['tar', '-xzf', join(dir, 'sedge.tar.gz'), '-C', dir]);
            const extracted = join(dir, 'bin');
            const binary = join(extracted, basename(process.execPath));
            yield* Effect.tryPromise({
                try: async () => {
                    const target = dirname(process.execPath);
                    for (const entry of await readdir(extracted)) {
                        if (entry === basename(process.execPath)) continue;
                        await rm(join(target, entry), { recursive: true, force: true });
                        await cp(join(extracted, entry), join(target, entry), { recursive: true });
                    }
                    await chmod(binary, 0o755);
                    if (process.platform === 'win32') {
                        await rm(`${process.execPath}.old`, { force: true });
                        await rename(process.execPath, `${process.execPath}.old`);
                    }
                    await rename(binary, process.execPath);
                },
                catch: (cause) =>
                    new UpdateError({ message: `Could not replace binary: ${String(cause)}` }),
            });
        }).pipe(Effect.ensuring(Effect.promise(() => rm(dir, { recursive: true, force: true }))));
    });

/** Asks for a newer version, keeping "couldn't ask" apart from "there's nothing newer". */
export const askForUpdate = (check: Effect.Effect<string | null, UpdateError>) =>
    check.pipe(
        Effect.map((latest): { latest: string | null; problem?: string } => ({ latest })),
        Effect.catch((error) =>
            Effect.logWarning(`Update check failed: ${error.message}`).pipe(
                Effect.as({ latest: null, problem: error.message }),
            ),
        ),
    );

export class Updater extends Context.Service<
    Updater,
    {
        readonly installMethod: InstallMethod;
        /** The newest published version, or null when this build is current or can't update. */
        readonly check: Effect.Effect<string | null, UpdateError>;
        readonly apply: (version: string) => Effect.Effect<void, UpdateError>;
    }
>()('sedge/daemon/Updater') {
    static readonly layer = (paths: SedgePaths) =>
        Layer.sync(Updater, () => {
            const installMethod = detectInstallMethod(paths);
            // A Windows update moved the old sedge.exe aside; once it has exited, it can go.
            if (process.platform === 'win32') {
                void readdir(paths.home)
                    .then((names) =>
                        Promise.all(
                            names
                                .filter((name) => /^sedge-replaced-\d+\.exe$/.test(name))
                                .map((name) =>
                                    rm(join(paths.home, name), { force: true }).catch(
                                        () => undefined,
                                    ),
                                ),
                        ),
                    )
                    .catch(() => undefined);
            }
            // A source checkout doesn't update itself, and the desktop app updates its own sedge.
            const canUpdate = !isDevBuild && installMethod !== 'source' && installMethod !== 'app';

            // A standalone install follows GitHub releases; a package-manager install, npm.
            const latest =
                installMethod === 'standalone'
                    ? fetchRelease('latest').pipe(Effect.map((r) => r.tag_name.replace(/^v/, '')))
                    : fetchJson(`${REGISTRY}/${registryPath(CLI_PACKAGE)}/latest`).pipe(
                          Effect.flatMap(Schema.decodeUnknownEffect(LatestManifest)),
                          Effect.mapError((e) => new UpdateError({ message: inWords(e) })),
                          Effect.map(({ version }) => version),
                      );
            const check = canUpdate
                ? latest.pipe(
                      Effect.map((version) =>
                          compareVersions(version, VERSION) > 0 ? version : null,
                      ),
                  )
                : Effect.succeed(null);

            const apply = Effect.fn('Updater.apply')(function* (version: string) {
                switch (installMethod) {
                    case 'npm':
                    case 'bun':
                    case 'pnpm':
                        return yield* updateWith(installMethod, version, paths);
                    case 'standalone':
                        return yield* replaceStandalone(version);
                    case 'app':
                        return yield* new UpdateError({
                            message:
                                'This sedge came with the desktop app, which updates it: check for updates in the app.',
                        });
                    case 'source':
                        return yield* new UpdateError({
                            message: 'Running from source; pull and rebuild instead.',
                        });
                }
            });

            return Updater.of({ installMethod, check, apply });
        });
}
