import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { runInBackground } from './background';

describe.skipIf(process.platform === 'win32')('a background command', () => {
    it('says how it ended, with the end of its output', async () => {
        const ended = await runInBackground(
            ['/bin/sh', '-c', 'for i in 1 2 3; do echo line $i; done; echo oops >&2; exit 3'],
            tmpdir(),
            10_000,
        );
        expect(ended).toMatchObject({ code: 3, timedOut: false });
        expect(ended.tail).toContain('line 3');
        expect(ended.tail).toContain('oops');
    });

    it('keeps only the end of a long output, and stops at its timeout', async () => {
        const long = await runInBackground(['/bin/sh', '-c', 'seq 1 5000'], tmpdir(), 10_000, 100);
        expect(long.tail.length).toBeLessThanOrEqual(100);
        expect(long.tail.endsWith('5000')).toBe(true);
        const slow = await runInBackground(['/bin/sh', '-c', 'sleep 30'], tmpdir(), 300);
        expect(slow.timedOut).toBe(true);
        expect(slow.ms).toBeLessThan(5000);
    });
});
