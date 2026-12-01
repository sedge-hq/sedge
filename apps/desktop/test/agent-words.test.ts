import { describe, expect, it } from 'vitest';
import {
    budgetShare,
    describe as words,
    numberOrNull,
    shown,
    toggled,
    usageWords,
    withKey,
    withSignalKey,
} from '../src/agent-words';

describe("an agent's page", () => {
    it("says when a setting is sedge's, and what sedge's is", () => {
        expect(words(shown(undefined, 'ask'), (p) => p)).toBe("uses sedge's (ask)");
        expect(words(shown(null, 'ask'), (p) => p)).toBe("uses sedge's (ask)");
        expect(words(shown('deny', 'ask'), (p) => p)).toBe('deny');
    });

    it('changes one key of a setting and keeps the rest; Reset of the last clears it', () => {
        expect(withKey({ bash: 'ask', write: 'allow' }, 'bash', 'deny')).toEqual({
            bash: 'deny',
            write: 'allow',
        });
        expect(withKey({ bash: 'ask', write: 'allow' }, 'bash', null)).toEqual({ write: 'allow' });
        expect(withKey({ bash: 'ask' }, 'bash', null)).toBeNull();
        expect(withSignalKey({ bash: 'ask', signals: { bash: 'deny' } }, 'bash', null)).toEqual({
            bash: 'ask',
        });
    });

    it("never takes a core tool away, and lists only what's picked", () => {
        expect(toggled({ deny: ['bash'] }, 'except', 'send_message')).toEqual({ deny: ['bash'] });
        expect(toggled({ deny: ['bash'] }, 'except', 'bash')).toEqual({ deny: [] });
        expect(toggled({ allow: ['read'] }, 'only', 'grep')).toEqual({ allow: ['read', 'grep'] });
        expect(toggled({ allow: ['read'] }, 'all', 'grep')).toBeNull();
    });

    it("shows today's use against its own budget", () => {
        const today = { tokens: 12_400, cost: 0.31 };
        expect(usageWords(today, { dailyTokens: 50_000, dailyCost: 2 })).toBe(
            '12,400 of 50,000 tokens · $0.31 of $2.00 today',
        );
        expect(usageWords(today, null)).toBe('12,400 tokens · $0.31 today');
        expect(budgetShare(today, { dailyCost: 0.5 })).toBeCloseTo(0.62);
        expect(budgetShare(today, null)).toBeNull();
    });

    it('takes an empty limit as sedge’s, and refuses what isn’t a number', () => {
        expect(numberOrNull('')).toBeNull();
        expect(numberOrNull(' 20 ')).toBe(20);
        expect(numberOrNull('lots')).toBe('bad');
    });
});
