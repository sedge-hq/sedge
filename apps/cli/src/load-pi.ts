import { isCompiled, sedgeHome, VERSION } from '@sedge-hq/core';
import { mkdir, readlink, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { delimiter, dirname, join } from 'node:path';
import { installWithoutNpm } from './package-manager';

/**
 * pi names the app after the package.json it finds beside its own code: "pi" when run from
 * source. The release binary ships a package.json that says `sedge`; from source, this builds the
 * same thing: a folder with that package.json and links to pi's real files, which pi is pointed at
 * through PI_PACKAGE_DIR. Must run before any pi module is evaluated.
 */
const brandSourceRun = async () => {
    if (isCompiled() || process.env.PI_PACKAGE_DIR) return;
    const pi = dirname(
        createRequire(import.meta.url).resolve('@earendil-works/pi-coding-agent/package.json'),
    );
    const dir = join(sedgeHome(), 'pi-package');
    await mkdir(dir, { recursive: true });
    await writeFile(
        join(dir, 'package.json'),
        `${JSON.stringify({ name: 'sedge', version: VERSION, piConfig: { name: 'sedge', configDir: '.pi' } })}\n`,
    );
    // pi's files, except the changelog: "What's new" is sedge's, as in the release binary.
    const targets: Record<string, string> = {
        dist: join(pi, 'dist'),
        docs: join(pi, 'docs'),
        examples: join(pi, 'examples'),
        'README.md': join(pi, 'README.md'),
        'CHANGELOG.md': join(import.meta.dirname, '..', 'CHANGELOG.md'),
    };
    for (const [entry, target] of Object.entries(targets)) {
        const link = join(dir, entry);
        const current = await readlink(link).catch(() => undefined);
        if (current === target) continue;
        if (current !== undefined) await Bun.$`rm -f ${link}`.quiet();
        await symlink(target, link);
    }
    process.env.PI_PACKAGE_DIR = dir;
};

/**
 * pi, loaded only by the commands that run it. Its Bun setup (sandbox env, the embedded QuickJS
 * wasm, Bun's OAuth flows) has to run before any pi module is evaluated, so every path to pi goes
 * through here: the TUI, `sedge pi …`, and the daemon's first background run.
 */
export const loadPi = async () => {
    // Pi derives its environment variable from the branded app name. Keep its folder in
    // sync with Connectors and skills when someone sets only Pi's own override.
    if (process.env.PI_CODING_AGENT_DIR) {
        process.env.SEDGE_CODING_AGENT_DIR ??= process.env.PI_CODING_AGENT_DIR;
    }
    await brandSourceRun();
    await import('./pi-setup');
    if (isCompiled()) {
        // Keep user-installed versions first. This process alone sees the bundled fallback.
        const tools = join(dirname(process.execPath), 'search-tools');
        const entries = process.env.PATH?.split(delimiter) ?? [];
        if (!entries.includes(tools)) process.env.PATH = [...entries, tools].join(delimiter);
    }
    const pi = await import('@earendil-works/pi-coding-agent');
    installWithoutNpm(pi.SettingsManager.prototype);
    return pi;
};
