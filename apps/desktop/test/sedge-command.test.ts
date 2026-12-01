import { describe, expect, it } from 'vitest';
import { formatSedgeHelp, SEDGE_HELP, SEDGE_TABS } from '../../../packages/core/src/sedge-help';
import { isAligned, tabPage } from '../src/sedge-pages';
import { suggestionsFor } from '../src/suggestions';

describe('/sedge in the app', () => {
    it('opens the page each dashboard tab is on', () => {
        expect(tabPage('')).toEqual({ screen: 'activity', tab: 'Inbox' });
        expect(tabPage('runs')).toEqual({ screen: 'activity', tab: 'Runs' });
        expect(tabPage('memory')).toEqual({ screen: 'memory' });
        expect(tabPage('agents', 'reviewer')).toEqual({ screen: 'agent', agent: 'reviewer' });
        for (const tab of SEDGE_TABS) expect(tabPage(tab).screen).toBeTruthy();
    });

    it('shows the same commands the TUI prints, grouped', () => {
        expect(SEDGE_HELP.groups.map((g) => g.heading)).toEqual([
            'Look',
            'Give work',
            'Answer requests',
            null,
        ]);
        const text = formatSedgeHelp();
        for (const group of SEDGE_HELP.groups)
            for (const [command] of group.rows) expect(text).toContain(`  ${command}`);
        expect(text.endsWith(SEDGE_HELP.example)).toBe(true);
    });
});

describe('text in columns', () => {
    it('is drawn in monospace only when it lines up with spaces', () => {
        expect(isAligned(formatSedgeHelp())).toBe(true);
        expect(isAligned('Installed @sedge-hq/local.\nNow connect one.')).toBe(false);
    });
});

describe('an empty conversation', () => {
    it('suggests a few varied first messages, the ones that fit what is connected first', () => {
        const plain = suggestionsFor('main', []);
        expect(plain.length).toBeGreaterThanOrEqual(4);
        expect(plain.length).toBeLessThanOrEqual(6);
        expect(new Set(plain).size).toBe(plain.length);
        const fitted = suggestionsFor('main', [{ name: 'reports', kind: 'files', type: 'signal' }]);
        expect(fitted[0]).toBe('What changed in reports today?');
    });
});
