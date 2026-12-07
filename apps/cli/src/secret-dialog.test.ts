import type { ExtensionContext } from '@earendil-works/pi-coding-agent';
import { readSecretInputTitle } from '@sedge-hq/core';
import { afterEach, describe, expect, it } from 'vitest';
import { askSecret } from './secret-dialog';

/** A desktop chat's context: pi in RPC mode, where a custom dialog can't be drawn. */
const rpc = (answer: string | undefined) => {
    const asked: string[] = [];
    const ctx = {
        mode: 'rpc',
        ui: {
            input: async (title: string) => {
                asked.push(title);
                return answer;
            },
            custom: async () => undefined,
        },
    } as unknown as ExtensionContext;
    return { ctx, asked };
};

afterEach(() => {
    delete process.env.SEDGE_SECRET_INPUT;
});

describe('a secret asked for in a desktop chat', () => {
    it('reaches the hidden field the app shows, and comes back to the tool', async () => {
        process.env.SEDGE_SECRET_INPUT = '1';
        const { ctx, asked } = rpc('  tok-123  ');
        const value = await askSecret(ctx, 'Token for bugs', 'Senders give it as a bearer token.');
        expect(value).toBe('tok-123');
        expect(asked).toHaveLength(1);
        expect(readSecretInputTitle(asked[0]!)).toEqual({
            title: 'Token for bugs',
            detail: 'Senders give it as a bearer token.',
            optional: false,
        });
    });

    it("isn't shown as a plain text question by another program driving sedge", async () => {
        const { ctx, asked } = rpc('typed in the clear');
        expect(await askSecret(ctx, 'Token for bugs')).toBeUndefined();
        expect(asked).toEqual([]);
    });

    it('is cancelled when the field is closed', async () => {
        process.env.SEDGE_SECRET_INPUT = '1';
        expect(await askSecret(rpc(undefined).ctx, 'Token for bugs')).toBeUndefined();
    });
});
