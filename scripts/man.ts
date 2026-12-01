import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { manPage } from '../apps/cli/src/man';
import { readPages } from '../packages/core/src/manual-pages';

/*
 * Writes sedge(1), the man page, from docs/commands.md and docs/configuration.md.
 *
 *   bun scripts/man.ts [file]    to the file (default dist/man/sedge.1), or - for stdout
 *
 * The release build runs it for the npm package; the binary prints the same page itself
 * (`sedge manual --roff`), which is what the install script puts in ~/.sedge/share/man.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = (await Bun.file(join(root, 'apps/cli/package.json')).json()) as {
    version: string;
};
const page = manPage(readPages(), version);
const out = process.argv[2] ?? join(root, 'dist/man/sedge.1');
if (out === '-') process.stdout.write(page);
else {
    await mkdir(dirname(resolve(out)), { recursive: true });
    await writeFile(out, page);
    console.log(`Wrote ${out}`);
}
