import { DEFAULT_IMAGE_LIMITS } from '@earendil-works/pi-durable/tools';
import { randomBytes } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { withImages } from './durable';
import { imageProcessor } from './images';

/** A PNG of random RGB pixels, which no compression shrinks: about 3 bytes a pixel. */
const noisyPng = (width: number, height: number) => {
    const chunk = (type: string, data: Buffer) => {
        const length = Buffer.alloc(4);
        length.writeUInt32BE(data.byteLength);
        const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
        const crc = Buffer.alloc(4);
        crc.writeUInt32BE(crc32(body));
        return Buffer.concat([length, body, crc]);
    };
    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header.set([8, 2, 0, 0, 0], 8);
    const rows = Buffer.concat(
        Array.from({ length: height }, () =>
            Buffer.concat([Buffer.from([0]), randomBytes(width * 3)]),
        ),
    );
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', header),
        chunk('IDAT', deflateSync(rows)),
        chunk('IEND', Buffer.alloc(0)),
    ]).toString('base64');
};

describe('images that come with a message', () => {
    const big = noisyPng(2400, 1200);

    it('are resized to what models take', async () => {
        expect(big.length).toBeGreaterThan(DEFAULT_IMAGE_LIMITS.maxBytes);
        const processor = await imageProcessor();
        expect(processor).toBeDefined();
        const content = await withImages(
            { id: 'a', text: 'look', images: [{ data: big, mimeType: 'image/png' }] },
            processor,
        );
        const image = (content as ReadonlyArray<{ type: string; data?: string }>).find(
            (part) => part.type === 'image',
        );
        expect(image?.data?.length).toBeGreaterThan(0);
        expect(image!.data!.length).toBeLessThanOrEqual(DEFAULT_IMAGE_LIMITS.maxBytes);
    }, 60_000);

    it("are left out with a note when too big and there's nothing to resize them", async () => {
        const content = await withImages(
            { id: 'b', text: 'look', images: [{ data: big, mimeType: 'image/png' }] },
            undefined,
        );
        expect(content).toEqual([
            { type: 'text', text: 'look' },
            { type: 'text', text: "(An image was too big to show and couldn't be resized.)" },
        ]);
    });
});
