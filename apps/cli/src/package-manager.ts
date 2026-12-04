import { selfCommand } from '@sedge-hq/core';

/**
 * pi installs its packages with npm, which few people have: without it, `sedge pi install` (and
 * the app's Extensions) failed with "Executable not found". The sedge binary is Bun, which installs
 * the same packages, so pi is given that instead: `sedge package-manager -- bun …`. pi reads the
 * name after `--` to know whose arguments to use.
 *
 * Your own `npmCommand` in pi's settings wins, and so does npm when it's there.
 */
export const installWithoutNpm = (settings: { getNpmCommand: () => Array<string> | undefined }) => {
    const own = settings.getNpmCommand;
    settings.getNpmCommand = function () {
        const chosen = own.call(this);
        if (chosen?.length || Bun.which('npm')) return chosen;
        return selfCommand('package-manager', '--', 'bun');
    };
};

/**
 * pi's npm calls in Bun's words: `npm view` is `bun info`, and installing asks the registry afresh. Bun
 * remembers what it said for a few minutes, so an update right after an install found nothing new.
 */
export const bunArgs = (args: ReadonlyArray<string>): ReadonlyArray<string> =>
    args[0] === 'view'
        ? ['info', ...args.slice(1)]
        : args[0] === 'install'
          ? [...args, '--no-cache']
          : args;

/** `sedge package-manager -- bun …`: this binary as Bun. Resolves to its exit code. */
export const runPackageManager = async (args: ReadonlyArray<string>) => {
    const after = args.indexOf('--');
    const rest = args.slice(after + 1);
    const proc = Bun.spawn(
        [process.execPath, ...bunArgs(rest[0] === 'bun' ? rest.slice(1) : rest)],
        {
            env: { ...process.env, BUN_BE_BUN: '1' },
            stdio: ['inherit', 'inherit', 'inherit'],
        },
    );
    return proc.exited;
};
