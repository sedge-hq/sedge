import { Effect } from 'effect';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bunSpawn, clip, notifyCommand, type NotifyCommand, SystemNotifier } from './system-notify';

/** Text that tries to leave its quotes: a shell's, AppleScript's, PowerShell's. */
const HOSTILE = [
    '"; rm -rf ~; "',
    `" & (do shell script "touch /tmp/sedge-pwned") & "`,
    `' ; $(touch /tmp/sedge-pwned) ; \`touch /tmp/sedge-pwned\` ; '`,
    `"); Remove-Item -Recurse ~ ; ("`,
    '-e do shell script "id"',
];

const which = (found: Record<string, string>) => (program: string) => found[program] ?? null;

describe('the OS notification command', () => {
    it('on macOS runs osascript itself, with the text only as arguments after `--`', () => {
        for (const text of HOSTILE) {
            const command = notifyCommand('darwin', which({}), { title: text, body: text })!;
            expect(command.argv[0]).toBe('/usr/bin/osascript');
            // The script is fixed: no text inside it, whatever the text is.
            const script = command.argv.slice(1, command.argv.indexOf('--'));
            expect(script).toEqual([
                '-e',
                'on run argv',
                '-e',
                'display notification (item 2 of argv) with title (item 1 of argv)',
                '-e',
                'end run',
            ]);
            expect(command.argv.slice(command.argv.indexOf('--') + 1)).toEqual([text, text]);
        }
    });

    it('on macOS with its helper passes the text in the environment', () => {
        for (const text of HOSTILE) {
            const command = notifyCommand(
                'darwin',
                which({}),
                { id: 'problem:main', title: text, body: text },
                '/x/sedge-helper',
            )!;
            expect(command.argv).toEqual(['/x/sedge-helper', 'show']);
            expect(command.env).toEqual({
                SEDGE_NOTICE_ID: 'problem:main',
                SEDGE_NOTICE_TITLE: text,
                SEDGE_NOTICE_BODY: text,
            });
            expect(command.otherwise!.argv[0]).toBe('/usr/bin/osascript');
        }
    });

    it('on Linux uses notify-send when it’s installed, and shows markup as text', () => {
        expect(notifyCommand('linux', which({}), { title: 't', body: 'b' })).toBeUndefined();
        const command = notifyCommand('linux', which({ 'notify-send': '/usr/bin/notify-send' }), {
            title: '-u critical',
            body: '<b>bold</b> & "; rm -rf ~; "',
        })!;
        expect(command.argv).toEqual([
            '/usr/bin/notify-send',
            '--app-name=sedge',
            '--',
            '-u critical',
            '&lt;b&gt;bold&lt;/b&gt; &amp; "; rm -rf ~; "',
        ]);
    });

    it('on Windows passes the text in the environment, never in the script', () => {
        for (const text of HOSTILE) {
            const command = notifyCommand(
                'win32',
                which({ 'powershell.exe': 'C:\\Windows\\powershell.exe' }),
                { title: text, body: `${text} body` },
            )!;
            expect(command.argv[0]).toBe('C:\\Windows\\powershell.exe');
            const encoded = command.argv[command.argv.indexOf('-EncodedCommand') + 1]!;
            const script = Buffer.from(encoded, 'base64').toString('utf16le');
            expect(script).toContain('$env:SEDGE_NOTICE_TITLE');
            expect(script).not.toContain(text);
            for (const arg of command.argv) expect(arg).not.toContain(text);
            expect(command.env).toEqual({
                SEDGE_NOTICE_TITLE: text,
                SEDGE_NOTICE_BODY: `${text} body`,
            });
        }
    });

    it('has nothing to run elsewhere', () => {
        expect(notifyCommand('freebsd', which({}), { title: 't', body: 'b' })).toBeUndefined();
    });

    it('cuts long text and drops control characters, escape sequences included', () => {
        const body = notifyCommand('darwin', which({}), {
            title: 'x',
            body: `${'é'.repeat(300)}`,
        })!.argv.at(-1)!;
        expect(Array.from(body)).toHaveLength(240);
        expect(body.endsWith('…')).toBe(true);
        expect(clip('a\x1b]0;evil\x07b\n\nc', 50)).toBe('a ]0;evil b c');
        // A character outside the BMP is never split in half.
        expect(clip('😀'.repeat(10), 5)).toBe('😀😀😀😀…');
    });
});

describe('running it', () => {
    it('runs the program itself, so quotes in the text run nothing', async () => {
        const dir = await mkdtemp(join(tmpdir(), 'sedge-notify-'));
        const canary = join(dir, 'pwned');
        const out = join(dir, 'argv.json');
        const text = [`"; touch ${canary}; "`, `$(touch ${canary})`, `\`touch ${canary}\``];
        const result = await bunSpawn(
            {
                argv: [
                    process.execPath,
                    '-e',
                    `require('node:fs').writeFileSync(${JSON.stringify(out)}, JSON.stringify(process.argv.slice(1)))`,
                    ...text,
                ],
            },
            10_000,
        );
        expect(result).toEqual({ ok: true });
        expect(JSON.parse(await readFile(out, 'utf8'))).toEqual(text);
        expect(existsSync(canary)).toBe(false);
    });

    it('stops a program that hangs, and says so', async () => {
        const started = Date.now();
        const result = await bunSpawn(
            { argv: [process.execPath, '-e', 'setTimeout(() => {}, 60_000)'] },
            300,
        );
        expect(result.ok).toBe(false);
        expect(Date.now() - started).toBeLessThan(5_000);
    });

    it('never makes the daemon wait, however slow the notifier is', async () => {
        const shown: Array<NotifyCommand> = [];
        let release: () => void = () => {};
        const gate = new Promise<void>((resolve) => (release = resolve));
        const result = await Effect.runPromise(
            Effect.scoped(
                Effect.gen(function* () {
                    const notifier = yield* SystemNotifier.make(
                        (popup) => ({ argv: ['notify', popup.title] }),
                        true,
                        async (command) => {
                            shown.push(command);
                            await gate;
                            return { ok: true };
                        },
                    );
                    const started = Date.now();
                    for (let i = 0; i < 50; i++) yield* notifier.show({ title: `n${i}`, body: '' });
                    const took = Date.now() - started;
                    yield* Effect.sleep('20 millis');
                    const whileStuck = shown.length;
                    release();
                    yield* Effect.sleep('50 millis');
                    return { took, whileStuck, after: shown.length };
                }),
            ),
        );
        expect(result.took).toBeLessThan(200);
        // One at a time, and only the latest few are kept while it's stuck.
        expect(result.whileStuck).toBe(1);
        expect(result.after).toBeLessThanOrEqual(9);
        expect(shown.at(-1)!.argv).toEqual(['notify', 'n49']);
    });

    /** What runs for two notices when the helper ends with `code`. */
    // Runs until what's expected has run (notices are shown in turn), however slow the machine.
    const withHelper = async (code: number, expected: number) => {
        const ran: Array<string> = [];
        await Effect.runPromise(
            Effect.scoped(
                Effect.gen(function* () {
                    const notifier = yield* SystemNotifier.make(
                        (popup) => ({
                            argv: ['helper', 'show'],
                            otherwise: { argv: ['osascript', popup.title] },
                            ask: { argv: ['helper', 'ask'] },
                        }),
                        true,
                        async ({ argv }) => {
                            ran.push(argv.join(' '));
                            return argv[1] === 'show' && code !== 0
                                ? { ok: false, code, error: 'no' }
                                : { ok: true };
                        },
                    );
                    yield* notifier.show({ title: 'one', body: '' });
                    yield* notifier.show({ title: 'two', body: '' });
                    for (let waited = 0; ran.length < expected && waited < 2000; waited += 10)
                        yield* Effect.sleep('10 millis');
                    yield* Effect.sleep('30 millis');
                }),
            ),
        );
        return ran;
    };

    it('asks once whether it may, and shows the notices another way until it’s answered', async () => {
        expect(await withHelper(4, 5)).toEqual([
            'helper show',
            'helper ask',
            'osascript one',
            'helper show',
            'osascript two',
        ]);
    });

    it('shows them another way when its helper fails, but not when the user said no', async () => {
        expect(await withHelper(1, 4)).toEqual([
            'helper show',
            'osascript one',
            'helper show',
            'osascript two',
        ]);
        expect(await withHelper(3, 2)).toEqual(['helper show', 'helper show']);
    });

    it('shows nothing where there’s no notifier', async () => {
        const shown: Array<NotifyCommand> = [];
        await Effect.runPromise(
            Effect.scoped(
                Effect.gen(function* () {
                    const notifier = yield* SystemNotifier.make(
                        () => undefined,
                        false,
                        async (command) => {
                            shown.push(command);
                            return { ok: true };
                        },
                    );
                    yield* notifier.show({ title: 't', body: 'b' });
                    yield* Effect.sleep('20 millis');
                }),
            ),
        );
        expect(shown).toEqual([]);
    });
});
