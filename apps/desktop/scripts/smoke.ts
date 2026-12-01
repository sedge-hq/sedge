/**
 * Unpacks the app package.ts built (the archive in its output folder, as a user would), starts
 * it, lets it run, and fails on what its log says went wrong: the check a build gets in CI before
 * anyone downloads it, and `package.ts --smoke` locally. It opens a window, so it runs on a
 * desktop session (`xvfb-run -a` on Linux).
 *
 *   bun scripts/smoke.ts [--out out] [--seconds 90]
 *
 * It fails when the app exits by itself, when NSH's log (app.log in the app's data directory)
 * never says the app got an answer through the daemon a few seconds after connecting (an app
 * that froze), or when it has a line like the ones broken builds on Windows wrote: a bundle that
 * didn't load, a keystroke that can't be bound, a file outside the capabilities, a start-up step
 * that failed, a display whose scale and size don't agree.
 */
import { existsSync, mkdtempSync, readdirSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { archiveIn, executableIn } from './app-layout';

const here = resolve(import.meta.dirname, '..');
const argv = process.argv.slice(2);
const flag = (name: string) => {
    const at = argv.indexOf(`--${name}`);
    return at >= 0 ? argv[at + 1] : undefined;
};
const out = resolve(flag('out') ?? join(here, 'out'));
/** The longest it waits for the app to answer through the daemon. */
const seconds = Number(flag('seconds') ?? 90);

/** Lines that mean the app is broken for whoever runs it. */
const BAD = [
    /bundle failed/i,
    /not granted/i,
    /cannot be bound/i,
    /could not be bound/i,
    /start: .+ failed/,
    /uncaught|unhandled/i,
    /display: mismatch/,
];

/**
 * The line that says the app is alive: a request it made to the daemon seconds after connecting,
 * answered (src/daemon.ts). The app that froze on Windows wrote its start-up steps and then
 * nothing: its first request while a read waited never went out.
 */
const ALIVE = /daemon: answering/;

/** The shipped archive, unpacked into a fresh folder as a user would, and the program in it. */
async function executable(): Promise<string> {
    const archive = archiveIn(readdirSync(out), process.platform);
    if (!archive) throw new Error(`no app archive in ${out}`);
    const into = mkdtempSync(join(tmpdir(), 'sedge-smoke-'));
    const from = join(out, archive);
    const cmd =
        process.platform === 'darwin'
            ? ['ditto', '-x', '-k', from, into]
            : process.platform === 'win32'
              ? [
                    'powershell',
                    '-NoProfile',
                    '-Command',
                    `Expand-Archive -LiteralPath '${from}' -DestinationPath '${into}'`,
                ]
              : ['tar', '-xzf', from, '-C', into];
    console.log(`unpacking ${archive}`);
    if ((await Bun.spawn(cmd, { stdout: 'inherit', stderr: 'inherit' }).exited) !== 0)
        throw new Error(`couldn't unpack ${from}`);
    return executableIn(into, process.platform);
}

// The app's own data directory is named for it: its id (or its name) from the nsh.json it was
// packaged with. Only those folders are read, never another app's.
const manifest = (await Bun.file(join(here, 'nsh.json')).json()) as { id: string; name: string };
const ours = (name: string) => name === manifest.id || name === manifest.name;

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

/** The app's logs: app.log in its own folder (at most two levels in), in each data root. */
function logs(): Map<string, number> {
    const found = new Map<string, number>();
    const walk = (dir: string, depth: number) => {
        let entries;
        try {
            entries = readdirSync(dir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const e of entries) {
            const path = join(dir, e.name);
            if (e.isDirectory() && depth < 2) walk(path, depth + 1);
            else if (e.isFile() && e.name === 'app.log') found.set(path, statSync(path).size);
        }
    };
    for (const root of dataRoots()) {
        if (!existsSync(root)) continue;
        for (const e of readdirSync(root, { withFileTypes: true }))
            if (e.isDirectory() && ours(e.name)) walk(join(root, e.name), 0);
    }
    return found;
}

const exe = await executable();
const before = logs();
console.log(`starting ${exe}, for up to ${seconds}s`);
const app = Bun.spawn([exe], { stdout: 'pipe', stderr: 'pipe' });
const output: string[] = [];
const collect = async (stream: ReadableStream<Uint8Array>) => {
    for await (const chunk of stream) output.push(new TextDecoder().decode(chunk));
};
void collect(app.stdout);
void collect(app.stderr);
let exited: { code: number } | null = null;
void app.exited.then((code) => (exited = { code }));

/** What the app logged since it started. */
async function logged() {
    let text = '';
    for (const [path, size] of logs()) {
        const from = before.get(path) ?? 0;
        if (size > from) text += (await Bun.file(path).text()).slice(from);
    }
    return text;
}

// Until it answers through the daemon (and at least 10 seconds, for what start-up logs late),
// it exits, or the time is up.
const started = Date.now();
let text = '';
for (;;) {
    await Bun.sleep(1000);
    text = await logged();
    const elapsed = (Date.now() - started) / 1000;
    if (exited || elapsed > seconds || (ALIVE.test(text) && elapsed >= 10)) break;
}
// Before it's ended here: an exit from now on is this script's.
const exitedEarly = exited as { code: number } | null;
if (!exitedEarly) app.kill();
await Promise.race([app.exited, Bun.sleep(5000)]);
text = await logged();

const problems: string[] = [];
if (exitedEarly) problems.push(`the app exited by itself (code ${exitedEarly.code})`);
for (const path of logs().keys()) console.log(`\n--- ${path} ---`);
console.log(text);
if (output.join('').trim()) console.log(`\n--- the app's output ---\n${output.join('')}`);

if (!text) problems.push(`nothing new in an app.log under ${dataRoots().join(', ')}`);
else if (!ALIVE.test(text))
    problems.push(
        `no "daemon: answering" in ${seconds}s: the app never got an answer through the daemon (frozen, or sedge didn't start)`,
    );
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
