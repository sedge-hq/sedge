/**
 * Windows only: installs the built installer silently, starts the app from the installation (as a
 * user would have it running), uninstalls silently, and fails unless the install folder, the
 * shortcuts, the app's processes and its registrations are all gone. The uninstaller of 0.17.4
 * started the app instead (it ran Sedge.exe with a flag NSH doesn't have), and waited on it.
 *
 *   bun scripts/installer-check.ts [--out out] [--seconds 120]
 */
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runtimeFiles } from './windows-runtime';
import { windowsSigning } from '../../../scripts/windows-sign';

const here = resolve(import.meta.dirname, '..');
const argv = process.argv.slice(2);
const flag = (name: string) => {
    const at = argv.indexOf(`--${name}`);
    return at >= 0 ? argv[at + 1] : undefined;
};
const out = resolve(flag('out') ?? join(here, 'out'));
const seconds = Number(flag('seconds') ?? 120);
if (process.platform !== 'win32') throw new Error('installer-check.ts runs on Windows');

const env = process.env;
const installDir = join(env.LOCALAPPDATA!, 'Programs', 'Sedge');
const exe = join(installDir, 'Sedge.exe');
const shortcut = join(env.APPDATA!, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Sedge.lnk');

const ps = async (script: string) => {
    const proc = Bun.spawn(['powershell', '-NoProfile', '-NonInteractive', '-Command', script], {
        stdout: 'pipe',
        stderr: 'inherit',
    });
    const text = await new Response(proc.stdout).text();
    await proc.exited;
    return text.trim();
};
/** Processes running from the installation (the app, or the sedge inside it). */
const running = () =>
    ps(
        `Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '${installDir.replaceAll("'", "''")}\\*' } | ForEach-Object { "$($_.Id) $($_.Path)" }`,
    );
const waitFor = async (what: string, done: () => Promise<boolean> | boolean) => {
    const until = Date.now() + seconds * 1000;
    while (Date.now() < until) {
        if (await done()) return true;
        await Bun.sleep(1000);
    }
    console.error(`timed out waiting for ${what}`);
    return false;
};

const setup = readdirSync(out).find((f) => f.endsWith('-setup.exe'));
if (!setup) throw new Error(`no -setup.exe in ${out}`);
const problems: string[] = [];

console.log(`installing ${setup} silently`);
await Bun.spawn([join(out, setup), '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'], {
    stdout: 'inherit',
    stderr: 'inherit',
}).exited;
if (!(await waitFor('Sedge.exe to be installed', () => existsSync(exe))))
    throw new Error(`the installer put no Sedge.exe in ${installDir}`);
if (!existsSync(shortcut)) problems.push(`no Start menu shortcut at ${shortcut}`);
// The build runner has Visual Studio, so missing DLLs can go unnoticed until a clean install.
for (const file of runtimeFiles)
    if (!existsSync(join(installDir, file))) problems.push(`the installer omitted ${file}`);

console.log('starting the installed app');
const app = Bun.spawn([exe], { stdout: 'ignore', stderr: 'ignore' });
await Bun.sleep(15_000);
const processes = await running();
console.log(`running from the installation:\n${processes}`);
if (app.exitCode !== null || !processes.toLowerCase().includes(exe.toLowerCase()))
    problems.push('Sedge exited before its first window could be checked');

const uninstaller = readdirSync(installDir).find((f) => /^unins\d+\.exe$/i.test(f));
if (!uninstaller) throw new Error(`no uninstaller in ${installDir}`);
const signer = windowsSigning();
if (signer) {
    await signer.verify(exe);
    await signer.verify(join(installDir, 'sedge', 'sedge.exe'));
    await signer.verify(join(installDir, uninstaller));
}
console.log(`uninstalling with ${uninstaller} silently`);
const started = Date.now();
await Bun.spawn([join(installDir, uninstaller), '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'], {
    stdout: 'inherit',
    stderr: 'inherit',
}).exited;
// The uninstaller hands over to a copy of itself in %TEMP% and returns: wait for the folder.
await waitFor('the install folder to go', () => !existsSync(installDir));
console.log(`uninstalled in ${Math.round((Date.now() - started) / 1000)}s`);

if (existsSync(installDir))
    problems.push(`the install folder is still there: ${readdirSync(installDir).join(', ')}`);
if (existsSync(shortcut)) problems.push('the Start menu shortcut is still there');
const left = await running();
if (left) problems.push(`still running from the installation:\n${left}`);
const registered = await ps(
    `if (Test-Path 'HKCU:\\Software\\Classes\\AppUserModelId\\sh.sedge.desktop') { 'AppUserModelId' }`,
);
if (registered) problems.push("NSH's notification registration is still there");

if (problems.length) {
    console.error(
        `\nWindows installation checks failed:\n${problems.map((p) => `  - ${p}`).join('\n')}`,
    );
    process.exit(1);
}
console.log('\nInstalled, ran, and uninstalled cleanly.');
process.exit(0);
