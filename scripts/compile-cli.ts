import { join } from 'node:path';

/** Both the cross-build and the Windows signing runner must use the same entry points and defines. */
export async function compileCli(os: string, cpu: string, version: string, executable: string) {
    const cmd = [
        'bun',
        'build',
        '--compile',
        '--minify',
        `--target=bun-${os}-${cpu}`,
        '--no-compile-autoload-bunfig',
        '--no-compile-autoload-dotenv',
        // Only public native app IDs can be distributed. Never embed a secret or token.
        ...['SEDGE_GITHUB_CLIENT_ID', 'SEDGE_MICROSOFT_CLIENT_ID'].flatMap((key) => {
            const id = process.env[key]?.trim();
            return id ? [`--define=process.env.${key}=${JSON.stringify(id)}`] : [];
        }),
        `--define=SEDGE_VERSION=${JSON.stringify(version)}`,
        '--root=.',
        'src/main.ts',
        'src/utils/image-resize-worker.ts',
        'src/extensions/codemode/worker.ts',
        `--outfile=${executable}`,
    ];
    const child = Bun.spawn(cmd, {
        cwd: join(import.meta.dir, '../apps/cli'),
        stdout: 'inherit',
        stderr: 'inherit',
    });
    if ((await child.exited) !== 0) throw new Error('Could not build sedge for ' + os + '-' + cpu);
}
