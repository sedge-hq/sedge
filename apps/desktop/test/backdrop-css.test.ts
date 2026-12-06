import { describe, expect, it } from 'vitest';
import { darkInkOn, gradientCss, isGradient, isHex } from '../src/backdrop-css';

describe("a dashboard's own gradient", () => {
    it('runs a linear one along its angle, downwards unless told', () => {
        expect(gradientCss({ kind: 'linear', stops: ['#112233', '#445566'], angle: 45 })).toBe(
            'linear-gradient(45deg, #112233, #445566)',
        );
        expect(gradientCss({ kind: 'linear', stops: ['#112233', '#445566'] })).toBe(
            'linear-gradient(180deg, #112233, #445566)',
        );
    });

    it('centres a radial one where you put it', () => {
        expect(gradientCss({ kind: 'radial', stops: ['#ffffff', '#000000'], at: 'top left' })).toBe(
            'radial-gradient(circle at top left, #ffffff, #000000)',
        );
    });

    it('brings a conic one round to its first colour, so it has no seam', () => {
        expect(
            gradientCss({ kind: 'conic', stops: ['#ff0000', '#00ff00', '#0000ff'], angle: 90 }),
        ).toBe('conic-gradient(from 90deg at center, #ff0000, #00ff00, #0000ff, #ff0000)');
    });

    it('tells a colour from a gradient, and draws a pattern that shows on either', () => {
        expect(isHex('#1e2a3b')).toBe(true);
        expect(isHex('sage')).toBe(false);
        expect(isGradient({ kind: 'linear', stops: ['#000000', '#ffffff'] })).toBe(true);
        expect(isGradient('#1e2a3b')).toBe(false);
        expect(darkInkOn(['#f5f5f5', '#e0e8ff'])).toBe(true);
        expect(darkInkOn(['#101418', '#26324a'])).toBe(false);
    });
});
