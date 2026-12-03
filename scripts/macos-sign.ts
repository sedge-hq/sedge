import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/*
 * Signs the macOS binaries with a Developer ID and has Apple notarize them, so macOS knows sedge
 * from one version to the next: the keychain's "Always Allow" and firewalls such as Little Snitch
 * go by the signer and identifier, not the file's checksum, and so survive updates. An unsigned
 * (ad-hoc) binary is a new program to them every release.
 *
 * Signing is on when APPLE_SIGNING_IDENTITY names a certificate in the keychain ("Developer ID
 * Application: Company (TEAMID)"); notarizing when the App Store Connect API key is given too:
 * APPLE_API_KEY_PATH (the .p8 file), APPLE_API_KEY_ID and APPLE_API_ISSUER. Without them the build
 * stays ad-hoc signed, as Bun leaves it, and says so; SEDGE_REQUIRE_SIGNING=1 makes that an error.
 */

/** The identifier macOS knows sedge by; a keychain "Always Allow" names it with the team. */
export const IDENTIFIER = 'sh.sedge.cli';

const entitlements = join(import.meta.dir, 'entitlements.plist');

/** Runs a command for its output; `progress` shows what it says on stderr as it goes. */
const run = async (cmd: Array<string>, options: { readonly progress?: boolean } = {}) => {
    const proc = Bun.spawn(cmd, {
        stdout: 'pipe',
        stderr: options.progress ? 'inherit' : 'pipe',
    });
    const [out, err, code] = await Promise.all([
        new Response(proc.stdout).text(),
        options.progress ? Promise.resolve('') : new Response(proc.stderr as ReadableStream).text(),
        proc.exited,
    ]);
    if (code !== 0) throw new Error(`${cmd[0]} ${cmd[1] ?? ''} failed:\n${out}${err}`);
    return out;
};

export const signing = () => {
    // Quotes or a newline pasted with the name would make codesign find no identity.
    const identity = process.env.APPLE_SIGNING_IDENTITY?.trim().replace(/^"(.*)"$/, '$1');
    const key = process.env.APPLE_API_KEY_PATH;
    const keyId = process.env.APPLE_API_KEY_ID;
    const issuer = process.env.APPLE_API_ISSUER;
    if (!identity) {
        if (process.env.SEDGE_REQUIRE_SIGNING === '1')
            throw new Error('APPLE_SIGNING_IDENTITY is not set, and this build must be signed.');
        return undefined;
    }
    if (process.platform !== 'darwin') throw new Error('Signing macOS binaries needs macOS.');
    const notary = key && keyId && issuer ? { key, keyId, issuer } : undefined;
    if (!notary && process.env.SEDGE_REQUIRE_SIGNING === '1')
        throw new Error(
            'The App Store Connect API key is not set, and this build must be notarized.',
        );
    return { identity, notary };
};

/**
 * Signs one binary, or an app, with the hardened runtime notarization asks for, and checks the
 * signature. Bun's binaries need entitlements for the code they make as they run; others take none.
 */
export const sign = async (
    file: string,
    identity: string,
    { identifier = IDENTIFIER, jit = true } = {},
) => {
    await run([
        'codesign',
        '--force',
        '--sign',
        identity,
        '--identifier',
        identifier,
        '--options',
        'runtime',
        '--timestamp',
        ...(jit ? ['--entitlements', entitlements] : []),
        file,
    ]);
    await run(['codesign', '--verify', '--strict', '--verbose=2', file]);
};

/** Puts Apple's approval on an app it notarized, so a Mac needn't ask Apple. */
export const staple = (app: string) => run(['xcrun', 'stapler', 'staple', app]);

/**
 * Sends a binary to Apple's notary service and waits for its verdict. A bare binary can't carry
 * the ticket (only apps, disk images and installers can be stapled), so Gatekeeper looks it up
 * online the first time; what matters here is that Apple has accepted it.
 */
export const notarize = async (
    file: string,
    notary: { readonly key: string; readonly keyId: string; readonly issuer: string },
) => {
    const auth = ['--key', notary.key, '--key-id', notary.keyId, '--issuer', notary.issuer];
    const dir = await mkdtemp(join(tmpdir(), 'sedge-notarize-'));
    try {
        const zip = join(dir, 'sedge.zip');
        // ditto keeps the signature intact, which zip doesn't promise.
        await run(['ditto', '-c', '-k', '--keepParent', file, zip]);
        // Usually a few minutes; a team's first submissions can take much longer.
        console.log('  waiting for Apple to notarize it…');
        const result = JSON.parse(
            await run(
                [
                    'xcrun',
                    'notarytool',
                    'submit',
                    zip,
                    ...auth,
                    '--wait',
                    '--output-format',
                    'json',
                ],
                { progress: true },
            ),
        ) as { id: string; status: string };
        if (result.status !== 'Accepted') {
            const log = await run(['xcrun', 'notarytool', 'log', result.id, ...auth]).catch(
                (error: unknown) => String(error),
            );
            throw new Error(`Apple didn't notarize ${file} (${result.status}):\n${log}`);
        }
        console.log(`  notarized ${file} (${result.id})`);
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
};
