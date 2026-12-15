import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const docs = join(import.meta.dirname, '../../docs');
/** Bun's YAML parser (the tests run on Bun); the site's own types don't know Bun. */
const yaml = (globalThis as unknown as { Bun: { YAML: { parse: (text: string) => unknown } } }).Bun
    .YAML;

describe("the docs' pages", () => {
    it('renders the page title only once above the manual content', async () => {
        const duplicates = [];
        for (const file of (await readdir(docs)).filter((name) => name.endsWith('.md'))) {
            const text = await readFile(join(docs, file), 'utf8');
            // The layout already renders an h1. Ignore examples like "# zsh" in shell snippets.
            const body = text
                .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
                .replace(/^```[\s\S]*?^```\s*$/gm, '');
            if (/^#\s+\S/m.test(body)) duplicates.push(file);
        }
        expect(duplicates).toEqual([]);
    });

    // The site reads each page's front matter as YAML: an unquoted `: ` in a description is a
    // nested mapping, which fails the site's build and nothing else.
    it('each have front matter the site can read, with a title and a description', async () => {
        const broken: string[] = [];
        for (const file of (await readdir(docs)).filter((f) => f.endsWith('.md'))) {
            const text = await readFile(join(docs, file), 'utf8');
            const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1];
            if (!front) continue;
            try {
                const meta = yaml.parse(front) as { title?: unknown; description?: unknown };
                if (typeof meta.title !== 'string' || typeof meta.description !== 'string')
                    broken.push(`${file}: needs a title and a description`);
            } catch (e) {
                broken.push(`${file}: ${(e as Error).message.split('\n')[0]}`);
            }
        }
        expect(broken).toEqual([]);
    });
});
