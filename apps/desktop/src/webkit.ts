import { signal, untracked } from 'nsh';
import type { run } from './run';
import type { Os } from './paths';

export const linuxSetup = 'https://sedge.sh/docs/desktop#linux';
export const webKitProblem = 'Linux couldn’t start the WebKit sandbox.';

/**
 * A failure to spawn WebKit's sandbox aborts the entire GTK process before a
 * WebView can report onError. Try the same user namespace in a child first.
 * One check covers all the tiles opening together, including on session restore.
 */
export function webKitSupport(os: Os, execute: typeof run) {
    const status = signal<'idle' | 'checking' | 'ready' | 'blocked'>(
        os === 'linux' ? 'idle' : 'ready',
    );
    async function check(retry = false) {
        const before = untracked(() => status());
        if (before !== 'idle' && !(retry && before === 'blocked')) return;
        status.set('checking');
        try {
            const { code } = await execute(
                '/usr/bin/bwrap',
                ['--unshare-user', '--ro-bind', '/', '/', '--', '/usr/bin/true'],
                { timeoutMs: 5000 },
            );
            status.set(code === 0 ? 'ready' : 'blocked');
        } catch {
            status.set('blocked');
        }
    }
    return { check, ready: () => status() === 'ready', blocked: () => status() === 'blocked' };
}
