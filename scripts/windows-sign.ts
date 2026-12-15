import { createHash } from 'node:crypto';
import { appendFile, mkdir, copyFile, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { compileCli } from './compile-cli';

/**
 * Windows signs its own files. The macOS publisher consumes those exact two CLI executables
 * from the same workflow run. An incomplete setup must never turn into an unsigned release.
 */
type Env = Readonly<Record<string, string | undefined>>;
const required = (values: Env, name: string) => {
    const value = values[name]?.trim();
    if (!value || /["\r\n\0]/.test(value))
        throw new Error('Missing or invalid ' + name + ' for Windows signing.');
    return value;
};
const run = async (cmd: string[], env: Env = process.env) => {
    const p = Bun.spawn(cmd, { env, stdout: 'inherit', stderr: 'inherit' });
    if ((await p.exited) !== 0) throw new Error(cmd[0] + ' failed during Windows signing.');
};

export function windowsSigning(env: Env = process.env) {
    if (!env.SEDGE_WINDOWS_PUBLISHER) return;
    const publisher = required(env, 'SEDGE_WINDOWS_PUBLISHER');
    const tool = required(env, 'SEDGE_SIGNTOOL');
    const args = [
        tool,
        'sign',
        '/fd',
        'SHA256',
        '/tr',
        'http://timestamp.acs.microsoft.com',
        '/td',
        'SHA256',
        '/dlib',
        required(env, 'SEDGE_SIGNING_DLIB'),
        '/dmdf',
        required(env, 'SEDGE_SIGNING_METADATA'),
    ];
    // /pa checks the public Authenticode trust chain. Check the identity and timestamp too.
    const verify = async (file: string) => {
        await run([tool, 'verify', '/pa', '/all', '/tw', file]);
        await run(
            [
                'pwsh',
                '-NoProfile',
                '-NonInteractive',
                '-Command',
                `
            $ErrorActionPreference = "Stop"
            $signature = Get-AuthenticodeSignature -LiteralPath $env:SEDGE_SIGNED_FILE
            if ($signature.Status -ne 'Valid' -or -not $signature.TimeStamperCertificate) {
                throw 'The Authenticode signature is not valid and timestamped.'
            }
            $name = $signature.SignerCertificate.GetNameInfo('SimpleName', $false)
            if ($name -cne $env:SEDGE_WINDOWS_PUBLISHER) { throw "Unexpected publisher: $name" }
        `,
            ],
            { ...process.env, SEDGE_WINDOWS_PUBLISHER: publisher, SEDGE_SIGNED_FILE: file },
        );
    };
    // Inno handles its own stub, installer and uninstaller. $f is the already-quoted filename.
    const quoted = args.map((arg) =>
        /[\s$]/.test(arg) ? '$q' + arg.replaceAll('$', () => '$$') + '$q' : arg,
    );
    return {
        installer: ['/DSedgeSign=1', '/Ssedge=' + quoted.join(' ') + ' $f'],
        async sign(file: string) {
            await run([...args, file]);
            await verify(file);
        },
        verify,
    };
}

const digest = async (file: string) =>
    createHash('sha256')
        .update(await Bun.file(file).bytes())
        .digest('hex');
type Cpu = 'arm64' | 'x64';
const staged = (cpu: Cpu) => join(import.meta.dir, '../dist/windows-signed', cpu, 'sedge.exe');

export async function copyWindowsCli(
    cpu: Cpu,
    destination: string,
    env: Env = process.env,
    source = staged(cpu),
) {
    const expected = required(env, 'SEDGE_WINDOWS_' + cpu.toUpperCase() + '_SHA256');
    await copyFile(source, destination);
    if ((await digest(destination)) !== expected) {
        await rm(destination, { force: true });
        throw new Error('The Windows ' + cpu + ' CLI differs from the signed executable.');
    }
}

// A release-only step in the Windows job. No Apple certificate or npm token is needed.
if (import.meta.main) {
    const signer = windowsSigning();
    if (!signer || process.platform !== 'win32')
        throw new Error('Windows signing is not configured on this runner.');
    const { version } = (await Bun.file(
        join(import.meta.dir, '../apps/cli/package.json'),
    ).json()) as { version: string };
    const output = required(process.env, 'GITHUB_OUTPUT');
    for (const cpu of ['x64', 'arm64'] as const) {
        const exe = staged(cpu);
        await mkdir(dirname(exe), { recursive: true });
        await compileCli('windows', cpu, version, exe);
        await signer.sign(exe);
        if (cpu === 'x64') await run([exe, '--version']);
        await appendFile(output, cpu + '=' + (await digest(exe)) + '\n');
    }
}
