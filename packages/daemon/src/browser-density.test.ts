import { describe, expect, it } from 'vitest';
import { withDensity } from './browser';

describe("the Browser pane's sharpness", () => {
    it("sets a viewport at the screen's density, so the live view isn't blurry", () => {
        // At 1, a viewport's own scale would replace the browser's real 2x, and frames come at 1x.
        expect(withDensity(['set', 'viewport', '1556', '1001'], '2')).toEqual([
            'set',
            'viewport',
            '1556',
            '1001',
            '2',
        ]);
    });

    it('leaves a viewport that names its scale, other commands, and a 1x screen alone', () => {
        expect(withDensity(['set', 'viewport', '800', '600', '3'], '2')).toEqual([
            'set',
            'viewport',
            '800',
            '600',
            '3',
        ]);
        expect(withDensity(['open', 'https://example.com'], '2')).toEqual([
            'open',
            'https://example.com',
        ]);
        expect(withDensity(['set', 'viewport', '800', '600'], '1')).toEqual([
            'set',
            'viewport',
            '800',
            '600',
        ]);
    });
});
