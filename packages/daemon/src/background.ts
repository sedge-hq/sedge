import { isProcessAlive } from '@sedge-hq/core';
import { mkdirSync } from 'node:fs';
import { rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Background commands that outlive the daemon. Each runs in its own process group with its output
 * going to a file, and a small wrapper writes its exit code to another file when it ends, so
 * nothing depends on the daemon reading a pipe. The daemon keeps a record of each (`Job`) and
 * looks at them every few seconds, after a restart too: one that ended while it was down is
 * reported then.
 */

export interface Job {
    readonly id: string;
    readonly thread: string;
    readonly command: string;
    /** How the agent named it, with its id: `"tests" (3f2a9c1d)`. */
    readonly label: string;
    readonly cwd: string;
    readonly untrusted: boolean;
    /** Where its output and exit code go. */
    readonly dir: string;
    /** The wrapper's process id, which leads the command's process group. */
    readonly pid: number;
    readonly startedAt: number;
    /** When it's stopped if it hasn't ended. */
    readonly deadline: number;
    /** The timeout as the agent gave it, for the report. */
    readonly timeout: string;
}

export interface Ended {
    /** Its exit code; `undefined` when it didn't say (stopped, or lost with the machine). */
    readonly code: number | undefined;
    /** The end of what it printed, stdout and stderr together. */
    readonly tail: string;
    readonly how: 'finished' | 'timed-out' | 'lost';
    readonly ms: number;
}

/** Where the records live in the key-value store: `background:<id>`. */
export const BACKGROUND = 'background:';

export const files = (dir: string) => ({ log: join(dir, 'output.log'), exit: join(dir, 'exit') });

/**
 * Starts `argv` (POSIX) or the PowerShell `command` (Windows) in the background, in `dir`'s files.
 * Throws only when it can't start.
 */
export const launch = (input: {
    readonly argv: ReadonlyArray<string>;
    readonly command: string;
    readonly cwd: string;
    readonly dir: string;
}): number => {
    mkdirSync(input.dir, { recursive: true });
    const { log, exit } = files(input.dir);
    const env = { ...process.env, SEDGE_LOG: log, SEDGE_EXIT: exit, SEDGE_COMMAND: input.command };
    // The exit code is written beside, then renamed into place: a half-written file is never read.
    const wrapper =
        process.platform === 'win32'
            ? [
                  'powershell',
                  '-NoProfile',
                  '-Command',
                  '$code = 1; try { Invoke-Expression $env:SEDGE_COMMAND *> $env:SEDGE_LOG; $code = if ($null -ne $LASTEXITCODE) { $LASTEXITCODE } elseif ($?) { 0 } else { 1 } } catch { $_ | Out-File -Append $env:SEDGE_LOG }; Set-Content -Path "$env:SEDGE_EXIT.tmp" -Value $code; Move-Item -Force "$env:SEDGE_EXIT.tmp" $env:SEDGE_EXIT',
              ]
            : [
                  '/bin/sh',
                  '-c',
                  '"$@" > "$SEDGE_LOG" 2>&1 < /dev/null; echo $? > "$SEDGE_EXIT.tmp"; mv "$SEDGE_EXIT.tmp" "$SEDGE_EXIT"',
                  'sh',
                  ...input.argv,
              ];
    const proc = Bun.spawn(wrapper, {
        cwd: input.cwd,
        env,
        stdin: 'ignore',
        stdout: 'ignore',
        stderr: 'ignore',
        // Its own process group: the daemon stopping doesn't take it along, and a timeout stops all of it.
        detached: true,
    });
    proc.unref();
    return proc.pid;
};

const tailOf = async (log: string, keep: number) => {
    const file = Bun.file(log);
    if (!(await file.exists())) return '';
    return (await file.slice(Math.max(0, file.size - keep)).text()).trim();
};

/** Stops a job's whole process group. */
const stop = (pid: number) => {
    try {
        if (process.platform === 'win32')
            Bun.spawnSync(['taskkill', '/PID', String(pid), '/T', '/F'], {
                stdout: 'ignore',
                stderr: 'ignore',
            });
        else process.kill(-pid, 'SIGTERM');
    } catch {
        // Already gone.
    }
};

/** How a job ended, stopping it at its deadline; `undefined` while it's still going. */
export const check = async (
    job: Job,
    now = Date.now(),
    keep = 8000,
): Promise<Ended | undefined> => {
    const { log, exit } = files(job.dir);
    const written = Bun.file(exit);
    if (await written.exists()) {
        const code = Number((await written.text()).trim());
        return {
            code: Number.isFinite(code) ? code : undefined,
            tail: await tailOf(log, keep),
            how: 'finished',
            ms: now - job.startedAt,
        };
    }
    if (now > job.deadline) {
        stop(job.pid);
        return {
            code: undefined,
            tail: await tailOf(log, keep),
            how: 'timed-out',
            ms: now - job.startedAt,
        };
    }
    if (!isProcessAlive(job.pid)) {
        // Gone without writing its exit code. It may have written it just now: look once more.
        if (await written.exists()) return check(job, now, keep);
        return {
            code: undefined,
            tail: await tailOf(log, keep),
            how: 'lost',
            ms: now - job.startedAt,
        };
    }
    return undefined;
};

/** What the conversation is told when a job ends. */
export const report = (job: Job, ended: Ended) => {
    const minutes = Math.max(1, Math.round(ended.ms / 60_000));
    const how =
        ended.how === 'timed-out'
            ? `was stopped after its ${job.timeout} timeout`
            : ended.how === 'lost'
              ? 'ended without saying how (it was stopped, or the machine restarted)'
              : ended.code === 0
                ? 'finished'
                : `failed with exit code ${ended.code ?? '?'}`;
    return `The background command ${job.label} ${how}, after about ${minutes} min:\n\`${job.command}\`\n\nThe end of its output (all of it is in ${files(job.dir).log}):\n${ended.tail || '(nothing)'}`;
};

/** Removes the folders of jobs that ended over a week ago. */
export const prune = async (root: string, keepIds: ReadonlySet<string>, now = Date.now()) => {
    const entries = await Array.fromAsync(
        new Bun.Glob('*').scan({ cwd: root, onlyFiles: false }),
    ).catch(() => [] as Array<string>);
    for (const name of entries) {
        if (keepIds.has(name)) continue;
        const info = await stat(join(root, name)).catch(() => undefined);
        if (info?.isDirectory() && now - info.mtimeMs > 7 * 86_400_000)
            await rm(join(root, name), { recursive: true, force: true }).catch(() => undefined);
    }
};
