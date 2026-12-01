import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { keepPosted, loadImages } from './received';

// A 1×1 PNG.
const PNG =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/** A PDF made of these objects (numbered from 1, the first the catalog), with a correct xref. */
const pdf = (objects: ReadonlyArray<string | Buffer>) => {
    const parts: Array<Buffer> = [Buffer.from('%PDF-1.4\n', 'latin1')];
    const offsets: Array<number> = [];
    let at = parts[0]!.byteLength;
    objects.forEach((object, i) => {
        offsets.push(at);
        const body = Buffer.concat([
            Buffer.from(`${i + 1} 0 obj\n`, 'latin1'),
            typeof object === 'string' ? Buffer.from(object, 'latin1') : object,
            Buffer.from('\nendobj\n', 'latin1'),
        ]);
        parts.push(body);
        at += body.byteLength;
    });
    const xref = [
        'xref',
        `0 ${objects.length + 1}`,
        '0000000000 65535 f ',
        ...offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n `),
        `trailer << /Size ${objects.length + 1} /Root 1 0 R >>`,
        'startxref',
        String(at),
        '%%EOF',
    ].join('\n');
    parts.push(Buffer.from(xref, 'latin1'));
    return Buffer.concat(parts).toString('base64');
};

const stream = (dict: string, data: Buffer | string) => {
    const bytes = typeof data === 'string' ? Buffer.from(data, 'latin1') : data;
    return Buffer.concat([
        Buffer.from(`<< ${dict} /Length ${bytes.byteLength} >>\nstream\n`, 'latin1'),
        bytes,
        Buffer.from('\nendstream', 'latin1'),
    ]);
};

/** Two pages: one of text, one that is only a picture (a 2×2 green image), as a scan would be. */
const TEXT_AND_SCAN = pdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    stream('', 'BT /F1 12 Tf 20 100 Td (The pump runs at dawn.) Tj ET'),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 7 0 R /Resources << /XObject << /Im1 8 0 R >> >> >>',
    stream('', 'q 200 0 0 200 0 0 cm /Im1 Do Q'),
    stream(
        '/Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8',
        Buffer.from(Array.from({ length: 4 }, () => [0x40, 0xb8, 0x54]).flat()),
    ),
]);

const workspace = () => mkdtemp(join(tmpdir(), 'sedge-received-'));

describe('files an app posts', () => {
    it("keeps images in the workspace's received folder, readable only by you", async () => {
        const dir = await workspace();
        const { images, text } = await keepPosted(dir, [
            { type: 'image/png', data: PNG, name: '../../leaf.png' },
        ]);
        const [kept] = images;
        expect(kept!.path.startsWith(join(dir, 'received'))).toBe(true);
        expect(kept!.path).toMatch(/-leaf\.png$/);
        expect(kept!.type).toBe('image/png');
        expect((await readFile(kept!.path)).toString('base64')).toBe(PNG);
        expect(text).toContain(kept!.path);
        if (process.platform !== 'win32') expect((await stat(kept!.path)).mode & 0o777).toBe(0o600);
    });

    it("gives a PDF's text with the message, and shows its pages without text as images", async () => {
        const dir = await workspace();
        const { images, text } = await keepPosted(dir, [
            { type: 'application/pdf', data: TEXT_AND_SCAN, name: 'pump.pdf' },
        ]);
        expect(text).toMatch(/<file name="pump\.pdf" pages="2" path="[^"]+-pump\.pdf">/);
        expect(text).toContain('--- page 1 ---\nThe pump runs at dawn.');
        expect(text).toContain('Page 2 is a picture with no text: you see it as an image.');
        expect(images).toHaveLength(1);
        expect(images[0]!.type).toBe('image/png');
        expect(images[0]!.path).toMatch(/-pump-page-2\.png$/);
        const png = await readFile(images[0]!.path);
        expect(png.subarray(0, 4).toString('hex')).toBe('89504e47');
        // The PDF itself is kept too, for the agent to open again.
        const kept = /path="([^"]+)"/.exec(text)![1]!;
        expect((await readFile(kept)).toString('base64')).toBe(TEXT_AND_SCAN);
    });

    it("refuses files that aren't what they say, are empty, can't be read, or are too many", async () => {
        const dir = await workspace();
        const text = Buffer.from('not an image at all').toString('base64');
        await expect(
            keepPosted(dir, [{ type: 'image/png', data: text, name: 'fake.png' }]),
        ).rejects.toThrow(/fake\.png isn't a PNG image/);
        await expect(keepPosted(dir, [{ type: 'image/jpeg', data: PNG }])).rejects.toThrow(
            /isn't a JPEG image/,
        );
        await expect(
            keepPosted(dir, [{ type: 'application/pdf', data: text, name: 'fake.pdf' }]),
        ).rejects.toThrow(/fake\.pdf isn't a PDF/);
        await expect(
            keepPosted(dir, [
                {
                    type: 'application/pdf',
                    data: Buffer.from('%PDF-1.4\nnothing else').toString('base64'),
                    name: 'broken.pdf',
                },
            ]),
        ).rejects.toThrow(/broken\.pdf can't be read/);
        await expect(keepPosted(dir, [{ type: 'image/png', data: '' }])).rejects.toThrow(/empty/);
        await expect(
            keepPosted(
                dir,
                Array.from({ length: 21 }, () => ({ type: 'image/png' as const, data: PNG })),
            ),
        ).rejects.toThrow(/up to 20/);
        // A message that can't go keeps nothing, even beside a file that could.
        await expect(
            keepPosted(dir, [
                { type: 'image/png', data: PNG },
                { type: 'application/pdf', data: text },
            ]),
        ).rejects.toThrow(/isn't a PDF/);
        await expect(stat(join(dir, 'received'))).rejects.toThrow();
    });

    it('loads images for a run, naming any deleted since', async () => {
        const dir = await workspace();
        const { images } = await keepPosted(dir, [
            { type: 'image/png', data: PNG },
            { type: 'image/png', data: PNG },
        ]);
        await rm(images[1]!.path);
        const { loaded, missing } = await loadImages(images);
        expect(loaded).toEqual([{ data: PNG, mimeType: 'image/png' }]);
        expect(missing).toEqual([images[1]!.path]);
    });
});
