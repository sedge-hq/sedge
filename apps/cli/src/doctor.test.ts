import { ConnectionInfo } from '@sedge-hq/protocol';
import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { canWriteHome, diagnose, type Observed } from './doctor';

const signal = (fields: Partial<ConnectionInfo> & { name: string; status: string }) =>
    new ConnectionInfo({
        kind: 'probe',
        type: 'signal',
        running: true,
        instruction: null,
        ...fields,
    });

const base: Observed = {
    config: {
        model: 'anthropic/claude-opus-5-5:medium',
        connections: {
            ci: { kind: 'github-ci', settings: {}, agent: 'builds', model: 'openai/gpt-old' },
        },
    },
    home: { writable: true, path: '/home/me/.sedge' },
    daemon: { running: true, version: '0.16.0', pid: 42, current: true },
    connections: [],
    models: ['anthropic/claude-opus-5-5'],
    agents: [],
};

describe('sedge doctor', () => {
    it('accepts a new home without creating it and catches a file in the way', async () => {
        const parent = await mkdtemp(join(tmpdir(), 'sedge-doctor-'));
        try {
            const next = join(parent, 'new');
            const home = join(next, '.sedge');
            expect(await canWriteHome(home)).toBe(true);
            expect(existsSync(next)).toBe(false);
            await writeFile(next, 'occupied');
            expect(await canWriteHome(next)).toBe(false);
            expect(await canWriteHome(home)).toBe(false);
        } finally {
            await rm(parent, { recursive: true, force: true });
        }
    });

    it('fails what will break and passes what works', () => {
        const findings = diagnose({
            ...base,
            connections: [
                signal({ name: 'ci', status: 'failed, retrying in 8s: 401 Unauthorized' }),
                signal({ name: 'old', status: 'github is not installed', running: false }),
                signal({ name: 'kettle', status: 'ended: once', running: false, enabled: false }),
            ],
        });
        const failed = findings.filter((f) => f.level === 'fail').map((f) => f.text);
        expect(failed).toEqual([
            'old (probe): github is not installed.',
            'ci belongs to the agent "builds", which doesn\'t exist.',
            "ci is set to openai/gpt-old, which isn't a model you're logged in to; runs use the default instead.",
        ]);
        expect(findings.find((f) => f.text.startsWith('ci (probe)'))?.level).toBe('warn');
        // Turned off on purpose isn't a problem; the daemon's model (with a level) is one you have.
        expect(findings.find((f) => f.text.startsWith('kettle'))?.level).toBe('ok');
        expect(failed.some((text) => text.startsWith('the daemon'))).toBe(false);
    });

    it('says when the daemon is missing or out of date, and when no model is logged in', () => {
        expect(
            diagnose({ ...base, daemon: { running: false } }).find((f) => f.text.includes('daemon'))
                ?.level,
        ).toBe('warn');
        expect(
            diagnose({
                ...base,
                daemon: { running: true, version: '0.14.0', pid: 7, current: false },
            }).some((f) => f.text.includes('`sedge start` replaces it')),
        ).toBe(true);
        expect(
            diagnose({ ...base, models: [] }).some((f) => f.text.includes('No model is logged in')),
        ).toBe(true);
    });

    it('stops at a config that does not read', () => {
        expect(diagnose({ ...base, config: { error: 'Expected string' } })).toEqual([
            { level: 'fail', text: "The config doesn't read: Expected string" },
        ]);
    });
});
