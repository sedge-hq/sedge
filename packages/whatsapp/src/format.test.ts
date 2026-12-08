import { describe, expect, it } from 'vitest';
import { pickedNumber, splitMessage, toWhatsApp, withChoices } from './format';

describe('Markdown on WhatsApp', () => {
    it("uses WhatsApp's own marks for bold, italic, strike, headings and lists", () => {
        expect(toWhatsApp('**Done** and *soon* and ~~not~~')).toBe('*Done* and _soon_ and ~not~');
        expect(toWhatsApp('# Today\n- one\n- two')).toBe('*Today*\n• one\n• two');
        expect(toWhatsApp('[the docs](https://sedge.sh)')).toBe('the docs (https://sedge.sh)');
    });

    it('leaves code as it is', () => {
        expect(toWhatsApp('run `a **b** c`\n```\n**x**\n```')).toBe(
            'run `a **b** c`\n```\n**x**\n```',
        );
    });

    it('splits a long message at line breaks', () => {
        const text = `${'a'.repeat(3000)}\n${'b'.repeat(3000)}`;
        expect(splitMessage(text)).toEqual(['a'.repeat(3000), 'b'.repeat(3000)]);
    });
});

describe('choices without buttons', () => {
    it('are a numbered list, and a number answers them', () => {
        expect(withChoices('Run it?', [{ label: 'Approve' }, { label: 'Deny' }])).toBe(
            'Run it?\n\n1. Approve\n2. Deny\n\n_Reply with a number._',
        );
        expect(pickedNumber('2', 2)).toBe(1);
        expect(pickedNumber(' #1. ', 2)).toBe(0);
        expect(pickedNumber('3', 2)).toBeUndefined();
        expect(pickedNumber('2 please', 2)).toBeUndefined();
    });
});
