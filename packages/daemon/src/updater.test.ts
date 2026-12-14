import { sedgePaths } from '@sedge-hq/core';
import { mkdir, mkdtemp, realpath, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Effect } from 'effect';
import {
    askForUpdate,
    detectInstallMethod,
    installedVersions,
    onRegistry,
    UpdateError,
} from './updater';

describe('asking for an update', () => {
    it('says a check that failed did, rather than that there’s nothing newer', async () => {
        const ask = (check: Effect.Effect<string | null, UpdateError>) =>
            Effect.runPromise(askForUpdate(check));
        expect(await ask(Effect.fail(new UpdateError({ message: 'no network' })))).toEqual({
            latest: null,
            problem: 'no network',
        });
        expect(await ask(Effect.succeed(null))).toEqual({ latest: null });
        expect(await ask(Effect.succeed('9.9.9'))).toEqual({ latest: '9.9.9' });
    });
});

describe('how sedge was installed', () => {
    it('is the standalone install when the binary is in sedge’s bin, even through a link', async () => {
        const real = await realpath(await mkdtemp(join(tmpdir(), 'sedge-install-')));
        await mkdir(join(real, 'home', 'bin'), { recursive: true });
        await writeFile(join(real, 'home', 'bin', 'sedge'), '');
        // The home as configured goes through a link; the running binary has its real path.
        await symlink(join(real, 'home'), join(real, 'linked'));
        const paths = sedgePaths(join(real, 'linked'));
        expect(detectInstallMethod(paths, join(real, 'home', 'bin', 'sedge'), true)).toBe(
            'standalone',
        );
        expect(detectInstallMethod(paths, join(real, 'linked', 'bin', 'sedge'), true)).toBe(
            'standalone',
        );
    });

    it('is a package manager’s, a source checkout’s, or the binary elsewhere', async () => {
        const paths = sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-install-')));
        // Paths as this platform writes them (backslashes on Windows).
        const at = (...parts: Array<string>) => join(sep, ...parts);
        expect(
            detectInstallMethod(
                paths,
                at('usr', 'lib', 'node_modules', '@sedge-hq', 'sedge-linux-x64', 'bin', 'sedge'),
                true,
            ),
        ).toBe('npm');
        expect(
            detectInstallMethod(
                paths,
                at('Users', 'me', '.bun', 'install', 'global', 'node_modules', 'x', 'sedge'),
                true,
            ),
        ).toBe('bun');
        expect(detectInstallMethod(paths, join(paths.bin, 'sedge'), false)).toBe('source');
        expect(detectInstallMethod(paths, at('opt', 'sedge', 'sedge'), true, {})).toBe('source');
    });

    it('is the desktop app’s, which updates it, when it came inside the app', async () => {
        const paths = sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-install-')));
        const at = (...parts: Array<string>) => join(sep, ...parts);
        // macOS: inside the app bundle.
        expect(
            detectInstallMethod(
                paths,
                at('Applications', 'Sedge.app', 'Contents', 'Resources', 'sedge', 'sedge'),
                true,
                {},
            ),
        ).toBe('app');
        // Started by the app, wherever it sits.
        expect(
            detectInstallMethod(paths, at('opt', 'x', 'sedge'), true, {
                SEDGE_INSTALLED_BY: 'desktop',
            }),
        ).toBe('app');
        // Linux: the `sedge` folder beside the app's runner and its .desktop file.
        const linux = await mkdtemp(join(tmpdir(), 'sedge-desktop-'));
        await writeFile(join(linux, 'sh.sedge.desktop.desktop'), '');
        await mkdir(join(linux, 'sedge'));
        expect(detectInstallMethod(paths, join(linux, 'sedge', 'sedge'), true, {})).toBe('app');
    });
});

/** A global node_modules with the launcher and, if given, this machine's binary package. */
const globalInstall = async (launcher: string, binary?: string) => {
    const root = join(await mkdtemp(join(tmpdir(), 'sedge-global-')), 'node_modules');
    const write = async (name: string, version: string) => {
        await mkdir(join(root, ...name.split('/')), { recursive: true });
        await writeFile(
            join(root, ...name.split('/'), 'package.json'),
            JSON.stringify({ name, version }),
        );
    };
    await write('@sedge-hq/sedge', launcher);
    if (binary) await write('@sedge-hq/sedge-test-arm64', binary);
    return root;
};

describe('an update through a package manager', () => {
    it('checks that both the launcher and this machine’s binary landed', async () => {
        expect(
            installedVersions(
                await globalInstall('0.17.0', '0.17.0'),
                '@sedge-hq/sedge-test-arm64',
            ),
        ).toEqual({
            launcher: '0.17.0',
            binary: '0.17.0',
        });
        // npm skipped the binary: the launcher alone isn't an update.
        expect(
            installedVersions(await globalInstall('0.17.0'), '@sedge-hq/sedge-test-arm64'),
        ).toEqual({
            launcher: '0.17.0',
            binary: undefined,
        });
    });

    it('waits until npm shows the binary at the new version', async () => {
        const server = Bun.serve({
            hostname: '127.0.0.1',
            port: 0,
            fetch: (request) =>
                new URL(request.url).pathname === '/@sedge-hq%2fsedge-test-arm64/0.17.0'
                    ? Response.json({ version: '0.17.0' })
                    : new Response('{}', { status: 404 }),
        });
        const registry = server.url.origin;
        try {
            expect(await onRegistry('@sedge-hq/sedge-test-arm64', '0.17.0', registry)).toBe(true);
            expect(await onRegistry('@sedge-hq/sedge-test-arm64', '0.17.1', registry)).toBe(false);
        } finally {
            await server.stop(true);
        }
        // Nothing answering is a no too.
        expect(await onRegistry('@sedge-hq/sedge-test-arm64', '0.17.0', registry)).toBe(false);
    });
});
