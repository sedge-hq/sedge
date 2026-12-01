// nsh.json for a build, from nsh.base.json: what configure.ts writes and what the tests check the
// app's paths against (test/paths.test.ts), so the two can't drift apart.
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export type Base = {
    id: string;
    version: string;
    capabilities: { fs: { read: Array<string>; write: Array<string> } };
} & Record<string, unknown>;

export type Options = {
    version: string;
    /** dev: the throwaway sedge home (default: /tmp/sedge-nsh, or %TEMP%\sedge-nsh on Windows). */
    home?: string;
    /** The updater's public key, and a test build's fake release. */
    publicKey?: string;
    updaterUrl?: string;
};

/** A dev build's throwaway home when none is given, in this system's own form. */
export const defaultDevHome = () =>
    process.platform === 'win32' ? join(tmpdir(), 'sedge-nsh') : '/tmp/sedge-nsh';

export function manifest(base: Base, profile: 'dev' | 'release', options: Options) {
    const out = structuredClone(base);
    out.version = options.version;
    let dev: { home: string; appData: string } | undefined;
    if (profile === 'dev') {
        const home = options.home ?? defaultDevHome();
        // Never ~/.sedge: a home named .sedge only under the temp folder (the screenshots' demo).
        if (
            /[/\\]\.sedge[/\\]?$/.test(home) &&
            !home.startsWith('/tmp/') &&
            !home.startsWith(tmpdir())
        )
            throw new Error('A dev build runs on a throwaway home, never ~/.sedge.');
        const appData = join(home, 'desktop');
        dev = { home, appData };
        // Its own app id: a dev build's data directory, log and single instance are never an
        // installed Sedge's.
        out.id = `${base.id}.dev`;
        // The throwaway home instead of yours.
        const sessions = join(home, 'pi-agent', 'sessions');
        out.capabilities.fs.read = [appData, home, sessions];
        out.capabilities.fs.write = [appData, join(home, 'memory'), sessions];
    }
    // Updates: NSH's updater, from the GitHub release's signed manifest (latest.json), checked
    // with the public key in updater.pub (its secret signs the manifest in the release job).
    if (options.publicKey)
        out.updater = {
            ...(options.updaterUrl ? { url: options.updaterUrl } : { github: 'sedge-hq/sedge' }),
            publicKey: options.publicKey,
        };
    return { manifest: out, dev };
}
