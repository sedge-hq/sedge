// nsh.json for a build, from nsh.base.json: what configure.ts writes and what the tests check the
// app's paths against (test/paths.test.ts), so the two can't drift apart.
import { join } from 'node:path';

export type Base = {
    version: string;
    capabilities: { fs: { read: Array<string>; write: Array<string> } };
} & Record<string, unknown>;

export type Options = {
    version: string;
    /** dev: the throwaway sedge home. */
    home?: string;
    /** The updater's public key, and a test build's fake release. */
    publicKey?: string;
    updaterUrl?: string;
};

export function manifest(base: Base, profile: 'dev' | 'release', options: Options) {
    const out = structuredClone(base);
    out.version = options.version;
    let appData: string | undefined;
    if (profile === 'dev') {
        const home = options.home ?? '/tmp/sedge-nsh';
        if (home.endsWith('/.sedge'))
            throw new Error('A dev build runs on a throwaway home, never ~/.sedge.');
        appData = join(home, 'desktop');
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
    return { manifest: out, appData };
}
