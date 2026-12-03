import { describe, expect, it } from 'vitest';
import { checkFailedWords, updatesItself, updateWords } from '../src/update-words';

const found = { current: '0.17.7', latest: null, installMethod: 'standalone' };

describe('updates of the sedge in the background', () => {
    it('never calls the app’s own sedge the latest: it wasn’t asked', () => {
        // 0.17.7 said "You have the latest (0.17.7)" with 0.17.8 out.
        expect(updateWords({ ...found, installMethod: 'app' })).not.toMatch(/latest/);
        expect(updatesItself('app')).toBe(false);
    });

    it('says a check failed, and only otherwise that you have the latest', () => {
        expect(updateWords({ ...found, problem: 'no network' })).toBe("Couldn't check: no network");
        expect(updateWords(found)).toBe('You have the latest (0.17.7).');
        expect(updateWords({ ...found, latest: '0.17.8' })).toMatch(/^Version 0\.17\.8 is out/);
    });

    it('says what to do about a failed check, without addresses', () => {
        // What 0.17.8 showed in Settings while 0.17.9's desktop builds ran.
        const manifest = 'https://github.com/sedge-hq/sedge/releases/latest/download/latest.json';
        expect(checkFailedWords(`${manifest}: HTTP 404`)).toMatch(/isn't ready yet.*in an hour/);
        expect(checkFailedWords(`${manifest}: HTTP 503`)).toMatch(/error \(503\).*later/);
        expect(checkFailedWords(`${manifest}: dns error`)).toMatch(/internet connection/);
        // sedge's own check, of GitHub or npm.
        const api = 'https://api.github.com/repos/sedge-hq/sedge/releases/latest answered 403';
        expect(updateWords({ ...found, problem: api })).toMatch(/error \(403\)/);
        for (const problem of [`${manifest}: HTTP 404`, `${manifest}: dns error`, api])
            expect(checkFailedWords(problem)).not.toMatch(/https?:|HTTP/);
    });

    it('has a row for a sedge from the terminal, and for an older one that doesn’t say', () => {
        expect(['standalone', 'npm', 'bun', 'pnpm', undefined].every(updatesItself)).toBe(true);
        expect(updatesItself('source')).toBe(false);
    });
});
