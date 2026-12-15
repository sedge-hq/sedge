import { chmod, copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SEARCH_TOOLS } from '../packages/core/src/pins';

type System = 'darwin' | 'linux' | 'windows';
type Tool = keyof typeof SEARCH_TOOLS;

/** Both projects publish the same triples. Static musl builds also work on older Linux desktops. */
const platforms = {
    darwin: 'apple-darwin',
    linux: 'unknown-linux-musl',
    windows: 'pc-windows-msvc',
} as const;

async function download(url: string) {
    for (let attempt = 1; ; attempt++) {
        try {
            const response = await fetch(url, { signal: AbortSignal.timeout(45_000) });
            if (!response.ok) throw new Error(`Download failed (${response.status}) for ${url}`);
            return await response.bytes();
        } catch (error) {
            if (attempt >= 3) throw error;
            await Bun.sleep(500 * attempt);
        }
    }
}

/** Without these pi waits for downloads before it accepts even the first keystroke. */
export async function packSearchTool(bin: string, os: System, cpu: 'x64' | 'arm64', tool: Tool) {
    const target = `${cpu === 'arm64' ? 'aarch64' : 'x86_64'}-${platforms[os]}` as const;
    const { repo, tag, sha256 } = SEARCH_TOOLS[tool];
    const name = `${repo.split('/')[1]}-${tag}-${target}`;
    const archive = name + (os === 'windows' ? '.zip' : '.tar.gz');
    const data = await download(`https://github.com/${repo}/releases/download/${tag}/${archive}`);
    if (new Bun.CryptoHasher('sha256').update(data).digest('hex') !== sha256[target])
        throw new Error(`${archive} did not match its SHA-256 checksum`);

    const tmp = await mkdtemp(join(tmpdir(), 'sedge-tools-'));
    try {
        await writeFile(join(tmp, archive), data);
        const exe = os === 'windows' ? tool + '.exe' : tool;
        const files = [`${name}/${exe}`, `${name}/LICENSE-MIT`];
        // Windows' and macOS' bsdtar read ZIP. GNU tar needs unzip for a Linux cross-build.
        const tar =
            process.platform === 'win32'
                ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
                : 'tar';
        const cmd =
            process.platform === 'linux' && os === 'windows'
                ? ['unzip', '-q', archive, ...files]
                : [tar, '-xf', archive, ...files];
        const unpack = Bun.spawnSync(cmd, { cwd: tmp });
        if (unpack.exitCode !== 0)
            throw new Error(`Could not unpack ${archive}: ${unpack.stderr.toString()}`);
        const dest = join(bin, 'search-tools');
        await mkdir(dest, { recursive: true });
        const binary = join(dest, exe);
        await copyFile(join(tmp, name, 'LICENSE-MIT'), join(dest, `${tool}.LICENSE-MIT`));
        await copyFile(join(tmp, name, exe), binary);
        await chmod(binary, 0o755);
        return binary;
    } finally {
        await rm(tmp, { recursive: true, force: true });
    }
}
