import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const here = join(import.meta.dirname, '..');

// NSH parses style strings itself and drops what it can't read, with only a warning in the log
// (0.17.4: `invalid value for style maskImage` for a gradient with calc()). It exposes no
// validator to run here, so this keeps out the CSS it is known not to take.
const UNSUPPORTED: Array<[RegExp, string]> = [
    [/calc\(/, 'calc()'],
    [/var\(--/, 'CSS variables'],
    [/\b\d+(\.\d+)?(vw|vh|vmin|vmax|ch|ex)\b/, 'viewport or font-relative units'],
];

const sources = async () => [
    'App.tsx',
    ...(await readdir(join(here, 'src'), { recursive: true }))
        .filter((f) => /\.tsx?$/.test(f))
        .map((f) => join('src', f)),
];

describe('components', () => {
    // A component's body runs once. `const primary = props.tone === 'primary'` there kept a button
    // green after you picked another one: what depends on a prop has to be a function.
    it("don't work something out from a prop once and keep it", async () => {
        const found: string[] = [];
        for (const file of await sources()) {
            const lines = (await Bun.file(join(here, file)).text()).split('\n');
            lines.forEach((line, i) => {
                if (/^    const \w+ = !*props\.\w+ (===|!==|[<>]=?|\?) /.test(line))
                    found.push(`${file}:${i + 1}: ${line.trim()}`);
            });
        }
        expect(found).toEqual([]);
    });
});

describe('style values', () => {
    it('use only what NSH parses', async () => {
        const found: string[] = [];
        for (const file of await sources()) {
            const lines = (await Bun.file(join(here, file)).text()).split('\n');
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
