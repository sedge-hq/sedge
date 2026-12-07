import { describe, expect, it } from 'vitest';
import { cleanTitle, fallbackTitle, isShort } from './triage';

describe('chat titles', () => {
    it("turn a small model's answer into a clean one-line title", () => {
        expect(cleanTitle('Title: "Sedge species question".')).toBe('Sedge species question');
        expect(cleanTitle('\n  **Deploy failing on main**  \nextra line')).toBe(
            'Deploy failing on main',
        );
        expect(cleanTitle('a'.repeat(80))).toHaveLength(60);
    });

    it('fall back to the first words of the message when no model can name it', () => {
        expect(fallbackTitle('hey')).toBe('hey');
        expect(fallbackTitle('# Plan\nmore')).toBe('Plan');
        expect(
            fallbackTitle(
                'In two sentences, what is a sedge plant? Then run uname -s with bash and say the result.',
            ),
        ).toBe('In two sentences, what is a sedge…');
        expect(fallbackTitle('   ')).toBe('New chat');
    });
});

describe('a short first message', () => {
    it('is its own title, so a word like "test" is never renamed in another language', () => {
        expect(isShort('test')).toBe(true);
        expect(isShort('fix the build')).toBe(true);
        expect(isShort('please fix the build today')).toBe(false);
        expect(isShort('two\nlines')).toBe(false);
        expect(fallbackTitle('test')).toBe('test');
    });
});
