import { describe, expect, it } from 'vitest';
import { listedPackages, packageName, settingsPackages } from '../src/pi-packages';

describe('installed pi packages', () => {
    it("reads them from pi's settings, as sources or as objects with one", () => {
        const settings = JSON.stringify({
            defaultProvider: 'anthropic',
            packages: [
                'npm:pi-web-search@1.2.0',
                { source: 'git:github.com/acme/pi-review', extensions: ['review.ts'] },
                'npm:pi-web-search@1.2.0',
                { autoload: true },
            ],
        });
        expect(settingsPackages(settings)).toEqual([
            'npm:pi-web-search@1.2.0',
            'git:github.com/acme/pi-review',
        ]);
        expect(packageName('npm:pi-web-search@1.2.0')).toBe('pi-web-search');
    });

    it('distinguishes an empty package list from settings that need the pi list fallback', () => {
        expect(settingsPackages('{"defaultProvider": "openai"}')).toEqual([]);
        expect(settingsPackages('{ not json')).toBeNull();
    });

    it("reads them from `pi list`'s output when it has to", () => {
        const output =
            'User packages:\n  npm:pi-web-search\n    /home/me/.pi/agent/npm/pi-web-search\n';
        expect(listedPackages(output)).toEqual(['npm:pi-web-search']);
    });
});
