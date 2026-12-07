import { describe, expect, it } from 'vitest';
import { lookProblems } from './apps';

describe("an app's icon", () => {
    it('takes any emoji the picker offers, flags and keycaps too', () => {
        for (const icon of ['🎹', '♟️', '🇯🇵', '1️⃣', '👩🏽‍💻', '🏳️‍🌈'])
            expect(lookProblems({ icon }), icon).toEqual([]);
    });

    it('refuses a word, which would show as text', () => {
        expect(lookProblems({ icon: 'music' })).toHaveLength(1);
        expect(lookProblems({ icon: 'calendar 📅' })).toHaveLength(1);
    });

    it('takes any colour written as #rrggbb', () => {
        expect(lookProblems({ color: '#1a2b3c' })).toEqual([]);
        expect(lookProblems({ color: 'teal' })).toHaveLength(1);
    });
});
