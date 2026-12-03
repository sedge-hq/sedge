import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { helperApp, notifyProgram } from './helper';

const PROGRAM = 'Contents/MacOS/sedge-helper';
const file = async (path: string) => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, '');
    return path;
};

describe.skipIf(process.platform !== 'darwin')("sedge's helper on macOS", () => {
    it('is the app beside the sedge binary, and none for a sedge without one', async () => {
        const bin = await mkdtemp(join(tmpdir(), 'sedge-helper-'));
        const sedge = join(bin, 'sedge');
        expect(helperApp(sedge, true)).toBeUndefined();
        expect(notifyProgram(sedge, true)).toBeUndefined();
        const program = await file(join(bin, 'Sedge.app', PROGRAM));
        expect(helperApp(sedge, true)).toBe(join(bin, 'Sedge.app'));
        expect(notifyProgram(sedge, true)).toBe(program);
    });

    // Notifications from the app's own copy are the app's; jobs still go through the other one, which
    // is an app apart.
    it("shows the desktop app's notifications as the app", async () => {
        const app = join(await mkdtemp(join(tmpdir(), 'sedge-helper-')), 'Sedge.app');
        const sedge = join(app, 'Contents/Resources/sedge/sedge');
        const nested = await file(join(dirname(sedge), 'Sedge.app', PROGRAM));
        // An app from before it had one.
        expect(notifyProgram(sedge, true)).toBe(nested);
        const own = await file(join(app, PROGRAM));
        expect(notifyProgram(sedge, true)).toBe(own);
        expect(helperApp(sedge, true)).toBe(join(dirname(sedge), 'Sedge.app'));
    });
});
