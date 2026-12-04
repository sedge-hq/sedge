import { afterEach, expect, test, vi } from 'vitest';
import { bunArgs, installWithoutNpm } from './package-manager';

afterEach(() => vi.restoreAllMocks());

const settings = (own?: Array<string>) => {
    const found = { getNpmCommand: () => own };
    installWithoutNpm(found);
    return found.getNpmCommand();
};

test('without npm, pi installs packages with sedge itself, as bun', () => {
    vi.spyOn(Bun, 'which').mockReturnValue(null);
    const command = settings();
    expect(command?.[0]).toBe(process.execPath);
    // pi reads the name after `--` to know whose arguments to use.
    expect(command?.slice(-3)).toEqual(['package-manager', '--', 'bun']);
});

test('npm is used when it is there, and your own npmCommand before either', () => {
    vi.spyOn(Bun, 'which').mockReturnValue('/usr/local/bin/npm');
    expect(settings()).toBeUndefined();
    vi.spyOn(Bun, 'which').mockReturnValue(null);
    expect(settings(['mise', 'exec', '--', 'npm'])).toEqual(['mise', 'exec', '--', 'npm']);
});

test("npm's view is bun's info, so updates are found", () => {
    expect(bunArgs(['view', 'pi-foo', 'version', '--json'])).toEqual([
        'info',
        'pi-foo',
        'version',
        '--json',
    ]);
    expect(bunArgs(['uninstall', 'pi-foo'])).toEqual(['uninstall', 'pi-foo']);
});

test('an install asks the registry afresh, so an update is not missed', () => {
    expect(bunArgs(['install', 'pi-foo@latest'])).toEqual([
        'install',
        'pi-foo@latest',
        '--no-cache',
    ]);
});
