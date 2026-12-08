import { isCompiled, type SedgePaths } from '@sedge-hq/core';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Apps made of files (React, shadcn/ui on ui-sdk, Tailwind, TanStack, Recharts) rather than one
 * page of HTML. Each is only its own `src`; the app SDK (the repository's `app-sdk`, shipped beside
 * the binary) brings everything else, installed once into sedge's home with Bun, which sedge is.
 * Saving one builds it: what fails to build goes back to whoever wrote it, and what builds becomes
 * the page the desktop app shows, like any other app's.
 */

/** Where the SDK's source is: beside the binary in a release (scripts/build.ts), the repository's from source. */
export const appSdkSource = () =>
    isCompiled()
        ? join(dirname(process.execPath), 'app-sdk')
        : resolve(dirname(fileURLToPath(import.meta.url)), '../../../app-sdk');

/** Runs this program as Bun (sedge is Bun; from source it is bun itself). */
const bun = async (args: ReadonlyArray<string>, cwd: string) => {
    const proc = Bun.spawn([process.execPath, ...args], {
        cwd,
        env: { ...process.env, BUN_BE_BUN: '1' },
        stdout: 'pipe',
        stderr: 'pipe',
    });
    const [code, stdout, stderr] = await Promise.all([
        proc.exited,
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
    ]);
    return { code, stdout, stderr };
};

let installing: Promise<string> | undefined;

/**
 * The SDK, installed: from source, the repository's own (installed there when it isn't); in a
 * release, a copy in sedge's home per version of its lockfile, installed with `bun install` once.
 */
export const ensureAppSdk = (paths: SedgePaths): Promise<string> => {
    installing ??= (async () => {
        const source = appSdkSource();
        if (!existsSync(join(source, 'package.json')))
            throw new Error(`sedge's app SDK isn't there (${source}).`);
        const lock = await readFile(join(source, 'bun.lock'), 'utf8');
        const pkg = await readFile(join(source, 'package.json'), 'utf8');
        const version = createHash('sha256').update(pkg).update(lock).digest('hex').slice(0, 12);
        const target = isCompiled() ? join(paths.home, 'app-sdk', version) : source;
        if (existsSync(join(target, 'node_modules', '.sedge-installed', version))) return target;
        if (target !== source) {
            await rm(target, { recursive: true, force: true });
            await cp(source, target, {
                recursive: true,
                filter: (path) => !path.split(sep).includes('node_modules'),
            });
        }
        const installed = await bun(['install', '--frozen-lockfile', '--production'], target);
        if (installed.code !== 0)
            throw new Error(
                `Couldn't install the app SDK (it needs the internet once): ${installed.stderr.trim().split('\n').slice(-3).join(' ')}`,
            );
        await mkdir(join(target, 'node_modules', '.sedge-installed'), { recursive: true });
        await writeFile(join(target, 'node_modules', '.sedge-installed', version), '');
        return target;
    })().catch((error: unknown) => {
        installing = undefined;
        throw error;
    });
    return installing;
};

/** An app's files: paths inside its `src` (`app.tsx`, `parts/chart.tsx`) and their text. */
export type AppFiles = Readonly<Record<string, string>>;

const FILE = /^[\w.-]+(\/[\w.-]+)*\.(tsx?|css|json)$/;
/** The most an app's files may hold together: an app, not a codebase. */
export const FILES_LIMIT = 1024 * 1024;

/** A tool's `files` argument as an app's files, when it is one (an object of path to text). */
export const appFilesOf = (value: unknown): AppFiles | undefined =>
    value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(
              Object.entries(value as Record<string, unknown>).filter(
                  (entry): entry is [string, string] => typeof entry[1] === 'string',
              ),
          )
        : undefined;

/** What's wrong with a set of files for an app, in words; empty when nothing is. */
export const filesProblems = (files: AppFiles): Array<string> => {
    const problems: Array<string> = [];
    const names = Object.keys(files);
    if (!names.includes('app.tsx'))
        problems.push('It needs `app.tsx`: the app, its component as the default export.');
    for (const name of names) {
        // An app's file names use / on every platform, as the model writes them.
        const clean = posix.normalize(name);
        if (!FILE.test(name) || clean !== name || clean.startsWith('..'))
            problems.push(
                `"${name}" isn't a file an app can have: a path inside its src (letters, digits, dots and dashes), ending in .tsx, .ts, .css or .json.`,
            );
    }
    const size = Object.values(files).reduce((n, text) => n + Buffer.byteLength(text), 0);
    if (size > FILES_LIMIT) problems.push('Its files are over 1 MB together.');
    return problems;
};

/** Where an app's files live: `apps/<name>/src`. */
export const appFilesDir = (paths: SedgePaths, name: string) => join(paths.apps, name);

/** An app's files, as saved; `undefined` for an app that is one page of HTML. */
export const readAppFiles = async (
    paths: SedgePaths,
    name: string,
): Promise<AppFiles | undefined> => {
    const src = join(appFilesDir(paths, name), 'src');
    if (!existsSync(src)) return undefined;
    const files: Record<string, string> = {};
    const walk = async (dir: string) => {
        for (const entry of await readdir(dir, { withFileTypes: true })) {
            const path = join(dir, entry.name);
            if (entry.isDirectory()) await walk(path);
            else files[relative(src, path).split(sep).join('/')] = await readFile(path, 'utf8');
        }
    };
    await walk(src);
    return files;
};

const writeFiles = async (src: string, files: AppFiles) => {
    for (const [name, text] of Object.entries(files)) {
        const path = join(src, ...name.split('/'));
        await mkdir(dirname(path), { recursive: true });
        await writeFile(path, text);
    }
};

export type Built =
    | { readonly ok: true; readonly html: string }
    | { readonly ok: false; readonly errors: ReadonlyArray<string> };

/** `</script>` inside a script ends it: written so it can't. */
const inline = (script: string) => script.replace(/<\/script/gi, '<\\/script');

/**
 * Builds an app's files into the page the desktop app shows: its CSS and a module script that
 * mounts it on `#root`. Nothing is kept; `saveBuiltApp` keeps it.
 */
export const buildApp = async (paths: SedgePaths, files: AppFiles): Promise<Built> => {
    const problems = filesProblems(files);
    if (problems.length) return { ok: false, errors: problems };
    const sdk = await ensureAppSdk(paths);
    const work = join(paths.apps, '.build', randomUUID());
    try {
        await writeFiles(join(work, 'src'), files);
        const run = await bun([join(sdk, 'build.ts'), work, join(work, 'dist')], sdk);
        const line = run.stdout.trim().split('\n').at(-1) ?? '';
        let result: { ok: boolean; errors?: Array<string> };
        try {
            result = JSON.parse(line) as typeof result;
        } catch {
            return {
                ok: false,
                errors: [`The build stopped: ${(run.stderr || run.stdout).trim().slice(-800)}`],
            };
        }
        if (!result.ok) return { ok: false, errors: result.errors ?? ['The build failed.'] };
        const [js, css] = await Promise.all([
            readFile(join(work, 'dist', 'app.js'), 'utf8'),
            readFile(join(work, 'dist', 'app.css'), 'utf8'),
        ]);
        return {
            ok: true,
            html: `<head><style>${css}</style></head><body><div id="root"></div><script type="module">${inline(js)}</script></body>`,
        };
    } finally {
        await rm(work, { recursive: true, force: true });
    }
};

/** Keeps an app's files, replacing what it had (a file left out is gone). */
export const saveAppFiles = async (paths: SedgePaths, name: string, files: AppFiles) => {
    const dir = appFilesDir(paths, name);
    const next = `${dir}.next-${randomUUID().slice(0, 8)}`;
    await writeFiles(join(next, 'src'), files);
    await rm(dir, { recursive: true, force: true });
    await rename(next, dir);
};

/** Removes an app's files, when it has any. */
export const removeAppFiles = (paths: SedgePaths, name: string) =>
    rm(appFilesDir(paths, name), { recursive: true, force: true });

/** Whether the app is made of files (and was built), rather than one page. */
export const hasAppFiles = async (paths: SedgePaths, name: string) =>
    stat(join(appFilesDir(paths, name), 'src', 'app.tsx')).then(
        () => true,
        () => false,
    );
