import { sedgePaths } from '@sedge-hq/core';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Keychain, missingSecrets, openSecretStore } from './secrets';

/** A keychain in memory, never yours; `broken` uses of it fail first. */
const keychain = (broken = 0) => {
    const kept = new Map<string, string>();
    let uses = 0;
    const use = () => {
        if (uses++ < broken) throw new Error('the keychain is busy');
    };
    return {
        kept,
        api: {
            get: async ({ name }: { name: string }) => (use(), kept.get(name) ?? null),
            set: async ({ name, value }: { name: string; value: string }) => (
                use(),
                void kept.set(name, value)
            ),
            delete: async ({ name }: { name: string }) => (use(), kept.delete(name)),
        } as unknown as Keychain,
    };
};

describe('where secrets are kept', () => {
    let paths: ReturnType<typeof sedgePaths>;
    beforeEach(async () => {
        vi.stubEnv('SEDGE_SECRET_STORE', '');
        const home = await mkdtemp(join(tmpdir(), 'sedge-secrets-'));
        paths = { ...sedgePaths(), home, secrets: join(home, 'secrets.json') };
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });
    afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
    });

    // Taken for "no keychain", telegram starts with "Missing key at ["token"]" until the next start.
    it('still finds the token when the keychain fails for a moment at the start', async () => {
        const k = keychain(2);
        k.kept.set('telegram.token', '1:abc');
        const store = await openSecretStore(paths, k.api, 1);
        expect(store.backend).toBe('keychain');
        expect(await store.get('telegram.token')).toBe('1:abc');
    });

    it('leaves nothing of its check behind', async () => {
        const k = keychain();
        await openSecretStore(paths, k.api, 1);
        expect([...k.kept.keys()]).toEqual([]);
    });

    it('keeps them in the file, and says so, where there is no keychain', async () => {
        const store = await openSecretStore(paths, keychain(Infinity).api, 1);
        expect(store.backend).toBe('file');
        expect(vi.mocked(console.warn).mock.calls[0]![0]).toContain('the keychain is busy');
        await store.set('telegram.token', '1:abc');
        expect(await store.get('telegram.token')).toBe('1:abc');
    });

    // It was 'Missing key at ["token"]', which says neither what's wrong nor what to do.
    it('says what to do about a token that is missing', () => {
        expect(missingSecrets(['token'], 'file')).toMatch(
            /^its token isn't there\..*restart sedge/,
        );
        expect(missingSecrets(['id', 'token'], 'keychain')).toBe(
            "its id and token aren't in the keychain. Disconnect it and connect it again",
        );
    });
});
