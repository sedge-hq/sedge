import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { windowsCommandLine, windowsEnvironment } from './windows-spawn';

describe('the command line Windows gets', () => {
    it('keeps a path with spaces in one piece', () => {
        expect(
            windowsCommandLine([
                'C:\\Users\\Ada Lovelace\\AppData\\Local\\Programs\\Sedge\\sedge\\sedge.exe',
                'start',
                '--foreground',
            ]),
        ).toBe(
            '"C:\\Users\\Ada Lovelace\\AppData\\Local\\Programs\\Sedge\\sedge\\sedge.exe" start --foreground',
        );
    });

    it('splits back into the same parts, quotes, backslashes and empty ones too', () => {
        expect(windowsCommandLine(['a', ''])).toBe('a ""');
        expect(windowsCommandLine(['say "hi"'])).toBe('"say \\"hi\\""');
        // Backslashes count only before a quote: there they're doubled.
        expect(windowsCommandLine(['C:\\a dir\\'])).toBe('"C:\\a dir\\\\"');
        expect(windowsCommandLine(['C:\\plain\\path'])).toBe('C:\\plain\\path');
        expect(windowsCommandLine(['a\\"b'])).toBe('"a\\\\\\"b"');
        // % means nothing here: no cmd.exe reads it.
        expect(windowsCommandLine(['C:\\100%done\\x.exe'])).toBe('C:\\100%done\\x.exe');
    });
});

describe('the environment Windows gets', () => {
    it('is sorted by name without regard to case, unset ones left out, ended twice', () => {
        expect(
            windowsEnvironment({
                path: 'C:\\bin',
                SEDGE_HOME: 'C:\\s',
                Apple: '1',
                GONE: undefined,
            }),
        ).toBe('Apple=1\0path=C:\\bin\0SEDGE_HOME=C:\\s\0\0');
    });
});

// What Windows itself does with it: only there.
describe.runIf(process.platform === 'win32')('starting in the background on Windows', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sedge-spawn-'));
    afterAll(() => rmSync(dir, { recursive: true, force: true }));
    const launcher = join(import.meta.dirname, 'windows-spawn.ts');

    /** Whether this process has a console, and whether that console shows a window. */
    const probe = join(dir, 'probe.ts');
    writeFileSync(
        probe,
        `import { dlopen, FFIType } from 'bun:ffi';
const k = dlopen('kernel32.dll', {
    GetConsoleCP: { args: [], returns: FFIType.u32 },
    GetConsoleWindow: { args: [], returns: FFIType.u64 },
}).symbols;
const u = dlopen('user32.dll', { IsWindowVisible: { args: [FFIType.u64], returns: FFIType.i32 } }).symbols;
const hwnd = k.GetConsoleWindow();
const me = { console: k.GetConsoleCP() !== 0, window: hwnd !== 0n && u.IsWindowVisible(hwnd) !== 0 };
console.log(JSON.stringify({ who: process.argv[2], ...me }));
// A console program it starts the plain way, as agent-browser or a bash command is.
if (process.argv[2] === 'daemon') {
    const child = Bun.spawn([process.execPath, import.meta.path, 'child'], { stdout: 'pipe' });
    process.stdout.write(await new Response(child.stdout).text());
}
`,
    );

    it('has a console with no window, which what it starts shares: nothing flashes up', async () => {
        const log = join(dir, 'probe.log');
        const { spawnWithoutWindow } = await import('./windows-spawn');
        spawnWithoutWindow([process.execPath, probe, 'daemon'], { log, env: process.env });
        const lines = () =>
            readFileSync(log, 'utf8')
                .split(/\r?\n/)
                .filter((l) => l.startsWith('{'))
                .map((l) => JSON.parse(l) as { who: string; console: boolean; window: boolean });
        const deadline = Date.now() + 20_000;
        while (Date.now() < deadline && lines().length < 2) await Bun.sleep(100);
        // Detached instead, the daemon has no console, and the child gets a window of its own.
        expect(lines()).toEqual([
            { who: 'daemon', console: true, window: false },
            { who: 'child', console: true, window: false },
        ]);
    }, 30_000);

    it("doesn't keep what started it waiting: the desktop app's pipe to sedge start ends", async () => {
        // A `sedge start` stand-in, its output a pipe (as the desktop app has it), starts a program
        // that runs on, then ends. Had the program got that pipe too, it would stay open meanwhile.
        const starter = join(dir, 'starter.ts');
        writeFileSync(
            starter,
            `import { spawnWithoutWindow } from ${JSON.stringify(launcher)};
const pid = spawnWithoutWindow([process.execPath, '-e', 'setTimeout(() => {}, 60000)'], {
    log: ${JSON.stringify(join(dir, 'sleeper.log'))},
    env: process.env,
});
console.log(pid);
`,
        );
        const started = Date.now();
        const proc = Bun.spawn([process.execPath, starter], { stdout: 'pipe', stderr: 'pipe' });
        const out = await new Response(proc.stdout).text();
        const pid = Number(out.trim());
        try {
            expect(pid, await new Response(proc.stderr).text()).toBeGreaterThan(0);
            expect(Date.now() - started).toBeLessThan(15_000);
        } finally {
            if (pid > 0) process.kill(pid);
        }
    }, 30_000);
});
