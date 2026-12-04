import { expect, test } from 'vitest';
import { listedPackages, packageName, pastedSource } from './pi-packages';

test('only the packages are listed, not the headings or the folders they are in', () => {
    const output = [
        'User packages:',
        '  npm:@a/fast@1.2.0',
        '    /home/x/.pi/agent/npm/node_modules/@a/fast',
        '  git:github.com/a/b (filtered)',
        '    /home/x/.pi/agent/git/github.com/a/b',
        '',
    ].join('\n');
    expect(listedPackages(output)).toEqual(['npm:@a/fast@1.2.0', 'git:github.com/a/b']);
    expect(listedPackages('No packages installed.\n')).toEqual([]);
});

test('a source is shown by its package name, scope and all', () => {
    expect(packageName('npm:@a/fast@1.2.0')).toBe('@a/fast');
    expect(packageName('npm:@a/fast')).toBe('@a/fast');
    expect(packageName('npm:fast@latest')).toBe('fast');
});

test("the command from a package's page installs it; words are a search", () => {
    expect(pastedSource('$ pi install npm:@a/fast')).toBe('npm:@a/fast');
    expect(pastedSource('sedge pi install git:github.com/a/b')).toBe('git:github.com/a/b');
    expect(pastedSource('https://github.com/a/b')).toBe('https://github.com/a/b');
    expect(pastedSource('web search')).toBeUndefined();
    expect(pastedSource('npm: two words')).toBeUndefined();
});
