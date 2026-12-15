import { describe, expect, it } from 'vitest';
import { READING, sources } from './sources';

// NSH parses style strings itself and drops what it can't read, with only a warning in the log
// (0.17.4: `invalid value for style maskImage` for a gradient with calc()). It exposes no
// validator to run here, so this keeps out the CSS it is known not to take.
const UNSUPPORTED: Array<[RegExp, string]> = [
    [/calc\(/, 'calc()'],
    [/var\(--/, 'CSS variables'],
    [/\b\d+(\.\d+)?(vw|vh|vmin|vmax|ch|ex)\b/, 'viewport or font-relative units'],
];

describe('components', { timeout: READING }, () => {
    // A component's body runs once. `const primary = props.tone === 'primary'` there kept a button
    // green after you picked another one: what depends on a prop has to be a function.
    it("don't work something out from a prop once and keep it", async () => {
        const found: string[] = [];
        for (const { file, text } of await sources()) {
            const lines = text.split('\n');
            lines.forEach((line, i) => {
                if (/^    const \w+ = !*props\.\w+ (===|!==|[<>]=?|\?) /.test(line))
                    found.push(`${file}:${i + 1}: ${line.trim()}`);
            });
        }
        expect(found).toEqual([]);
    });
});

/**
 * Web pages' CSS, not NSH styles: an app's page (app-page.ts), ui-sdk's (ui-sdk.gen.ts) and sedge's
 * page blocks (page-kit.gen.ts).
 */
const WEB = /(^|[\\/])(app-page\.ts|ui-sdk\.gen\.ts|page-kit\.gen\.ts)$/;

describe('style values', { timeout: READING }, () => {
    it('use only what NSH parses', async () => {
        const found: string[] = [];
        for (const { file, text } of await sources()) {
            if (WEB.test(file)) continue;
            const lines = text.split('\n');
            lines.forEach((line, i) => {
                const code = line.trim();
                if (/^(\/\/|\*|\/\*)/.test(code)) return;
                // Only string literals: a style value is one.
                for (const literal of code.match(/'[^']*'|"[^"]*"|`[^`]*`/g) ?? [])
                    for (const [pattern, what] of UNSUPPORTED)
                        if (pattern.test(literal))
                            found.push(`${file}:${i + 1}: ${what} in ${literal}`);
            });
        }
        expect(found).toEqual([]);
    });
});

describe('the look', { timeout: READING }, () => {
    // A corner written as a number drifts: the same kind of thing ends up 4, 6, 7 or 8 round in
    // different screens. Each corner is one of theme.ts's roles, so changing a role changes them all.
    it('takes every corner from R', async () => {
        const found: string[] = [];
        for (const { file, text } of await sources()) {
            if (WEB.test(file)) continue;
            text.split('\n').forEach((line, i) => {
                const m = /\b(border\w*Radius):\s*([^,}]+)/.exec(line);
                if (m && !/^R\.(xs|sm|md|lg)$|^R\.round\(/.test(m[2]!.trim()))
                    found.push(`${file}:${i + 1}: ${m[1]}: ${m[2]!.trim()}`);
            });
        }
        expect(found).toEqual([]);
    });

    // Sedge's green and the red for failures are named in theme.ts; written out, they drift too.
    it('names its green and red instead of writing them out', async () => {
        const found: string[] = [];
        for (const { file, text } of await sources()) {
            if (WEB.test(file) || /(theme|tokens)\.ts$/.test(file)) continue;
            text.split('\n').forEach((line, i) => {
                if (
                    /#3fb950|#1a7f37|#e5534b|rgba\(63,\s*185,\s*80|rgba\(229,\s*83,\s*75/i.test(
                        line,
                    )
                )
                    found.push(`${file}:${i + 1}: ${line.trim()}`);
            });
        }
        expect(found).toEqual([]);
    });
});
