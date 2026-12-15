import {
    isDevBuild,
    loadConfig,
    type SedgeConfig,
    sedgePaths,
    splitModel,
    VERSION,
} from '@sedge-hq/core';
import { PROTOCOL, connectorStatus, type ConnectionInfo } from '@sedge-hq/protocol';
import { Console, Effect } from 'effect';
import { access, constants, lstat, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { Daemon, DaemonLive, isListening } from './client';

export interface Finding {
    readonly level: 'ok' | 'warn' | 'fail';
    readonly text: string;
}

/** What `sedge doctor` looked at. Anything it couldn't see is left out. */
export interface Observed {
    readonly config: SedgeConfig | { readonly error: string };
    readonly home: { readonly writable: boolean; readonly path: string };
    readonly daemon?:
        | { readonly running: false }
        | {
              readonly running: true;
              readonly version: string;
              readonly pid: number;
              /** Whether it speaks this binary's protocol, so the checks below could ask it. */
              readonly current: boolean;
          };
    readonly connections?: ReadonlyArray<ConnectionInfo>;
    readonly models?: ReadonlyArray<string>;
    readonly agents?: ReadonlyArray<string>;
    /** Why the sandbox can't run here, when it's on and can't. */
    readonly sandboxProblem?: string;
}

const ok = (text: string): Finding => ({ level: 'ok', text });
const warn = (text: string): Finding => ({ level: 'warn', text });
const fail = (text: string): Finding => ({ level: 'fail', text });

/** What's wrong, and what's fine, from what was observed. */
export const diagnose = (seen: Observed): ReadonlyArray<Finding> => {
    const findings: Array<Finding> = [];
    if ('error' in seen.config) {
        findings.push(fail(`The config doesn't read: ${seen.config.error}`));
        return findings;
    }
    const config = seen.config;
    findings.push(ok('The config reads.'));
    findings.push(
        seen.home.writable
            ? ok(`sedge's home (${seen.home.path}) is writable.`)
            : fail(`sedge can't write to its home, ${seen.home.path}.`),
    );

    if (!seen.daemon?.running) {
        findings.push(warn('The daemon is not running: `sedge start` starts it.'));
    } else if (!seen.daemon.current) {
        findings.push(
            warn(
                `The daemon is sedge ${seen.daemon.version} (pid ${seen.daemon.pid}), not this ${VERSION}: \`sedge start\` replaces it.`,
            ),
        );
    } else {
        findings.push(
            ok(`The daemon is running (sedge ${seen.daemon.version}, pid ${seen.daemon.pid}).`),
        );
    }

    for (const connection of seen.connections ?? []) {
        const label = `${connection.name} (${connection.kind})`;
        if (connection.enabled === false) {
            findings.push(ok(`${label} is off: ${connection.status}.`));
        } else if (connection.type === 'unknown' || !connection.running) {
            findings.push(fail(`${label}: ${connection.status}.`));
        } else if (['Needs attention', 'Finish pairing'].includes(connectorStatus(connection))) {
            findings.push(warn(`${label}: ${connection.status}.`));
        } else {
            findings.push(ok(`${label}: ${connection.status}.`));
        }
    }

    const agents = new Set(['main', ...(seen.agents ?? [])]);
    if (seen.agents) {
        for (const [name, entry] of Object.entries(config.connections ?? {})) {
            if (entry.agent && !agents.has(entry.agent))
                findings.push(
                    fail(`${name} belongs to the agent "${entry.agent}", which doesn't exist.`),
                );
        }
    }

    if (seen.models) {
        const available = new Set(seen.models);
        const wanted: Array<[string, string]> = [
            ...(config.model ? [['the daemon', config.model] as [string, string]] : []),
            ...(config.triageModel ? [['triage', config.triageModel] as [string, string]] : []),
            ...Object.entries(config.agents ?? {}).flatMap(([name, a]) =>
                a.model ? [[`the agent ${name}`, a.model] as [string, string]] : [],
            ),
            ...Object.entries(config.connections ?? {}).flatMap(([name, c]) =>
                c.model ? [[name, c.model] as [string, string]] : [],
            ),
        ];
        if (seen.models.length === 0)
            findings.push(fail('No model is logged in: run `sedge` and use /login.'));
        for (const [who, model] of wanted) {
            const { id } = splitModel(model);
            if (!available.has(id))
                findings.push(
                    fail(
                        `${who} is set to ${model}, which isn't a model you're logged in to; runs use the default instead.`,
                    ),
                );
        }
        if (seen.models.length > 0 && wanted.every(([, m]) => available.has(splitModel(m).id)))
            findings.push(ok(`${seen.models.length} model(s) are logged in.`));
    }

    if (config.sandbox?.enabled) {
        findings.push(
            seen.sandboxProblem
                ? fail(
                      `The sandbox is on, but ${seen.sandboxProblem}; commands won't run until that's fixed.`,
                  )
                : ok('The sandbox is on, and can run here.'),
        );
    }
    return findings;
};

/** Why the OS sandbox can't run on this machine, if it can't. */
const sandboxProblem = () => {
    if (process.platform === 'darwin')
        return existsSync('/usr/bin/sandbox-exec') ? undefined : 'this Mac has no sandbox-exec';
    if (process.platform === 'linux') {
        const found = (process.env.PATH ?? '').split(':').some((dir) => existsSync(`${dir}/bwrap`));
        return found ? undefined : 'bubblewrap is not installed';
    }
    return `there is no sandbox on ${process.platform} yet`;
};

const MARK = { ok: '✓', warn: '!', fail: '✗' } as const;

/** A first run creates its home. Check the nearest existing parent without creating anything. */
export async function canWriteHome(home: string) {
    let path = resolve(home);
    for (;;) {
        try {
            const entry = await lstat(path);
            const directory = entry.isSymbolicLink() ? await stat(path).catch(() => null) : entry;
            if (!directory?.isDirectory()) return false;
            await access(path, constants.W_OK | constants.X_OK);
            return true;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || dirname(path) === path)
                return false;
            path = dirname(path);
        }
    }
}

/** `sedge doctor`: looks, changes nothing, and exits non-zero when something is broken. */
export const doctor = Effect.gen(function* () {
    const paths = sedgePaths();
    const config = yield* Effect.promise(() =>
        loadConfig(paths).catch((error: unknown) => ({
            error: error instanceof Error ? error.message.split('\n')[0]! : String(error),
        })),
    );
    const writable = yield* Effect.promise(() => canWriteHome(paths.home));
    let observed: Observed = {
        config,
        home: { writable, path: paths.home },
        ...('error' in config || !config.sandbox?.enabled
            ? {}
            : { sandboxProblem: sandboxProblem() }),
    };
    if (!(yield* isListening(paths))) {
        observed = { ...observed, daemon: { running: false } };
    } else {
        observed = yield* Effect.gen(function* () {
            const { client, info } = yield* Daemon;
            const current = info.protocol === PROTOCOL && (info.version === VERSION || isDevBuild);
            const daemon = {
                running: true as const,
                version: info.version,
                pid: info.pid,
                current,
            };
            if (!current) return { ...observed, daemon };
            const [connections, models, agents] = yield* Effect.all([
                client.Connections(),
                client.Models().pipe(Effect.map((m) => m.available.map((a) => a.id))),
                client.Agents().pipe(Effect.map((all) => all.map((a) => a.name))),
            ]);
            return { ...observed, daemon, connections, models, agents };
        }).pipe(Effect.provide(DaemonLive(paths, { autostart: false, replace: false })));
    }
    const findings = diagnose(observed);
    for (const finding of findings) yield* Console.log(`${MARK[finding.level]} ${finding.text}`);
    if (findings.some((f) => f.level === 'fail')) process.exitCode = 1;
});
