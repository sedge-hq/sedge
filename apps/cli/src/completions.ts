import { selfCommand, type SedgePaths, VERSION } from '@sedge-hq/core';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** The man page the installer writes, where `man` finds it beside ~/.sedge/bin. */
const manPagePath = (paths: SedgePaths) => join(paths.home, 'share', 'man', 'man1', 'sedge.1');

/** The completion scripts and the man page sedge (or its installer) wrote, and what writes each. */
const scripts = (paths: SedgePaths): Record<string, ReadonlyArray<string>> => ({
    [join(paths.home, 'completions', 'sedge.zsh')]: ['completions', 'zsh'],
    [join(paths.home, 'completions', 'sedge.bash')]: ['completions', 'bash'],
    [join(homedir(), '.config', 'fish', 'completions', 'sedge.fish')]: ['completions', 'fish'],
    [manPagePath(paths)]: ['manual', '--roff'],
});

/**
 * After an update, the completion scripts and the man page the installer wrote describe the old
 * version: rewrite the ones that are there, once per version. Every other start costs one small
 * read.
 */
export const refreshCompletions = (paths: SedgePaths) => {
    const stamp = join(paths.home, 'completions', '.version');
    if (!existsSync(join(paths.home, 'completions'))) return;
    try {
        if (readFileSync(stamp, 'utf8').trim() === VERSION) return;
    } catch {
        // No stamp yet: write the scripts and one.
    }
    for (const [file, args] of Object.entries(scripts(paths))) {
        if (!existsSync(file)) continue;
        const made = Bun.spawnSync(selfCommand(...args), {
            stdout: 'pipe',
            stderr: 'ignore',
        });
        const text = made.stdout.toString();
        if (made.exitCode !== 0 || !text) continue;
        // A new file renamed into place: a shell (or man) reading meanwhile gets the old or the new.
        writeFileSync(`${file}.tmp`, text);
        renameSync(`${file}.tmp`, file);
    }
    writeFileSync(stamp, VERSION);
};
