/**
 * Writes src/brand-icons.gen.ts: the brand marks the app shows for what sedge integrates with,
 * from Simple Icons (CC0 1.0, https://simpleicons.org), pinned in package.json (devDependencies).
 *
 *   bun scripts/brand-icons.ts
 *
 * Only brands Simple Icons carries (it drops a brand at its owner's request): anything else gets
 * a neutral icon in the app, never a made-up mark. Simple Icons' disclaimer applies: the marks are
 * their owners' trademarks, shown here to name what sedge connects to, with no endorsement.
 */
import { join, resolve } from 'node:path';

const here = resolve(import.meta.dirname, '..');
const icons = join(here, 'node_modules', 'simple-icons', 'icons');
const pkg = (await Bun.file(join(here, 'node_modules', 'simple-icons', 'package.json')).json()) as {
    version: string;
};

/** The marks used: channels, signals, accounts and model providers sedge integrates with. */
const SLUGS = [
    'anthropic',
    'alibabacloud',
    'cloudflare',
    'deepseek',
    'discord',
    'github',
    'gmail',
    'google',
    'googlecalendar',
    'googlecloud',
    'googlegemini',
    'huggingface',
    'imessage',
    'minimax',
    'mistralai',
    'moonshotai',
    'mqtt',
    'ntfy',
    'nvidia',
    'ollama',
    'openrouter',
    'perplexity',
    'telegram',
    'vercel',
    'whatsapp',
];

const out: string[] = [];
for (const slug of SLUGS) {
    const svg = await Bun.file(join(icons, `${slug}.svg`)).text();
    const title = /<title>(.*?)<\/title>/.exec(svg)?.[1];
    const path = /<path d="([^"]+)"/.exec(svg)?.[1];
    if (!title || !path) throw new Error(`Simple Icons ${pkg.version} has no usable ${slug}`);
    out.push(`    ${slug}: { title: ${JSON.stringify(title)}, path: ${JSON.stringify(path)} },`);
}

await Bun.write(
    join(here, 'src', 'brand-icons.gen.ts'),
    `// Written by scripts/brand-icons.ts from Simple Icons ${pkg.version} (CC0 1.0,
// https://simpleicons.org): single-colour 24x24 paths. The marks are their owners' trademarks,
// shown only to name what sedge integrates with. Don't edit: change the script and run it again.
export const SIMPLE_ICONS_VERSION = ${JSON.stringify(pkg.version)};
export const BRANDS = {
${out.join('\n')}
} as const;
export type Brand = keyof typeof BRANDS;
`,
);
console.log(`wrote ${SLUGS.length} marks from Simple Icons ${pkg.version}`);
