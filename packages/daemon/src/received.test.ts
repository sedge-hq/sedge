import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { keepPosted, loadImages } from './received';

// A 1×1 PNG.
const PNG =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('images an app posts', () => {
    it("keeps them in the workspace's received folder, readable only by you", async () => {
        const workspace = await mkdtemp(join(tmpdir(), 'sedge-received-'));
        const [kept] = await keepPosted(workspace, [
            { type: 'image/png', data: PNG, name: '../../leaf.png' },
        ]);
        expect(kept!.path.startsWith(join(workspace, 'received'))).toBe(true);
        expect(kept!.path).toMatch(/-leaf\.png$/);
        expect(kept!.type).toBe('image/png');
        expect((await readFile(kept!.path)).toString('base64')).toBe(PNG);
        if (process.platform !== 'win32') expect((await stat(kept!.path)).mode & 0o777).toBe(0o600);
    });

    it("refuses ones that aren't what they say, are empty, or are too many", async () => {
        const workspace = await mkdtemp(join(tmpdir(), 'sedge-received-'));
        const text = Buffer.from('not an image at all').toString('base64');
        await expect(
            keepPosted(workspace, [{ type: 'image/png', data: text, name: 'fake.png' }]),
        ).rejects.toThrow(/fake\.png isn't a PNG image/);
        await expect(keepPosted(workspace, [{ type: 'image/jpeg', data: PNG }])).rejects.toThrow(
            /isn't a JPEG image/,
        );
        await expect(keepPosted(workspace, [{ type: 'image/png', data: '' }])).rejects.toThrow(
            /empty/,
        );
        await expect(
            keepPosted(
                workspace,
                Array.from({ length: 21 }, () => ({ type: 'image/png' as const, data: PNG })),
            ),
        ).rejects.toThrow(/up to 20/);
        // Nothing was kept from a refused message.
        await expect(stat(join(workspace, 'received'))).rejects.toThrow();
    });

    it('loads them for a run, naming any deleted since', async () => {
        const workspace = await mkdtemp(join(tmpdir(), 'sedge-received-'));
        const kept = await keepPosted(workspace, [
            { type: 'image/png', data: PNG },
            { type: 'image/png', data: PNG },
        ]);
        await rm(kept[1]!.path);
        const { loaded, missing } = await loadImages(kept);
        expect(loaded).toEqual([{ data: PNG, mimeType: 'image/png' }]);
        expect(missing).toEqual([kept[1]!.path]);
    });
});
