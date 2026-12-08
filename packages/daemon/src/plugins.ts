import type { SedgePaths } from '@sedge-hq/core';
import { isPlugin, isWorkflowTemplate, type Plugin, type WorkflowTemplate } from '@sedge-hq/kit';
import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

/** A kind of channel or signal sedge can connect, and where it came from. */
export interface Kind {
    readonly plugin: Plugin;
    /** The npm package it came from, or `yours` for a module the user registered. */
    readonly origin: string;
    readonly path: string;
}

/**
 * How a plugin is bundled, run by the binary itself as Bun: like `bun build --target=bun`, except
 * that a dependency which finds its own files beside its code (`new URL('./wasm/x.wasm',
 * import.meta.url)`, as Baileys' WASM does) still finds them where it's installed, not beside the
 * bundle.
 */
const BUILD = `
const { dirname, basename } = require('node:path');
const { pathToFileURL } = require('node:url');
const [entry, outfile] = process.argv.slice(-2);
const result = await Bun.build({
    entrypoints: [entry],
    target: 'bun',
    format: 'esm',
    outdir: dirname(outfile),
    naming: basename(outfile),
    plugins: [{
        name: 'own-files',
        setup(build) {
            build.onLoad({ filter: /[\\\\/]node_modules[\\\\/].*\\.[cm]?js$/ }, async ({ path }) => {
                const contents = await Bun.file(path).text();
                const own = contents.includes('import.meta.url') && contents.includes('new URL(');
                return {
                    contents: own
                        ? contents.replaceAll('import.meta.url', JSON.stringify(pathToFileURL(path).href))
                        : contents,
                    loader: 'js',
                };
            });
        },
    }],
});
if (!result.success) {
    for (const log of result.logs) console.error(String(log));
    process.exit(1);
}
`;

/**
 * A compiled sedge binary cannot resolve npm packages for a module it loads from disk, so every
 * plugin is bundled with its dependencies into one file first, by the binary itself running as
 * Bun. Bundles are cached by the module's path and modification time.
 */
export const bundle = async (path: string, cacheDir: string): Promise<string> => {
    const { mtimeMs } = await stat(path);
    // `3`: bundles made before dependencies kept finding their own files (on Windows too) are
    // made again.
    const key = createHash('sha256').update(`3\n${path}\n${mtimeMs}`).digest('hex').slice(0, 16);
    const out = join(cacheDir, `${key}.js`);
    if (
        await stat(out).then(
            () => true,
            () => false,
        )
    )
        return out;
    await mkdir(cacheDir, { recursive: true });
    const proc = Bun.spawn([process.execPath, '-e', BUILD, path, out], {
        env: { ...process.env, BUN_BE_BUN: '1' },
        stdout: 'ignore',
        stderr: 'pipe',
    });
    const [code, stderr] = await Promise.all([proc.exited, new Response(proc.stderr).text()]);
    if (code !== 0) throw new Error(`could not bundle ${path}: ${stderr.trim()}`);
    return out;
};

export const loadPlugin = async (path: string, cacheDir: string): Promise<Plugin> => {
    const module = (await import(await bundle(path, cacheDir))) as { default?: unknown };
    if (!isPlugin(module.default)) {
        throw new Error(`${path} does not export a defineChannel or defineSignal as default`);
    }
    return module.default;
};

/**
 * Every kind on this machine: those in installed packages (`sedge install telegram`), which list
 * their modules under "sedge": { "plugins": [...] } in package.json, and those the user
 * registered (copies in ~/.sedge/kinds). A kind that fails to load is reported, not fatal.
 */
export const discoverKinds = async (paths: SedgePaths, onError: (message: string) => void) => {
    const cache = join(paths.packages, '.bundles');
    const kinds = new Map<string, Kind>();
    const add = async (path: string, origin: string) => {
        try {
            const plugin = await loadPlugin(path, cache);
            kinds.set(plugin.name, { plugin, origin, path });
        } catch (error) {
            onError(`${origin}: ${error instanceof Error ? error.message : String(error)}`);
        }
    };

    const manifest = await readFile(join(paths.packages, 'package.json'), 'utf8')
        .then((text) => JSON.parse(text) as { dependencies?: Record<string, string> })
        .catch(() => ({ dependencies: {} }));
    for (const dependency of Object.keys(manifest.dependencies ?? {})) {
        const dir = join(paths.packages, 'node_modules', dependency);
        const pkg = await readFile(join(dir, 'package.json'), 'utf8')
            .then((text) => JSON.parse(text) as { sedge?: { plugins?: Array<string> } })
            .catch(() => undefined);
        for (const file of pkg?.sedge?.plugins ?? []) await add(join(dir, file), dependency);
    }

    const yours = await readdir(paths.kinds).catch(() => [] as Array<string>);
    for (const file of yours.filter((f) => f.endsWith('.js')))
        await add(join(paths.kinds, file), 'yours');
    return kinds;
};

/** A workflow a package offers (`defineWorkflow`), and the package. */
export interface WorkflowOffer {
    readonly template: WorkflowTemplate;
    readonly origin: string;
}

/**
 * The workflows installed packages offer: modules under "sedge": { "workflows": [...] } in their
 * package.json, bundled like kinds. One that fails to load is reported, not fatal.
 */
export const discoverWorkflowTemplates = async (
    paths: SedgePaths,
    onError: (message: string) => void,
) => {
    const cache = join(paths.packages, '.bundles');
    const found = new Map<string, WorkflowOffer>();
    const manifest = await readFile(join(paths.packages, 'package.json'), 'utf8')
        .then((text) => JSON.parse(text) as { dependencies?: Record<string, string> })
        .catch(() => ({ dependencies: {} }));
    for (const dependency of Object.keys(manifest.dependencies ?? {})) {
        const dir = join(paths.packages, 'node_modules', dependency);
        const pkg = await readFile(join(dir, 'package.json'), 'utf8')
            .then((text) => JSON.parse(text) as { sedge?: { workflows?: Array<string> } })
            .catch(() => undefined);
        for (const file of pkg?.sedge?.workflows ?? []) {
            try {
                const module = (await import(await bundle(join(dir, file), cache))) as {
                    default?: unknown;
                };
                if (!isWorkflowTemplate(module.default))
                    throw new Error(`${file} does not export a defineWorkflow as default`);
                found.set(module.default.name, { template: module.default, origin: dependency });
            } catch (error) {
                onError(`${dependency}: ${error instanceof Error ? error.message : String(error)}`);
            }
        }
    }
    return found;
};
