/**
 * Builds one app against this SDK: the app's `src/app.tsx` (and whatever it imports from its own
 * `src`) with React, shadcn/ui and the rest from here, into `app.js` (Bun) and `app.css`
 * (Tailwind's own compiler, over the SDK's components and the app's files).
 *
 *   bun build.ts <app folder> <out folder>
 *
 * Prints one line of JSON: `{ "ok": true, "js": bytes, "css": bytes }`, or
 * `{ "ok": false, "errors": ["src/app.tsx:12:4: …"] }` with paths in the app's own terms.
 */
import { compile } from '@tailwindcss/node';
import { Scanner } from '@tailwindcss/oxide';
import { existsSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const sdk = import.meta.dir;
// Real paths: on macOS a temporary folder is reached through a link, and Bun reports the real one.
const app = realpathSync(resolve(process.argv[2] ?? '.'));
const out = resolve(process.argv[3] ?? join(app, 'dist'));
const src = join(app, 'src');

const done = (result: object) => {
    console.log(JSON.stringify(result));
    process.exit(0);
};

if (!existsSync(join(src, 'app.tsx')))
    done({
        ok: false,
        errors: ['src/app.tsx is missing: it is the app, exporting its component as default.'],
    });

const appCss = new Set<string>();
const fromSdk = (spec: string) => Bun.resolveSync(spec, join(sdk, 'src'));
/** A path in the app's own terms, with / on every platform. */
const within = (root: string, path: string) => relative(root, path).split(sep).join('/');
const named = (path: string) =>
    path.startsWith(app)
        ? within(app, path)
        : path.startsWith(sdk)
          ? `(sdk) ${within(sdk, path)}`
          : path;

const result = await Bun.build({
    entrypoints: [join(sdk, 'src/main.tsx')],
    outdir: out,
    target: 'browser',
    format: 'esm',
    minify: true,
    naming: 'app.[ext]',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
        {
            name: 'sedge-app',
            setup(build) {
                // The CSS is Tailwind's, built below (Bun's own CSS parser trips on some of it).
                build.onResolve({ filter: /\.css$/ }, (args) => {
                    // The app's own CSS (a theme of its own) goes after sedge's, in the same sheet.
                    if (args.importer.startsWith(app))
                        appCss.add(
                            args.path.startsWith('@app/')
                                ? join(src, args.path.slice('@app/'.length))
                                : resolve(dirname(args.importer), args.path),
                        );
                    return { path: 'css', namespace: 'empty' };
                });
                build.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({
                    contents: '',
                    loader: 'js',
                }));
                build.onResolve({ filter: /^@app\// }, (args) => ({
                    path: Bun.resolveSync(`./${args.path.slice('@app/'.length)}`, src),
                }));
                build.onResolve({ filter: /^@\// }, (args) => ({
                    path: fromSdk(`./${args.path.slice(2)}`),
                }));
                // An app's own folder has no node_modules: its packages (and React's JSX runtime,
                // which its files import without saying so) are the SDK's.
                build.onResolve({ filter: /^[^./]/ }, (args) =>
                    args.importer.startsWith(app) ? { path: fromSdk(args.path) } : undefined,
                );
            },
        },
    ],
}).catch((error: unknown) => ({
    success: false as const,
    logs: (error as AggregateError).errors ?? [error],
    outputs: [],
}));

if (!result.success)
    done({
        ok: false,
        errors: result.logs.map((log) => {
            const position = (
                log as {
                    position?: { file: string; line: number; column: number; lineText?: string };
                }
            ).position;
            const text = (log as { message?: string }).message ?? String(log);
            return position
                ? `${named(position.file)}:${position.line}:${position.column}: ${text}${position.lineText ? `\n    ${position.lineText.trim()}` : ''}`
                : text;
        }),
    });

try {
    const own = await Promise.all([...appCss].map((path) => Bun.file(path).text()));
    const css = [await Bun.file(join(sdk, 'src/index.css')).text(), ...own].join('\n');
    const compiler = await compile(css, { base: join(sdk, 'src'), onDependency: () => {} });
    const scanner = new Scanner({
        sources: [
            { base: join(sdk, 'src'), pattern: '**/*', negated: false },
            { base: src, pattern: '**/*', negated: false },
        ],
    });
    await Bun.write(join(out, 'app.css'), compiler.build(scanner.scan()));
} catch (error) {
    done({
        ok: false,
        errors: [`Tailwind: ${error instanceof Error ? error.message : String(error)}`],
    });
}
done({
    ok: true,
    js: Bun.file(join(out, 'app.js')).size,
    css: Bun.file(join(out, 'app.css')).size,
});
