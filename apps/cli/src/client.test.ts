import { describe, expect, it } from 'vitest';
import { daemonFor } from './client';

describe('the daemon that already runs', () => {
    const mine = { version: '0.17.8', protocol: 'a' };
    const running = (version: string, protocol: string | undefined) =>
        daemonFor(mine, { version, protocol }, false);

    it('is replaced when it is older, with the same protocol or another', () => {
        expect(running('0.17.7', 'a')).toBe('replace');
        expect(running('0.9.0', undefined)).toBe('replace');
    });

    it('is left alone when it is newer: an old sedge never takes the place of a new one', () => {
        expect(running('0.17.10', 'a')).toBe('use');
        expect(running('0.17.10', 'b')).toBe('too new');
    });

    it('is used when it is the same', () => {
        expect(running('0.17.8', 'a')).toBe('use');
    });

    it('from source, is replaced when the protocol changed', () => {
        const dev = { version: '0.0.0-dev', protocol: 'b' };
        expect(daemonFor(dev, { ...dev, protocol: 'a' }, true)).toBe('replace');
        expect(daemonFor(dev, dev, true)).toBe('use');
    });
});
