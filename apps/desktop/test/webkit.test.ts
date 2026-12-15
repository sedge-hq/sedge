import { describe, expect, test, vi } from 'vitest';
vi.mock('nsh', () => ({
    signal<T>(value: T) {
        const read = () => value;
        read.set = (next: T) => void (value = next);
        return read;
    },
    untracked: <T>(read: () => T) => read(),
}));
const { webKitSupport } = await import('../src/webkit');

describe('opening Linux apps and terminals without taking down the window', () => {
    test('restored tiles share one check and wait until the sandbox really starts', async () => {
        let finish!: (code: number) => void;
        const result = new Promise<number>((resolve) => (finish = resolve));
        const run = vi.fn(async () => ({ code: await result, stdout: '', stderr: '' }));
        const views = webKitSupport('linux', run);
        const loading = views.check();
        await views.check();
        expect(views.ready()).toBe(false);
        expect(views.blocked()).toBe(false);
        expect(run).toHaveBeenCalledOnce();
        expect(run).toHaveBeenCalledWith(
            '/usr/bin/bwrap',
            expect.arrayContaining(['--unshare-user']),
            expect.anything(),
        );
        finish(0);
        await loading;
        expect(views.ready()).toBe(true);
        await views.check();
        expect(run).toHaveBeenCalledOnce();
    });
    test.each([1, null, 'missing'])(
        'a denial, timeout or missing executable offers a retry (%s)',
        async (code) => {
            let fixed = false;
            const views = webKitSupport('linux', async () => {
                if (fixed) return { code: 0, stderr: '', stdout: '' };
                if (typeof code === 'string') throw new Error('missing');
                return { code, stderr: '', stdout: '' };
            });
            await views.check();
            expect(views.ready()).toBe(false);
            expect(views.blocked()).toBe(true);
            fixed = true;
            await views.check();
            expect(views.ready()).toBe(false);
            await views.check(true);
            expect(views.ready()).toBe(true);
            expect(views.blocked()).toBe(false);
        },
    );
    test.each(['macos', 'windows'])(
        '%s can show a page immediately without a Linux helper',
        async (os) => {
            const run = vi.fn();
            const views = webKitSupport(os, run);
            expect(views.ready()).toBe(true);
            await views.check();
            expect(run).not.toHaveBeenCalled();
        },
    );
});
