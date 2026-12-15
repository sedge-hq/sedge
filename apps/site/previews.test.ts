import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Screenshot } from './components/home/screenshot';
import { examples, screens } from './lib/previews';

const docs = join(import.meta.dirname, '../../docs');

describe('homepage screenshots', () => {
    it('keeps the tour in place as people switch tabs and links to the right manual', async () => {
        for (const { id } of [...screens, ...examples]) {
            const original = await readFile(join(docs, 'screenshots', id + '.png'));
            const width = original.readUInt32BE(16);
            const height = original.readUInt32BE(20);
            const [w, h] = id.startsWith('desktop-') ? [16, 10] : [64, 39];
            expect(width * h, id).toBe(height * w);
        }
        for (const { href } of screens) {
            const [page, anchor] = href.slice('/docs/'.length).split('#');
            const text = await readFile(join(docs, page + '.md'), 'utf8');
            if (anchor) {
                const sections = Array.from(text.matchAll(/^#{2,6} (.+)$/gm), (m) =>
                    m[1]
                        .toLowerCase()
                        .replace(/[^a-z0-9 -]/g, '')
                        .replaceAll(' ', '-'),
                );
                expect(sections, href).toContain(anchor);
            }
        }
    });

    it('reserves space and offers a small image before JavaScript, with the original available on click', () => {
        const image = {
            width: 2560,
            height: 1600,
            src: '/apps/shot.png',
            srcSet: '/apps/small.webp 480w, /apps/large.webp 2048w',
            placeholder: 'data:image/png;base64,AAAA',
        };
        const render = (tour: boolean) =>
            renderToStaticMarkup(createElement(Screenshot, { image, alt: 'Garden example', tour }));
        const hero = render(true);
        expect(hero).toContain('srcSet="' + image.srcSet + '"');
        expect(hero).toContain('sizes="(min-width: 1072px) 1024px');
        expect(hero).toContain('aspect-ratio:2560/1600');
        expect(hero).toContain(image.placeholder);
        expect(hero).toContain('href="/apps/shot.png"');
        expect(hero).toContain('src="/apps/shot.png"');
        expect(hero).toContain('loading="eager"');
        expect(render(false)).toContain('loading="lazy"');
    });
});
