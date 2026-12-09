import { describe, expect, it } from 'vitest';
import { memoAuthState } from './auth';

const memo = () => {
    const values = new Map<string, string>();
    return {
        get: async (key: string) => values.get(key),
        set: async (key: string, value: string) => void values.set(key, value),
    };
};

describe('the link to your WhatsApp', () => {
    it('comes back after a restart, keys and all, and is forgotten once unlinked', async () => {
        const kept = memo();
        const first = await memoAuthState(kept);
        await first.saveCreds();
        await first.state.keys.set({ session: { 'a.0': new Uint8Array([1, 2, 3]) } });

        const again = await memoAuthState(kept);
        expect(Buffer.from(again.state.creds.noiseKey.private)).toEqual(
            Buffer.from(first.state.creds.noiseKey.private),
        );
        const { 'a.0': session } = await again.state.keys.get('session', ['a.0']);
        expect([...(session as Uint8Array)]).toEqual([1, 2, 3]);

        await again.state.keys.set({ session: { 'a.0': null } });
        expect(await (await memoAuthState(kept)).state.keys.get('session', ['a.0'])).toEqual({});

        await again.unlink();
        const fresh = await memoAuthState(kept);
        expect(Buffer.from(fresh.state.creds.noiseKey.private)).not.toEqual(
            Buffer.from(first.state.creds.noiseKey.private),
        );
    });
});
