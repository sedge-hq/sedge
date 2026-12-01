// Child processes through the native module (`Proc`): started directly, with their own
// environment, on macOS, Linux and Windows. NSH's `process` can't set a child's environment and
// only runs programs listed in nsh.json, which can't name the `sedge` inside the app.
import { Proc } from 'sedge-native';
import { config } from './config';

const pairs = (env: Record<string, string> = {}) =>
    Object.entries(env).map(([k, v]) => `${k}=${v}`);

export type RunResult = { code: number | null; stdout: string; stderr: string };

/** Runs `program` to the end: its exit code and output. `env` adds to the app's environment. */
export async function run(
    program: string,
    args: string[],
    options: { cwd?: string; env?: Record<string, string>; timeoutMs?: number } = {},
): Promise<RunResult> {
    const json = await Proc.run(
        program,
        args,
        options.cwd ?? null,
        pairs(options.env),
        options.timeoutMs ?? 30_000,
    );
    return JSON.parse(json) as RunResult;
}

/** Runs the app's sedge with a subcommand, in its home (a dev build's throwaway one). */
export function sedgeRun(args: string[], timeoutMs = 120_000, cwd?: string) {
    return run(config.sedge.command, [...config.sedge.prefix, ...args], {
        env: { ...config.env, NO_COLOR: '1' },
        timeoutMs,
        cwd: cwd ?? config.appData,
    });
}

type Events = {
    stdout: (line: string) => void;
    stderr: (line: string) => void;
    exit: (result: { code: number | null }) => void;
};

/** A long-lived child: its output a line at a time, its input written a line at a time. */
export class Child {
    private listeners: { [K in keyof Events]: Events[K][] } = { stdout: [], stderr: [], exit: [] };
    private constructor(private readonly id: number) {
        void this.pump('stdout', () => Proc.readLine(id)).then(async () => {
            const code = await Proc.wait(id).catch(() => null);
            for (const f of this.listeners.exit) f({ code });
        });
        void this.pump('stderr', () => Proc.readError(id));
    }

    static spawn(
        program: string,
        args: string[],
        options: { cwd?: string; env?: Record<string, string> } = {},
    ) {
        return new Child(Proc.spawn(program, args, options.cwd ?? null, pairs(options.env)));
    }

    private async pump(stream: 'stdout' | 'stderr', next: () => Promise<string | null>) {
        for (;;) {
            const line = await next().catch(() => null);
            if (line === null) return;
            for (const f of this.listeners[stream]) f(line);
        }
    }

    on<K extends keyof Events>(event: K, listener: Events[K]) {
        this.listeners[event].push(listener);
    }

    write(line: string) {
        Proc.write(this.id, line);
    }

    /** Closes its input; it ends by itself. */
    end() {
        Proc.end(this.id);
    }

    kill() {
        Proc.kill(this.id);
    }
}

/** Opens a page or file with the system's default app. */
export function openExternal(target: string) {
    if (config.os === 'macos') return run('open', [target]);
    if (config.os === 'windows') return run('cmd', ['/c', 'start', '', target]);
    return run('xdg-open', [target]);
}
