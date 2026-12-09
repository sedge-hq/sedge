import { describe, expect, it } from 'vitest';
import { pickedNumber, splitMessage, toPlain, withChoices } from './format';

describe('Markdown on iMessage', () => {
    it('drops the marks and keeps the words', () => {
        expect(toPlain('**Done** and *soon* and _later_ and ~~not~~')).toBe(
            'Done and soon and later and not',
        );
        expect(toPlain('# Today\n- one\n* two')).toBe('Today\n• one\n• two');
    });

    it('keeps the address of a link after its words', () => {
        expect(toPlain('[the docs](https://sedge.sh)')).toBe('the docs (https://sedge.sh)');
        expect(toPlain('[https://sedge.sh](https://sedge.sh)')).toBe('https://sedge.sh');
    });

    it('leaves code, snake_case and arithmetic alone', () => {
        expect(toPlain('run `a **b** c`\n```sh\n**x**\n```')).toBe('run a **b** c\n**x**');
        expect(toPlain('my_var_name is 2 * 3 * 4')).toBe('my_var_name is 2 * 3 * 4');
    });

    it('splits a long message at line breaks', () => {
        const text = `${'a'.repeat(3000)}\n${'b'.repeat(3000)}`;
        expect(splitMessage(text)).toEqual(['a'.repeat(3000), 'b'.repeat(3000)]);
    });
});

describe('choices without buttons', () => {
    it('are a numbered list, and a number answers them', () => {
        expect(withChoices('Run it?', [{ label: 'Approve' }, { label: 'Deny' }])).toBe(
            'Run it?\n\n1. Approve\n2. Deny\n\nReply with a number.',
        );
        expect(pickedNumber('2', 2)).toBe(1);
        expect(pickedNumber(' #1. ', 2)).toBe(0);
        expect(pickedNumber('3', 2)).toBeUndefined();
        expect(pickedNumber('2 please', 2)).toBeUndefined();
    });
});
