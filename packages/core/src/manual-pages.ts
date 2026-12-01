import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface ManualPage {
    /** The file's name without `.md`, as the docs link to it. */
    readonly slug: string;
    readonly text: string;
}

/**
 * The docs pages, in the order docs/meta.json gives them. `manual.ts` imports this as a Bun macro,
 * so the bundler runs it at build time and the compiled binary carries the docs inside it, with no
 * files beside it. From source and in tests (where the macro is an ordinary call) it reads them from
 * the repository.
 */
export const readPages = (): ReadonlyArray<ManualPage> => {
    const docs = join(import.meta.dirname, '../../../docs');
    const meta = JSON.parse(readFileSync(join(docs, 'meta.json'), 'utf8')) as {
        readonly pages: ReadonlyArray<string>;
    };
    return meta.pages
        .filter((page) => !page.startsWith('---'))
        .map((slug) => ({ slug, text: readFileSync(join(docs, `${slug}.md`), 'utf8') }));
};
