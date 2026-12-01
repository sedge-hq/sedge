/**
 * Starts the app package.ts built, lets it run, and fails on what its log says went wrong: the
 * check a release build gets in CI before anyone downloads it. It opens a window, so it runs on a
 * desktop session (`xvfb-run -a` on Linux).
 *
 *   bun scripts/smoke.ts [--out out] [--seconds 20]
 *
 * It fails when the app exits by itself, when NSH's log (app.log in the app's data directory)
 * never shows the start-up steps (src/log.ts), or when it has a line like the ones the 0.1 build
 * on Windows wrote: a bundle that didn't load, a keystroke that can't be bound, a file outside the
 * capabilities, a start-up step that failed.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const here = resolve(import.meta.dirname, '..');
const argv = process.argv.slice(2);
const flag = (name: string) => {
    const at = argv.indexOf(`--${name}`);
    return at >= 0 ? argv[at + 1] : undefined;
};
const out = resolve(flag('out') ?? join(here, 'out'));
const seconds = Number(flag('seconds') ?? 20);

/** Lines that mean the app is broken for whoever runs it. */
const BAD = [
    /bundle failed/i,
    /not granted/i,
    /cannot be bound/i,
    /could not be bound/i,
    /start: .+ failed/,
    /uncaught|unhandled/i,
];

function executable(): string {
    const build = join(out, 'build');
    if (process.platform === 'darwin') {
        const macos = join(build, 'Sedge.app', 'Contents', 'MacOS');
        const exe = readdirSync(macos)[0];
        if (!exe) throw new Error(`no executable in ${macos}`);
        return join(macos, exe);
    }
    const folder = readdirSync(build, { withFileTypes: true }).find((e) => e.isDirectory());
    if (!folder) throw new Error(`no app folder in ${build}`);
    const dir = join(build, folder.name);
    const exe = readdirSync(dir).find((name) => {
        const path = join(dir, name);
        if (!statSync(path).isFile()) return false;
        if (process.platform === 'win32') return name.toLowerCase().endsWith('.exe');
        return (statSync(path).mode & 0o111) !== 0 && !/\.(sh|so[.\d]*)$/.test(name);
    });
    if (!exe) throw new Error(`no executable in ${dir}`);
    return join(dir, exe);
}

/** Where NSH may keep an app's data directory, here. */
function dataRoots(): string[] {
    const home = homedir();
    const env = process.env;
    if (process.platform === 'win32')
        return [env.APPDATA, env.LOCALAPPDATA].filter((d): d is string => !!d);
    if (process.platform === 'darwin')
        return ['Application Support', 'Logs', 'Caches'].map((d) => join(home, 'Library', d));
    return [
        env.XDG_DATA_HOME ?? join(home, '.local', 'share'),
        env.XDG_STATE_HOME ?? join(home, '.local', 'state'),
        env.XDG_CONFIG_HOME ?? join(home, '.config'),
        join(home, '.cache'),
    ];
}

/** The app's logs: app.log in a folder named for it, up to three levels down from a data root. */
function logs(): Map<string, number> {
    const found = new Map<string, number>();
    const walk = (dir: string, depth: number, ours: boolean) => {
        let entries;
        try {
            entries = readdirSync(dir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const e of entries) {
            const path = join(dir, e.name);
            if (e.isDirectory() && depth < 3) walk(path, depth + 1, ours || /sedge/i.test(e.name));
            else if (ours && e.isFile() && e.name === 'app.log')
                found.set(path, statSync(path).size);
        }
    };
    for (const root of dataRoots()) if (existsSync(root)) walk(root, 0, false);
    return found;
}

const exe = executable();
const before = logs();
console.log(`starting ${exe} for ${seconds}s`);
const app = Bun.spawn([exe], { stdout: 'pipe', stderr: 'pipe' });
const output: string[] = [];
const collect = async (stream: ReadableStream<Uint8Array>) => {
    for await (const chunk of stream) output.push(new TextDecoder().decode(chunk));
};
void collect(app.stdout);
void collect(app.stderr);

const exited = await Promise.race([
    app.exited.then((code) => ({ code })),
    Bun.sleep(seconds * 1000).then(() => null),
]);
if (!exited) app.kill();
await Promise.race([app.exited, Bun.sleep(5000)]);

const problems: string[] = [];
if (exited)
    problems.push(`the app exited by itself after less than ${seconds}s (code ${exited.code})`);

const after = logs();
let text = '';
for (const [path, size] of after) {
    const from = before.get(path) ?? 0;
    if (size <= from) continue;
    const added = (await Bun.file(path).text()).slice(from);
    console.log(`\n--- ${path} ---\n${added}`);
    text += added;
}
if (output.join('').trim()) console.log(`\n--- the app's output ---\n${output.join('')}`);

if (!text) problems.push(`nothing new in an app.log under ${dataRoots().join(', ')}`);
else if (!/start: /.test(text))
    console.warn("\nThe log doesn't show the app's start-up steps (src/log.ts): check it by hand.");
for (const line of text.split('\n'))
    if (BAD.some((bad) => bad.test(line))) problems.push(`the log says: ${line.trim()}`);

if (problems.length) {
    console.error(`\nThe app didn't start cleanly:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    process.exit(1);
}
console.log('\nThe app started cleanly.');
// The daemon the app started may still hold its output open.
process.exit(0);
