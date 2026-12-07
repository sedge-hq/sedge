import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readJson, writeJson } from '../src/json-file';

describe("the app's own files (tabs, prefs, drafts)", () => {
    it('hold one whole write after many overlapping ones of different lengths', async () => {
        const dir = await mkdtemp(join(tmpdir(), 'sedge-json-'));
        const file = join(dir, '.tabs.json');
        const lists = Array.from({ length: 30 }, (_, i) => ({
            tabs: Array.from({ length: 30 - i }, (_, t) => ({
                id: `tab-${t}`,
                file: `/chats/${t}`,
            })),
        }));
        await Promise.all(lists.map((list) => writeJson(file, list)));
        const text = await readFile(file, 'utf8');
        expect(lists).toContainEqual(JSON.parse(text));
        expect((await readdir(dir)).filter((f) => f.endsWith('.tmp'))).toEqual([]);
    });

    it('start empty from a file that is cut off or has an old one after it', async () => {
        const dir = await mkdtemp(join(tmpdir(), 'sedge-json-'));
        const file = join(dir, '.tabs.json');
        await writeFile(file, '{"tabs": []}\n  },\n  { "id": "old" }\n ]\n}');
        expect(await readJson(file)).toBeNull();
        expect(await readJson(join(dir, 'missing.json'))).toBeNull();
    });
});
