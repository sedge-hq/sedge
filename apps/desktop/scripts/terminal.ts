/**
 * Writes src/terminal.gen.ts: the terminal panel's page (terminal/page.ts) with ghostty-web
 * (GHOSTTY_WEB_VERSION in core's pins.ts, its WebAssembly inside) as one module script. The page
 * is a web view with nothing to load, so everything it runs is in it.
 *
 *   bun scripts/terminal.ts
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GHOSTTY_WEB_VERSION } from '../../../packages/core/src/pins';

const here = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(
    await readFile(
        join(dirname(Bun.resolveSync('ghostty-web/package.json', here)), 'package.json'),
        'utf8',
    ),
) as { version: string };
if (pkg.version !== GHOSTTY_WEB_VERSION)
    throw new Error(`ghostty-web is ${pkg.version}; pins.ts says ${GHOSTTY_WEB_VERSION}`);

const built = await Bun.build({
    entrypoints: [join(here, 'terminal', 'page.ts')],
    target: 'browser',
    // A module: the page waits for the WebAssembly at its top level.
    format: 'esm',
    minify: true,
    root: here,
});
if (!built.success) throw new AggregateError(built.logs, 'bundling the terminal failed');
const js = await built.outputs[0]!.text();

await writeFile(
    join(here, 'src', 'terminal.gen.ts'),
    `// Written by scripts/terminal.ts from terminal/page.ts and ghostty-web ${GHOSTTY_WEB_VERSION}: don't edit.\n` +
        `/** The terminal panel's page script: libghostty's terminal, drawing one shell. */\n` +
        `export const TERMINAL_JS = ${JSON.stringify(js)};\n`,
);
console.log(`src/terminal.gen.ts: ${Math.round(js.length / 1024)} KB of script`);
