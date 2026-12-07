/**
 * Writes src/ui-sdk.gen.ts: ui-sdk (UI_SDK_VERSION in core's pins.ts) as one script and its
 * default stylesheet, for the pages of sedge's apps. A page runs in a web view with no network
 * and nothing to install, so every element is registered up front, and the helpers a page needs
 * (`createAgent`, `definePrimitive`, `createParts` and the behaviors) are on `window.ui`, with
 * `ui.number`, `ui.gesture`, `ui.color` and `ui.date` for the helpers ui-sdk keeps in those areas.
 *
 *   bun scripts/ui-sdk.ts
 */
import { readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UI_SDK_VERSION } from '../../../packages/core/src/pins';

const here = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const web = dirname(Bun.resolveSync('@ui-sdk/web/package.json', here));
const pkg = JSON.parse(await readFile(join(web, 'package.json'), 'utf8')) as {
    version: string;
    exports: Record<string, unknown>;
};
if (pkg.version !== UI_SDK_VERSION)
    throw new Error(`@ui-sdk/web is ${pkg.version}; pins.ts says ${UI_SDK_VERSION}`);

/** Entries that are helpers, not elements. */
const HELPERS = new Set(['.', './agent', './observe', './history', './events', './package.json']);
const elements = Object.keys(pkg.exports).filter(
    (entry) => !HELPERS.has(entry) && !entry.endsWith('.css'),
);

// Beside this script, so the packages resolve from the app's own node_modules.
const entry = join(here, 'scripts', '.ui-sdk-entry.ts');
await writeFile(
    entry,
    [
        ...elements.map((e) => `import '@ui-sdk/web/${e.slice(2)}';`),
        `import * as core from '@ui-sdk/core';`,
        `import * as agent from '@ui-sdk/web/agent';`,
        `import * as observe from '@ui-sdk/web/observe';`,
        `import * as history from '@ui-sdk/web/history';`,
        // Areas of helpers by name (ui.number.stepFromKey, ui.gesture.solveSpring…): a page can't import them.
        `import * as number from '@ui-sdk/core/number';`,
        `import * as gesture from '@ui-sdk/core/gesture';`,
        `import * as color from '@ui-sdk/core/color';`,
        `import * as date from '@ui-sdk/core/date';`,
        `(window as unknown as { ui: unknown }).ui = Object.freeze({ ...core, ...agent, ...observe, ...history, number, gesture, color, date, version: '${UI_SDK_VERSION}' });`,
    ].join('\n'),
);
const built = await Bun.build({
    entrypoints: [entry],
    target: 'browser',
    format: 'iife',
    minify: true,
    root: here,
});
if (!built.success) throw new AggregateError(built.logs, 'bundling ui-sdk failed');
const js = await built.outputs[0]!.text();
// The layer first, then the look: the page's own CSS wins over both.
const core = dirname(Bun.resolveSync('@ui-sdk/core/package.json', here));
const css = `${await readFile(join(core, 'dist/layer.css'), 'utf8')}\n${await readFile(join(core, 'dist/web.css'), 'utf8')}`;
await rm(entry, { force: true });

await writeFile(
    join(here, 'src', 'ui-sdk.gen.ts'),
    `// Written by scripts/ui-sdk.ts from @ui-sdk/web ${UI_SDK_VERSION}: don't edit.\n` +
        `/** ui-sdk's elements and helpers, as one script for an app's page. */\n` +
        `export const UI_SDK_JS = ${JSON.stringify(js)};\n` +
        `/** ui-sdk's default look (web.css), themed by the page's --ui-* tokens. */\n` +
        `export const UI_SDK_CSS = ${JSON.stringify(css)};\n`,
);
console.log(
    `src/ui-sdk.gen.ts: ${elements.length} element entries, ${Math.round(js.length / 1024)} KB of script, ${Math.round(css.length / 1024)} KB of style`,
);
