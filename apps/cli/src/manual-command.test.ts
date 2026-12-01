import { manualParts } from '@sedge-hq/core/manual';
import { describe, expect, it } from 'vitest';
import { manualJson } from './manual-command';

describe('sedge manual --json, for the desktop app', () => {
    const parts = manualParts();

    it('lists the pages and sections with no query', () => {
        const { parts: listed } = manualJson(parts, '') as {
            parts: Array<{ id: string; title: string }>;
        };
        expect(listed.some((p) => p.id === 'desktop' && p.title === 'Desktop app')).toBe(true);
        expect(listed.every((p) => !p.id.includes('/'))).toBe(true);
    });

    it('reads a part in full by its id', () => {
        const { part } = manualJson(parts, 'desktop') as { part: { full: string } };
        expect(part.full).toContain('## Install');
    });

    it('finds the parts that match words, best first', () => {
        const { hits } = manualJson(parts, 'throttle a signal') as {
            hits: Array<{ id: string; text: string }>;
        };
        expect(hits.length).toBeGreaterThan(0);
        expect(hits[0]!.id).toMatch(/channels-and-signals/);
    });
});
