/**
 * Copies the docs' screenshots (docs/screenshots/*.png and .svg) into assets/docs and writes
 * src/docs-images.gen.ts, which imports them: an app ships only files inside its own folder, so
 * the Manual page shows them from there, with no network. Run after the screenshots change
 * (scripts/screenshots.ts runs it).
 *
 *   bun scripts/docs-images.ts
 */
import { copyFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const here = resolve(import.meta.dirname, '..');
const from = join(here, '..', '..', 'docs', 'screenshots');
const to = join(here, 'assets', 'docs');
rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
// The screenshots, and the pictures beside the pages (the architecture diagram's two themes).
const docs = join(here, '..', '..', 'docs');
const sources = [
    ...readdirSync(from)
        .filter((f) => /\.(png|svg)$/.test(f))
        .map((f) => join(from, f)),
    ...readdirSync(docs)
        .filter((f) => /^architecture-.*\.svg$/.test(f))
        .map((f) => join(docs, f)),
];
const files = sources.map((f) => f.split('/').pop()!).sort((a, b) => a.localeCompare(b));
for (const source of sources) copyFileSync(source, join(to, source.split('/').pop()!));
await Bun.write(
    join(here, 'src', 'docs-images.gen.ts'),
    `// Written by scripts/docs-images.ts: the docs' screenshots (copied into assets/docs), for the Manual page.
${files.map((f, i) => `import shot${i} from '../assets/docs/${f}';`).join('\n')}

/** By file name, as the docs' Markdown names them (\`./screenshots/<name>\`). */
export const DOCS_IMAGES: Record<string, typeof shot0> = {
${files.map((f, i) => `    ${JSON.stringify(f)}: shot${i},`).join('\n')}
};
`,
);
console.log(`copied ${files.length} docs images into assets/docs`);
