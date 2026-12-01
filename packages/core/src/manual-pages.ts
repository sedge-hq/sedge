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

/**
 * The docs' groups, as docs/meta.json gives them ("---Use it---" starts one): each group's title
 * (null for the pages before the first) and its pages' slugs, in order. A Bun macro too.
 */
export const readGroups = (): ReadonlyArray<{
    readonly title: string | null;
    readonly slugs: ReadonlyArray<string>;
}> => {
    const docs = join(import.meta.dirname, '../../../docs');
    const meta = JSON.parse(readFileSync(join(docs, 'meta.json'), 'utf8')) as {
        readonly pages: ReadonlyArray<string>;
    };
    const groups: Array<{ title: string | null; slugs: string[] }> = [{ title: null, slugs: [] }];
    for (const page of meta.pages) {
        const heading = /^---(.*)---$/.exec(page);
        if (heading) groups.push({ title: heading[1]!.trim(), slugs: [] });
        else groups.at(-1)!.slugs.push(page);
    }
    return groups.filter((group) => group.slugs.length > 0);
};
