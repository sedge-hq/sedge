import { constants } from 'node:os';
import { stripVTControlCharacters } from 'node:util';

/** What a running command is doing with its terminal's input. */
export interface Waiting {
    /** It turned the terminal's echo off: what's typed now is a password, and isn't shown. */
    readonly hidden: boolean;
    /** It printed a question, or reads a password, and waits. */
    readonly asking: boolean;
    /** The line it stopped on: `Password:`. */
    readonly prompt: string;
}

export interface TerminalRun {
    readonly argv: ReadonlyArray<string>;
    readonly cwd: string;
    readonly env: Record<string, string | undefined>;
    readonly signal?: AbortSignal | undefined;
    readonly onData: (data: Buffer) => void;
    readonly onWaiting?: (waiting: Waiting) => void;
    /** Given what types into the command: `\r` is Return, `\x04` ends its input. */
    readonly onStart?: (type: (text: string) => void) => void;
}

/** ECHO in c_lflag: the same bit on macOS and Linux. */
const ECHO = 0x8;
const CTRL_C = '\x03';
/** Output still arriving after the command ended is waited for while it comes this often. */
const GRACE = 100;
/** A question is one once nothing more has come for this long. */
const QUIET = 250;

/** Whether a line a command stopped on reads as a question: `Name:`, `[y/N]`, `>>>`. */
export const isQuestion = (line: string) => /[:?>\])$#%]\s*$/.test(line);

/** Whether this system has terminals to give (Bun has none on Windows). */
export const hasTerminals = process.platform !== 'win32';

/**
 * The command's shell as its session's leader, with fd 3 as its output. Hangups are ignored, as with
 * `nohup`: what it leaves running (`server &`) outlives its terminal, as it did without one.
 */
const WRAP = ['/bin/sh', '-c', 'trap "" HUP; exec "$@" >&3 2>&3 3>&-', 'sh'];

/**
 * Runs a command that can ask you things: `sudo`, `ssh`, `read`, `npm init`. It has a terminal of its
 * own for input (stdin and /dev/tty), but prints to a pipe, so commands print what they always do
 * here: no colours, pagers or progress bars. What's typed while the echo is off is nowhere in the
 * output.
 */
export const runInTerminal = async (run: TerminalRun): Promise<{ exitCode: number }> => {
    if (run.signal?.aborted) throw new Error('aborted');
    let line = '';
    let lastData = performance.now();
    let answered = -Infinity;
    let state: Waiting = { hidden: false, asking: false, prompt: '' };
    const took = (data: Uint8Array) => {
        lastData = performance.now();
        const bytes = Buffer.from(data);
        // Its own copy of the last line, for the prompt; a long one is only its end.
        line = (line + bytes.toString('utf8')).split('\n').at(-1)!.slice(-500);
        run.onData(bytes);
    };

    const terminal = new Bun.Terminal({
        cols: 120,
        rows: 40,
        data: (_terminal, data) => took(data),
    });
    let child: Bun.Subprocess;
    try {
        child = Bun.spawn([...WRAP, ...run.argv], {
            cwd: run.cwd,
            // Nothing here draws a screen: programs that can do without one are told to.
            // Python's prompt warns about it unless told to be a plain one.
            env: { ...run.env, TERM: 'dumb', PYTHON_BASIC_REPL: '1' },
            terminal,
            // With `terminal`, this makes it the terminal's session leader: /dev/tty needs that.
            detached: true,
            stdio: [null, null, null, 'pipe'],
        });
    } catch (error) {
        terminal.close();
        throw error;
    }

    let outputEnded = false;
    const output = Bun.file(child.stdio[3] as unknown as number)
        .stream()
        .getReader();
    void (async () => {
        for (;;) {
            const { done, value } = await output.read();
            if (done) break;
            took(value);
        }
    })()
        .catch(() => undefined)
        .finally(() => (outputEnded = true));

    const look = () => {
        if (terminal.closed) return;
        const hidden = (terminal.localFlags & ECHO) === 0;
        const prompt = stripVTControlCharacters(line).replace(/\r/g, '').trim();
        const quiet = performance.now() - lastData >= QUIET;
        // The echo is still off for a moment after the answer, and goes off just before the question.
        const asking = hidden
            ? (!!prompt || quiet) && performance.now() - answered > QUIET
            : quiet && isQuestion(prompt);
        if (hidden === state.hidden && asking === state.asking && prompt === state.prompt) return;
        const changed = hidden !== state.hidden || asking !== state.asking || asking;
        state = { hidden, asking, prompt };
        if (changed) run.onWaiting?.(state);
    };
    const watching = setInterval(look, 60);

    run.onStart?.((text) => {
        if (terminal.closed) return;
        // Answered: the next question is another one, even with the same words.
        line = '';
        answered = performance.now();
        terminal.write(text);
    });

    let exited = false;
    const ended = child.exited.then(() => (exited = true));
    const stopped = Promise.withResolvers<void>();
    const stop = async () => {
        const within = (ms: number) => Promise.race([ended, Bun.sleep(ms)]);
        // ^C comes from the terminal, so it also reaches what runs as root, which we can't kill.
        terminal.write(CTRL_C);
        await within(300);
        // The whole group: what the command started goes with it.
        try {
            process.kill(-child.pid, 'SIGKILL');
        } catch {
            // All of it has ended, or it belongs to root.
        }
        await within(1000);
        stopped.resolve();
    };
    const onAbort = () => void stop();
    run.signal?.addEventListener('abort', onAbort, { once: true });

    try {
        await Promise.race([ended, stopped.promise]);
        // Its last output, and that of what it left running, while it keeps coming.
        const since = performance.now();
        while (
            performance.now() - Math.max(since, lastData) < (outputEnded ? GRACE / 4 : GRACE) &&
            !run.signal?.aborted
        )
            await Bun.sleep(10);
        if (run.signal?.aborted) throw new Error('aborted');
        const bySignal = child.signalCode
            ? 128 + (constants.signals[child.signalCode as NodeJS.Signals] ?? 0)
            : undefined;
        return { exitCode: bySignal ?? (exited ? (child.exitCode ?? 1) : 1) };
    } finally {
        clearInterval(watching);
        run.signal?.removeEventListener('abort', onAbort);
        void output.cancel().catch(() => undefined);
        terminal.close();
    }
};
