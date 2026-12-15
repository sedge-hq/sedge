// The site is a static export. Generate only the screenshots used on the homepage,
// ahead of time, with the Bun version already pinned by the workspace.
import { mkdir, copyFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { screens, examples, type Preview } from '../apps/site/lib/previews';

const repo = resolve(import.meta.dirname, '..');
const site = join(repo, 'apps/site');
const output = join(site, 'public/apps');
const images: Record<string, Preview> = {};
await mkdir(output, { recursive: true });
for (const { id } of [...screens, ...examples]) {
    const name = id + '.png';
    const source = join(repo, 'docs/screenshots', name);
    const bytes = await Bun.file(source).bytes();
    const { width, height } = await new Bun.Image(bytes).metadata();
    const placeholder = await new Bun.Image(bytes).placeholder();
    const variants = [];
    let thumbnail: string | undefined;
    for (const w of [128, 480, 768, 1024, 1440]
        .filter((n) => n < width)
        .concat(Math.min(width, 2048))) {
        if (w === 128 && id.startsWith('desktop-')) continue;
        const data = await new Bun.Image(bytes).resize(w).webp({ quality: 88 }).bytes();
        const hash = new Bun.CryptoHasher('sha256').update(data).digest('hex').slice(0, 12);
        const file = `${id}-${w}-${hash}.webp`;
        await Bun.write(join(output, file), data);
        if (w === 128) thumbnail = '/apps/' + file;
        else variants.push(`/apps/${file} ${w}w`);
    }
    if (id.startsWith('desktop-')) await copyFile(source, join(output, name));
    images[id] = {
        src: '/apps/' + name,
        width,
        height,
        srcSet: variants.join(', '),
        placeholder,
        thumbnail,
    };
}
await Bun.write(join(site, 'content/previews.json'), JSON.stringify(images));
