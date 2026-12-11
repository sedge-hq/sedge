import type { SedgeConfig } from '@sedge-hq/core';
import { describe, expect, it } from 'vitest';
import { applyChanges, mergePatch } from './config-edit';

const config: SedgeConfig = {
    model: 'anthropic/claude-opus-5-5',
    limits: { runsPerHour: 30, dailyCost: 5 },
    permissions: { bash: 'ask', write: 'allow' },
    connections: { telegram: { kind: 'telegram', settings: {}, secrets: ['token'] } },
};

describe('changing settings from an app', () => {
    it('merges changes, removes a setting with null, and keeps the rest', () => {
        const applied = applyChanges(config, {
            limits: { dailyCost: 10, runsPerHour: null },
            dreaming: false,
        });
        expect(applied).toMatchObject({
            next: {
                model: 'anthropic/claude-opus-5-5',
                limits: { dailyCost: 10 },
                dreaming: false,
            },
            restart: ['dreaming'],
        });
        if ('next' in applied) {
            expect(applied.next.limits).not.toHaveProperty('runsPerHour');
            // What it didn't touch stays, connections included.
            expect(applied.next.connections).toEqual(config.connections);
        }
        expect(mergePatch({ a: { b: 1, c: 2 } }, { a: { c: null, d: [1] } })).toEqual({
            a: { b: 1, d: [1] },
        });
    });

    it('says which changes wait for a restart, and only when they changed', () => {
        expect(
            applyChanges(config, { sandbox: { enabled: true }, model: 'openai/gpt-6' }),
        ).toMatchObject({ restart: ['sandbox'] });
        // Permissions are read again at each tool call, so they apply at once.
        expect(applyChanges(config, { permissions: { bash: 'deny' } })).toMatchObject({
            restart: [],
        });
    });

    it('refuses what would break the config, unknown settings, and what has requests of its own', () => {
        expect(applyChanges(config, { permissions: { bash: 'sometimes' } })).toMatchObject({
            error: expect.stringMatching(/doesn't fit the config/),
        });
        expect(applyChanges(config, { limits: { dailyCost: 'lots' } })).toMatchObject({
            error: expect.stringMatching(/doesn't fit/),
        });
        expect(applyChanges(config, { limits: { dailyCots: 5 } })).toMatchObject({
            error: expect.stringMatching(/doesn't fit/),
        });
        expect(applyChanges(config, { modle: 'x' })).toMatchObject({
            error: expect.stringMatching(/no setting "modle"/),
        });
        expect(applyChanges(config, { connections: {} })).toMatchObject({
            error: expect.stringMatching(/Connect, UpdateSignal and Disconnect/),
        });
        expect(applyChanges(config, { accounts: {} })).toMatchObject({
            error: expect.stringMatching(/StartSignIn/),
        });
    });

    it("keeps the emoji sedge gives connectors, and refuses words and things that aren't connectors", () => {
        const applied = applyChanges(config, {
            icons: { 'kind:x-publisher': '🐦', 'account:x': '🗝️' },
        });
        expect(applied).toMatchObject({
            next: { icons: { 'kind:x-publisher': '🐦', 'account:x': '🗝️' } },
            restart: [],
        });
        if ('next' in applied)
            expect(
                applyChanges(applied.next, { icons: { 'kind:x-publisher': null } }),
            ).toMatchObject({
                next: { icons: { 'account:x': '🗝️' } },
            });
        expect(applyChanges(config, { icons: { 'kind:x-publisher': 'bird' } })).toMatchObject({
            error: expect.stringMatching(/isn't an icon/),
        });
        expect(applyChanges(config, { icons: { 'x-publisher': '🐦' } })).toMatchObject({
            error: expect.stringMatching(/isn't a connector/),
        });
    });
});
