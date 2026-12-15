import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished } from 'vitest';

/** CLI children can leave a full runtime cache in HOME. Remove only the folder this
 * test created, after its afterEach hooks have stopped the child processes. */
export async function testFolder(name: string) {
    const dir = await mkdtemp(join(tmpdir(), `sedge-${name}-`));
    onTestFinished(() => rm(dir, { recursive: true, maxRetries: 3 }));
    return dir;
}
