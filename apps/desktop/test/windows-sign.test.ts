import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { copyWindowsCli, windowsSigning } from '../../../scripts/windows-sign';

it('requires a complete signing setup once a Windows publisher has been chosen', () => {
    expect(windowsSigning({})).toBeUndefined();
    expect(() => windowsSigning({ SEDGE_WINDOWS_PUBLISHER: 'Sedge' })).toThrow('SEDGE_SIGNTOOL');
    expect(() => windowsSigning({ SEDGE_WINDOWS_PUBLISHER: ' ' })).toThrow(
        'SEDGE_WINDOWS_PUBLISHER',
    );
    const config = {
        SEDGE_WINDOWS_PUBLISHER: 'Sedge',
        SEDGE_SIGNTOOL: String.raw`C:\Program Files\SignTool.exe`,
        SEDGE_SIGNING_DLIB: String.raw`D:\release $files\Azure.CodeSigning.Dlib.dll`,
        SEDGE_SIGNING_METADATA: String.raw`D:\win\metadata.json`,
    };
    const args = windowsSigning(config)!.installer;
    expect(args).toEqual([
        '/DSedgeSign=1',
        String.raw`/Ssedge=$qC:\Program Files\SignTool.exe$q sign /fd SHA256 /tr http://timestamp.acs.microsoft.com /td SHA256 /dlib $qD:\release $$files\Azure.CodeSigning.Dlib.dll$q /dmdf D:\win\metadata.json $f`,
    ]);
    expect(() => windowsSigning({ ...config, SEDGE_SIGNTOOL: 'bad"path' })).toThrow(
        'SEDGE_SIGNTOOL',
    );
});

it('keeps other architectures and modified executables out of a signed Windows package', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'sedge-sign-'));
    const source = join(dir, 'received.exe');
    const dest = join(dir, 'sedge.exe');
    const bytes = 'bytes from signing job';
    const hash = createHash('sha256').update(bytes).digest('hex');
    const env = { SEDGE_WINDOWS_ARM64_SHA256: hash };
    try {
        await writeFile(source, bytes);
        await expect(copyWindowsCli('x64', dest, env, source)).rejects.toThrow('X64');
        await copyWindowsCli('arm64', dest, env, source);
        expect(await readFile(dest, 'utf8')).toBe(bytes);
        await writeFile(source, 'different');
        await expect(copyWindowsCli('arm64', dest, env, source)).rejects.toThrow('differs');
        await expect(readFile(dest)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
        await rm(dir, { force: true, recursive: true });
    }
});
