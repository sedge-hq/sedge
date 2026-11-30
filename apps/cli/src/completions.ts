import { selfCommand, type SedgePaths, VERSION } from '@sedge-hq/core';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

/** The completion scripts sedge (or its installer) wrote, by shell. */
const scripts = (paths: SedgePaths) => ({
    zsh: join(paths.home, 'completions', 'sedge.zsh'),
    bash: join(paths.home, 'completions', 'sedge.bash'),
    fish: join(homedir(), '.config', 'fish', 'completions', 'sedge.fish'),
});

/**
 * After an update, the completion scripts the installer wrote describe the old version: rewrite
 * the ones that are there, once per version. Every other start costs one small read.
 */
export const refreshCompletions = (paths: SedgePaths) => {
    const stamp = join(paths.home, 'completions', '.version');
    if (!existsSync(join(paths.home, 'completions'))) return;
    try {
        if (readFileSync(stamp, 'utf8').trim() === VERSION) return;
    } catch {
        // No stamp yet: write the scripts and one.
    }
    for (const [shell, file] of Object.entries(scripts(paths))) {
        if (!existsSync(file)) continue;
        const made = Bun.spawnSync(selfCommand('completions', shell), {
            stdout: 'pipe',
            stderr: 'ignore',
        });
        const text = made.stdout.toString();
        if (made.exitCode !== 0 || !text) continue;
        // A new file renamed into place: a shell starting meanwhile reads the old or the new one.
        writeFileSync(`${file}.tmp`, text);
        renameSync(`${file}.tmp`, file);
    }
    writeFileSync(stamp, VERSION);
};
