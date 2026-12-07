import { describe, expect, it } from 'vitest';
import { CONTENT_POLICY, pageDocument } from '../src/app-page';

const policy = (doc: string) =>
    Object.fromEntries(
        (/Content-Security-Policy" content="([^"]+)"/.exec(doc)?.[1] ?? '')
            .split(';')
            .map((d) => d.trim().split(/\s+/))
            .map(([name, ...values]) => [name, values]),
    ) as Record<string, string[]>;

describe("an app page's content policy", () => {
    const doc = pageDocument({
        html: '<p>Hi</p>',
        app: { name: 'x', title: 'X' },
        theme: 'dark',
        view: 'page',
        own: false,
        uiSdk: { js: '', css: '' },
    });
    const p = policy(doc);

    it('lets it load scripts, styles, fonts, WebAssembly, workers and fetches from anywhere', () => {
        expect(doc).toContain(CONTENT_POLICY);
        expect(p['script-src']).toEqual(
            expect.arrayContaining(['*', "'unsafe-inline'", "'wasm-unsafe-eval'"]),
        );
        for (const kind of ['style-src', 'font-src', 'img-src', 'connect-src', 'worker-src'])
            expect(p[kind] ?? p['default-src']).toContain('*');
        expect(p['worker-src']).toContain('blob:');
    });

    it("can't take the window away from sedge's bridge: no <base>, form posts or plugins", () => {
        expect(p['base-uri']).toEqual(["'none'"]);
        expect(p['form-action']).toEqual(["'none'"]);
        expect(p['object-src']).toEqual(["'none'"]);
    });
});
