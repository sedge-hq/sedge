import { chmod, mkdir, rename, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { AGENT_BROWSER_VERSION, isCompiled, type SedgePaths, untar } from '@sedge-hq/core';
import { Context, Effect, Layer, Ref } from 'effect';
import { Settings } from './settings';

/**
 * The browser sedge drives: agent-browser (vercel-labs/agent-browser, a native binary, pinned in
 * core's pins.ts) running a real Chromium over CDP, in sedge's own session and profile, so your own
 * browser and its logins stay out of it. The release ships the binary beside sedge; from source,
 * or where it's missing, sedge fetches the pinned build once and checks it against its checksum.
 * agent-browser uses a Chrome, Edge, Brave or Chromium already installed, else Chrome for Testing,
 * downloaded the first time. Every session streams its screen (the desktop app's Browser pane) and
 * takes input back.
 */

/** Each platform's build of AGENT_BROWSER_VERSION: its npm package and that tarball's checksum. */
export const BUILDS: Readonly<
    Record<string, { readonly pkg: string; readonly integrity: string }>
> = {
    'darwin-arm64': {
        pkg: 'cli-darwin-arm64',
        integrity:
            'sha512-5oXJso0waXDJ4JhRlf0HMFWPfzCVGCDsAmQKrN05cDluqCCUj55ImWK0XEtiFkjwdJDpHJIJV3f6OOJD+K85Bg==',
    },
    'darwin-x64': {
        pkg: 'cli-darwin-x64',
        integrity:
            'sha512-ILY9co+hxsupMFvKsh+qi3+5I2QiDM44eEgf/3S8scKpP4rVX/vXEk6gScJQ9fw4qQyg37A58JLqbVSZbKUsbw==',
    },
    'linux-x64': {
        pkg: 'cli-linux-x64-gnu',
        integrity:
            'sha512-3Ep+BDxFHLEqPElw/68w1OWJNs+/ucQ9RvJ47O2weqsXCLvjiDF2pmVhteXcMgbH0hUI3QK6+LG3/2ZIuC2jBQ==',
    },
    'linux-arm64': {
        pkg: 'cli-linux-arm64-gnu',
        integrity:
            'sha512-CpYFt3QaKtnKoytgXHt/pdQjN5ZSC179YrXXhLATEGxNhyJgfuSyHGPrAtfSJ1EKDEWwhcf7Lm1yn7UKBiT8XQ==',
    },
    'win32-x64': {
        pkg: 'cli-win32-x64-msvc',
        integrity:
            'sha512-rxOyErhSwNpEh9o+fJke8NCGrVRJ0j3BtdsX7HV5qpHq2OE0UDPgkIZFPaz+bzjRLCmqTNXLh20NAFqWDYXoRQ==',
    },
};

const EXE = process.platform === 'win32' ? 'agent-browser.exe' : 'agent-browser';
/** A profile directory alone doesn't isolate the agent-browser daemon.
 * Separate homes must not switch tabs in each other's running session. */
export const browserNamespace = (home: string) =>
    'sedge-' + createHash('sha256').update(resolve(home)).digest('hex').slice(0, 12);

export function browserEnvironment(env: NodeJS.ProcessEnv) {
    const clean = { ...env };
    for (const key of Object.keys(clean)) {
        if (
            /^AGENT_BROWSER_(?:SESSION(?:_NAME)?|NAMESPACE|SOCKET_DIR|PROFILE|CDP(?:_HEADERS)?|AUTO_CONNECT|PROVIDER|CONFIG|RESTORE|STATE|STREAM_PORT|ARGS|EXTENSIONS|INIT_SCRIPTS)$/i.test(
                key,
            )
        )
            delete clean[key];
    }
    return clean;
}

/** Keep the shared pane on its own profile. A literal flag after "--" can
 * be text to enter in a form, so only check actual options. */
export function changesBrowser(args: ReadonlyArray<string>) {
    const options = args.slice(0, args.includes('--') ? args.indexOf('--') : args.length);
    return (
        args[0] === 'connect' ||
        (args[0] === 'close' && options.includes('--all')) ||
        options.some((arg) =>
            /^(?:-p|--(?:session(?:-name)?|namespace|profile|cdp|auto-connect|provider|config|restore|state|args))(?:=|$)/.test(
                arg,
            ),
        )
    );
}
const TIMEOUT = 120_000;
/**
 * Chromium drawn at the screen's density, so the live view is as sharp as a browser. Chrome's
 * screencast captures at the window's real scale (an emulated one doesn't raise it); a Mac's screen
 * is 2x. A launch setting that doesn't change never relaunches the browser.
 */
const DENSITY = process.env.SEDGE_BROWSER_SCALE ?? (process.platform === 'darwin' ? '2' : '');
const SCALE =
    DENSITY && DENSITY !== '1' ? ['--args', `--force-device-scale-factor=${DENSITY}`] : [];
/**
 * A viewport set without a scale takes the browser's: a viewport's scale replaces the real one, and
 * at 1 the live view goes back to blurry.
 */
export const withDensity = (args: ReadonlyArray<string>, density = DENSITY) =>
    args[0] === 'set' && args[1] === 'viewport' && args.length === 4 && density && density !== '1'
        ? [...args, density]
        : [...args];

export const buildFor = (platform: string = process.platform, arch: string = process.arch) =>
    BUILDS[`${platform}-${arch}`];

/** Where the binary is: beside sedge in a release, else the copy sedge fetched. */
export const binaryCandidates = (paths: SedgePaths) => [
    ...(isCompiled() ? [join(dirname(process.execPath), EXE)] : []),
    join(paths.home, 'browser', AGENT_BROWSER_VERSION, EXE),
];

/** Checks `bytes` against an npm `sha512-…` integrity string. */
export const matches = (bytes: Uint8Array, integrity: string) => {
    const [algorithm, expected] = integrity.split('-', 2) as [string, string];
    if (algorithm !== 'sha512') return false;
    return new Bun.CryptoHasher('sha512').update(bytes).digest('base64') === expected;
};

/** A platform's pinned build, downloaded and checked against its checksum: the binary's bytes. */
export const downloadBuild = async (
    platform: string = process.platform,
    arch: string = process.arch,
    fetcher: typeof fetch = fetch,
) => {
    const build = buildFor(platform, arch);
    if (!build) throw new Error(`agent-browser has no build for ${platform} on ${arch}.`);
    const url = `https://registry.npmjs.org/@agent-browser/${build.pkg}/-/${build.pkg}-${AGENT_BROWSER_VERSION}.tgz`;
    const response = await fetcher(url);
    if (!response.ok) throw new Error(`Couldn't download agent-browser (${response.status}).`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!matches(bytes, build.integrity))
        throw new Error(
            "The agent-browser download doesn't match its checksum; nothing was installed.",
        );
    const exe = platform === 'win32' ? 'agent-browser.exe' : 'agent-browser';
    const binary = untar(bytes).get(`bin/${exe}`);
    if (!binary) throw new Error('The agent-browser package has no binary.');
    return binary;
};

/** Fetches this platform's pinned build into sedge's home; refuses one that doesn't match. */
export const fetchBinary = async (paths: SedgePaths, fetcher: typeof fetch = fetch) => {
    const binary = await downloadBuild(process.platform, process.arch, fetcher);
    const target = join(paths.home, 'browser', AGENT_BROWSER_VERSION, EXE);
    await mkdir(dirname(target), { recursive: true });
    const temp = `${target}.${process.pid}.tmp`;
    await writeFile(temp, binary);
    await chmod(temp, 0o755);
    await rename(temp, target);
    return target;
};

export interface BrowserRun {
    readonly ok: boolean;
    readonly output: string;
}

/** The browser's state for the pane: its stream's port, and whether a browser is up. */
export interface BrowserStatus {
    readonly installed: boolean;
    readonly port?: number;
    readonly connected: boolean;
}

export class Browser extends Context.Service<
    Browser,
    {
        /** One agent-browser command (`open example.com`, `snapshot -i`, `click @e2`) in sedge's session. */
        readonly run: (args: ReadonlyArray<string>) => Effect.Effect<BrowserRun, Error>;
        readonly status: Effect.Effect<BrowserStatus>;
    }
>()('sedge/daemon/Browser') {
    static readonly layer = Layer.effect(
        Browser,
        Effect.gen(function* () {
            const { paths } = yield* Settings;
            const found = yield* Ref.make<string | undefined>(undefined);
            const profile = join(paths.home, 'browser', 'profile');
            const namespace = browserNamespace(paths.home);

            /** The binary, fetched the first time when it isn't there. */
            const binary = Effect.gen(function* () {
                const known = yield* Ref.get(found);
                if (known && existsSync(known)) return known;
                const there = binaryCandidates(paths).find((p) => existsSync(p));
                const path =
                    there ??
                    (yield* Effect.tryPromise({
                        try: () => fetchBinary(paths),
                        catch: (e) => (e instanceof Error ? e : new Error(String(e))),
                    }));
                yield* Ref.set(found, path);
                return path;
            });

            const spawn = (path: string, args: ReadonlyArray<string>) =>
                Effect.tryPromise({
                    try: async (signal) => {
                        await mkdir(profile, { recursive: true });
                        const proc = Bun.spawn(
                            [
                                path,
                                '--namespace',
                                namespace,
                                '--session',
                                'sedge',
                                '--no-auto-connect',
                                '--profile',
                                profile,
                                ...SCALE,
                                ...withDensity(args),
                            ],
                            {
                                env: {
                                    ...browserEnvironment(process.env),
                                    AGENT_BROWSER_NO_VERSION_CHECK: '1',
                                    // A preview sharp enough to read: the page's own pixels (a Retina
                                    // page's too), not cut down to its width in points.
                                    AGENT_BROWSER_STREAM_QUALITY:
                                        process.env.AGENT_BROWSER_STREAM_QUALITY ?? '85',
                                    AGENT_BROWSER_STREAM_MAX_WIDTH:
                                        process.env.AGENT_BROWSER_STREAM_MAX_WIDTH ?? '8192',
                                    AGENT_BROWSER_STREAM_MAX_HEIGHT:
                                        process.env.AGENT_BROWSER_STREAM_MAX_HEIGHT ?? '8192',
                                },
                                stdin: 'ignore',
                                stdout: 'pipe',
                                stderr: 'pipe',
                                signal,
                            },
                        );
                        const timer = setTimeout(() => proc.kill(), TIMEOUT);
                        const [code, out, err] = await Promise.all([
                            proc.exited,
                            new Response(proc.stdout).text(),
                            new Response(proc.stderr).text(),
                        ]).finally(() => clearTimeout(timer));
                        const output = [out.trim(), err.trim()].filter(Boolean).join('\n');
                        return {
                            ok: code === 0,
                            output:
                                output.slice(0, 60_000) ||
                                (code === 0 ? 'Done.' : `It ended with ${code}.`),
                        };
                    },
                    catch: (e) => (e instanceof Error ? e : new Error(String(e))),
                });

            return Browser.of({
                run: (args) =>
                    Effect.gen(function* () {
                        if (changesBrowser(args))
                            return {
                                ok: false,
                                output: 'Use the browser in Sedge. Leave out settings that attach, switch or close other sessions.',
                            };
                        const path = yield* binary;
                        const first = yield* spawn(path, args);
                        // No browser yet: install Chrome for Testing once (unless one is on the
                        // machine), then try again.
                        if (
                            !first.ok &&
                            /no (chrome|browser)|executable.*not found|install/i.test(first.output)
                        ) {
                            const installed = yield* spawn(path, ['install']);
                            if (!installed.ok) return installed;
                            return yield* spawn(path, args);
                        }
                        return first;
                    }),
                status: Effect.gen(function* () {
                    const path = binaryCandidates(paths).find((p) => existsSync(p));
                    if (!path) return { installed: false, connected: false };
                    const answer = yield* spawn(path, ['stream', 'status', '--json']).pipe(
                        Effect.orElseSucceed(() => ({ ok: false, output: '' })),
                    );
                    try {
                        const parsed = JSON.parse(answer.output) as {
                            data?: { port?: number; connected?: boolean };
                            port?: number;
                            connected?: boolean;
                        };
                        const data = parsed.data ?? parsed;
                        return {
                            installed: true,
                            connected: Boolean(data.connected),
                            ...(data.port ? { port: data.port } : {}),
                        };
                    } catch {
                        return { installed: true, connected: false };
                    }
                }),
            });
        }),
    );
}
