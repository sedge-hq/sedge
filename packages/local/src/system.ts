import { defineSignal, field, type Happening, type Kit, type Plugin } from '@sedge-hq/kit';
import { homedir, networkInterfaces } from 'node:os';
import { join, resolve } from 'node:path';
import { list, read, type Run, run, space } from './run';

export interface Power {
    /** Plugged in (or no battery at all). */
    readonly onPower: boolean;
    /** Percent, when there's a battery. */
    readonly battery?: number;
}

export interface Machine {
    readonly run: Run;
    readonly platform: NodeJS.Platform;
    readonly read: (path: string) => Promise<string | undefined>;
    readonly list: (path: string) => Promise<ReadonlyArray<string>>;
    readonly space: (path: string) => Promise<{ total: number; free: number }>;
    /** The wall clock: a look that comes much later than planned means the machine slept. */
    readonly now: () => number;
    readonly network?: typeof networkInterfaces;
}

const machine: Machine = { run, platform: process.platform, read, list, space, now: Date.now };

/** `pmset -g batt` on macOS. */
export const macPower = (printed: string): Power | undefined => {
    const source = /drawing from '([^']+)'/.exec(printed)?.[1];
    if (!source) return undefined;
    const percent = /InternalBattery[^\n]*?(\d+)%/.exec(printed)?.[1];
    return {
        onPower: source !== 'Battery Power',
        ...(percent ? { battery: Number(percent) } : {}),
    };
};

/** `/sys/class/power_supply` on Linux: mains or USB online, and each battery's capacity. */
const linuxPower = async (m: Machine): Promise<Power | undefined> => {
    const root = '/sys/class/power_supply';
    const supplies = await m.list(root);
    if (supplies.length === 0) return undefined;
    let mains: boolean | undefined;
    let battery: number | undefined;
    let charging = false;
    for (const supply of supplies) {
        const value = async (name: string) => (await m.read(join(root, supply, name)))?.trim();
        const type = await value('type');
        if (type === 'Battery') {
            const capacity = Number(await value('capacity'));
            if (Number.isFinite(capacity)) battery = Math.min(battery ?? 100, capacity);
            const status = await value('status');
            if (status === 'Charging' || status === 'Full') charging = true;
        } else if (type === 'Mains' || type === 'USB' || type === 'USB_C') {
            mains = (mains ?? false) || (await value('online')) === '1';
        }
    }
    return {
        onPower: mains ?? (battery === undefined || charging),
        ...(battery !== undefined ? { battery } : {}),
    };
};

/** `Win32_Battery` as JSON: status 1, 4 and 5 are on battery. */
export const windowsPower = (printed: string): Power | undefined => {
    if (!printed.trim()) return { onPower: true };
    try {
        const found = JSON.parse(printed) as unknown;
        const first = (Array.isArray(found) ? found[0] : found) as {
            EstimatedChargeRemaining?: number;
            BatteryStatus?: number;
        };
        return {
            onPower: ![1, 4, 5].includes(first.BatteryStatus ?? 2),
            ...(typeof first.EstimatedChargeRemaining === 'number'
                ? { battery: first.EstimatedChargeRemaining }
                : {}),
        };
    } catch {
        return undefined;
    }
};

const powershell = (command: string) => [
    'powershell',
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    command,
];

const power = async (m: Machine): Promise<Power | undefined> => {
    if (m.platform === 'darwin') {
        const ran = await m.run(['pmset', '-g', 'batt']);
        return ran.code === 0 ? macPower(ran.out) : undefined;
    }
    if (m.platform === 'linux') return linuxPower(m);
    if (m.platform === 'win32') {
        const ran = await m.run(
            powershell(
                'Get-CimInstance Win32_Battery | Select-Object EstimatedChargeRemaining,BatteryStatus | ConvertTo-Json -Compress',
            ),
        );
        return ran.code === 0 ? windowsPower(ran.out) : undefined;
    }
    return undefined;
};

/** Whether the screen is locked, where that's cheap to ask; undefined where it isn't. */
const locked = async (m: Machine): Promise<boolean | undefined> => {
    if (m.platform === 'darwin') {
        const ran = await m.run(['ioreg', '-n', 'Root', '-d1', '-a']);
        const flag = /<key>IOConsoleLocked<\/key>\s*<(true|false)\/>/.exec(ran.out)?.[1];
        return flag === undefined ? undefined : flag === 'true';
    }
    if (m.platform === 'linux') {
        const session = process.env.XDG_SESSION_ID ?? 'auto';
        const ran = await m.run([
            'loginctl',
            'show-session',
            session,
            '-p',
            'LockedHint',
            '--value',
        ]);
        const value = ran.out.trim();
        return ran.code === 0 && (value === 'yes' || value === 'no') ? value === 'yes' : undefined;
    }
    if (m.platform === 'win32') {
        const ran = await m.run(['tasklist', '/FI', 'IMAGENAME eq LogonUI.exe', '/NH']);
        return ran.code === 0 ? /LogonUI\.exe/i.test(ran.out) : undefined;
    }
    return undefined;
};

/** What a look found, and what's kept between looks to tell what changed. */
export interface Seen {
    readonly onPower?: boolean;
    readonly low?: boolean;
    readonly full?: Readonly<Record<string, boolean>>;
    readonly locked?: boolean;
    readonly running?: ReadonlyArray<string>;
    readonly links?: ReadonlyArray<string>;
    readonly volumes?: ReadonlyArray<string>;
}

const choices = [
    'Low battery',
    'Low disk space',
    'Power changes',
    'Wake from sleep',
    'Screen lock',
    'App changes',
    'Drives',
    'Network changes',
] as const;

interface Settings {
    readonly events?: (typeof choices)[number] | undefined;
    readonly battery?: number | undefined;
    readonly disk?: number | undefined;
    readonly paths?: ReadonlyArray<string> | undefined;
    readonly power?: boolean | undefined;
    readonly sleep?: boolean | undefined;
    readonly lock?: boolean | undefined;
    readonly seconds?: number | undefined;
    readonly apps?: ReadonlyArray<string> | undefined;
    readonly network?: boolean | undefined;
    readonly volumes?: boolean | undefined;
}

/** An explicit choice watches just that change. Existing combined watches keep their settings. */
function selected(s: Settings): Settings {
    if (!s.events) return s;
    return {
        events: s.events,
        seconds: s.seconds,
        battery: s.events === 'Low battery' ? s.battery : 0,
        disk: s.events === 'Low disk space' ? s.disk : 0,
        paths: s.events === 'Low disk space' ? s.paths : undefined,
        apps: s.events === 'App changes' ? s.apps : undefined,
        power: s.events === 'Power changes',
        lock: s.events === 'Screen lock',
        sleep: s.events === 'Wake from sleep',
        volumes: s.events === 'Drives',
        network: s.events === 'Network changes',
    };
}

const expand = (path: string) => resolve(path.replace(/^~(?=$|[/\\])/, homedir()));
const gb = (bytes: number) => Math.round((bytes / 1e9) * 10) / 10;
const minutes = (ms: number) => Math.max(1, Math.round(ms / 60_000));

/** Read process names only. Never store or emit unrelated names, arguments, IPs or MACs. */
const appName = (name: string) =>
    name
        .trim()
        .replace(/\.(app|exe)$/i, '')
        .toLowerCase();
export function activeApps(watched: readonly string[], printed: string, platform: NodeJS.Platform) {
    const live = new Set<string>();
    for (const raw of printed.split(/\r?\n/)) {
        const line = raw.trim();
        if (platform === 'win32') {
            const file = /^"([^"]+)"/.exec(line)?.[1];
            if (file) live.add(appName(file));
        } else {
            const app = /\/([^/]+)\.app\/Contents\/MacOS\/[^/]+$/.exec(line)?.[1];
            if (app) live.add(appName(app));
            live.add(appName(line.split('/').at(-1)!));
        }
    }
    return Array.from(
        new Set(watched.map((s) => s.trim()).filter((s) => s && live.has(appName(s)))),
    );
}

/** Only retain mount points. Device names, file names, network addresses and mount options stay out. */
async function mounted(m: Machine): Promise<string[] | undefined> {
    if (m.platform === 'linux') {
        const table = await m.read('/proc/self/mountinfo');
        if (!table?.trim()) return;
        const paths = table
            .split('\n')
            .map((row) => row.split(' ')[4] ?? '')
            .filter((path) => /^\/(?:run\/media|media|mnt)\/.+/.test(path))
            .map((path) =>
                path.replace(/\\(040|011|012|134)/g, (_, digits: string) =>
                    String.fromCharCode(Number.parseInt(digits, 8)),
                ),
            );
        return [...new Set(paths)].sort();
    }
    if (m.platform === 'darwin') {
        const { code, out } = await m.run(['/sbin/mount']);
        if (code !== 0 || !out.includes(' on / ')) return;
        return [
            ...new Set(
                out.split('\n').flatMap((line) => {
                    const path = / on (\/Volumes\/.+) \([^(]*\)$/.exec(line)?.[1];
                    return path ? [path] : [];
                }),
            ),
        ].sort();
    }
    if (m.platform === 'win32') {
        const { code, out } = await m.run([
            'powershell.exe',
            '-NoProfile',
            '-NonInteractive',
            '-Command',
            '[Environment]::GetLogicalDrives()',
        ]);
        if (code !== 0) return;
        const paths = out
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter((s) => /^[a-z]:\\$/i.test(s));
        return paths.length ? [...new Set(paths)].sort() : undefined;
    }
}

/** One look: the state now, what changed since `before`, and a status line. */
export const look = async (
    s: Settings,
    m: Machine,
    before: Seen | undefined,
): Promise<{ seen: Seen; found: Array<Happening>; status: string }> => {
    const found: Array<Happening> = [];
    const notes: Array<string> = [];
    const threshold = s.battery ?? 20;
    const p = !s.events || s.power !== false || threshold > 0 ? await power(m) : undefined;
    let seen: Seen = {};
    if (p) {
        const low =
            threshold > 0 && !p.onPower && p.battery !== undefined && p.battery <= threshold;
        seen = { onPower: p.onPower, low };
        const level = p.battery === undefined ? '' : `, battery at ${p.battery}%`;
        notes.push(p.onPower ? `on power${level}` : `on battery${level}`);
        if (before?.onPower !== undefined && before.onPower !== p.onPower && s.power !== false) {
            found.push({
                text: p.onPower ? `Plugged in${level}.` : `Unplugged: on battery${level}.`,
                details: {
                    event: p.onPower ? 'on-power' : 'on-battery',
                    onPower: p.onPower,
                    ...(p.battery !== undefined ? { battery: p.battery } : {}),
                },
            });
        }
        if (low && before?.low === false) {
            found.push({
                text: `Battery low: ${p.battery}%, on battery.`,
                details: { event: 'battery-low', onPower: false, battery: p.battery },
            });
        }
    }
    const limit = s.disk ?? 90;
    const full: Record<string, boolean> = {};
    // Measured at the full path, but named as the user wrote it (`~`, `/data`) on every system.
    const paths = limit > 0 || !s.events ? (s.paths?.length ? s.paths : ['~']) : [];
    for (const path of paths) {
        const disk = await m.space(expand(path)).catch(() => undefined);
        if (!disk || disk.total <= 0) {
            notes.push(`can't read ${path}`);
            continue;
        }
        const used = Math.round(100 * (1 - disk.free / disk.total));
        full[path] = limit > 0 && used >= limit;
        notes.push(`${path} ${used}% full`);
        if (full[path] && before?.full?.[path] === false) {
            found.push({
                text: `Disk nearly full: ${path} is ${used}% full, ${gb(disk.free)} GB free.`,
                details: { event: 'disk-full', path, used, free: gb(disk.free) },
            });
        }
    }
    seen = { ...seen, full };
    if (s.lock) {
        const now = await locked(m);
        if (now === undefined) notes.push("can't tell when the screen is locked here");
        else {
            seen = { ...seen, locked: now };
            if (before?.locked !== undefined && before.locked !== now) {
                found.push({
                    text: now ? 'The screen locked.' : 'The screen unlocked.',
                    details: { event: now ? 'locked' : 'unlocked' },
                });
            }
        }
    }
    if (s.apps?.length) {
        const names = await m.run(
            m.platform === 'win32'
                ? ['tasklist', '/FO', 'CSV', '/NH']
                : ['ps', '-A', '-o', 'comm='],
        );
        if (names.code !== 0 || !names.out.trim()) {
            notes.push('App names unavailable');
            seen = { ...seen, running: before?.running };
        } else {
            const running = activeApps(s.apps, names.out, m.platform);
            seen = { ...seen, running };
            notes.push(running.length ? running.join(', ') + ' open' : 'Watched apps closed');
            if (before?.running)
                for (const app of new Set(s.apps.map((n) => n.trim()).filter(Boolean))) {
                    const open = running.includes(app);
                    if (before.running.includes(app) !== open)
                        found.push({
                            text: app + (open ? ' opened.' : ' closed.'),
                            details: { event: open ? 'app-opened' : 'app-closed', app, open },
                        });
                }
        }
    }
    if (s.volumes) {
        const paths = await mounted(m);
        if (!paths) {
            notes.push('Drive list unavailable');
            if (before?.volumes) seen = { ...seen, volumes: before.volumes };
        } else {
            seen = { ...seen, volumes: paths };
            notes.push('Watching drives');
            const previous = before?.volumes;
            if (previous) {
                for (const path of new Set([...previous, ...paths])) {
                    const connected = paths.includes(path);
                    if (connected === previous.includes(path)) continue;
                    const name = path.split('/').at(-1) ?? path;
                    found.push({
                        text: 'Drive ' + (connected ? 'connected' : 'disconnected') + ' — ' + name,
                        details: { event: connected ? 'mounted' : 'unmounted', name, path },
                    });
                }
            }
        }
    }
    if (s.network) {
        const links = Object.entries((m.network ?? networkInterfaces)())
            .filter(([, entries]) =>
                entries?.some((e) => !e.internal && !/^(fe80:|169\.254\.)/i.test(e.address)),
            )
            .map(([name]) => name)
            .sort();
        seen = { ...seen, links };
        notes.push(links.length ? 'Network active' : 'No active network');
        if (before?.links && JSON.stringify(before.links) !== JSON.stringify(links)) {
            const event = !links.length
                ? 'network-down'
                : !before.links.length
                  ? 'network-up'
                  : 'network-changed';
            found.push({
                text: !links.length
                    ? 'All network links disconnected.'
                    : !before.links.length
                      ? 'Network connected.'
                      : 'Active network links changed.',
                details: { event, active: links.length > 0, count: links.length },
            });
        }
    }
    if (s.events === 'Wake from sleep') notes.push('Watching for this computer to wake');
    return { seen, found, status: notes.join(', ') };
};

async function* watch(s: Settings, kit: Kit, m: Machine): AsyncGenerator<Happening> {
    const every = Math.max(s.seconds ?? 60, 0.01) * 1000;
    // Late by more than this, and the machine was asleep rather than busy.
    const late = Math.max(every, 60_000);
    let last: number | undefined;
    while (!kit.signal.aborted) {
        const at = m.now();
        if (last !== undefined && s.sleep !== false && at - last > every + late) {
            const slept = at - last - every;
            yield {
                text: `This machine woke after about ${minutes(slept)} min asleep.`,
                details: {
                    event: 'woke',
                    slept: minutes(slept),
                    since: new Date(last + every).toISOString(),
                },
            };
        }
        last = at;
        const saved = await kit.memo.get('seen');
        const { seen, found, status } = await look(
            s,
            m,
            saved === undefined ? undefined : (JSON.parse(saved) as Seen),
        );
        await kit.memo.set('seen', JSON.stringify(seen));
        kit.status(status || 'nothing to read on this system');
        yield* found;
        await kit.sleep(every);
    }
}

/** The system kind, with the commands it runs given: tests hand it a fake machine. */
export const system = (m: Machine): Plugin =>
    defineSignal({
        name: 'system',
        summary: 'this computer’s battery, power, storage, sleep, lock, network and selected apps',
        settings: {
            events: field.optional(
                field.oneOf(
                    [...choices],
                    'Pick one event for a focused alert. The default watches battery, disk, power and wake together. Drive events include names and paths.',
                ),
            ),
            battery: field.optional(
                field.number(
                    'Alert at or below this percentage while unplugged. Defaults to 20. For combined alerts, enter 0 to turn this off.',
                ),
            ),
            disk: field.optional(
                field.number(
                    'Alert when this percentage of a disk is in use. Defaults to 90. For combined alerts, enter 0 to turn this off.',
                ),
            ),
            paths: field.optional(
                field.list('The disks to watch, by a folder on each. Default: your home folder.'),
            ),
            power: field.optional(
                field.flag('Say when it is plugged in or unplugged. Default: yes.'),
            ),
            sleep: field.optional(field.flag('Say when it wakes from sleep. Default: yes.')),
            lock: field.optional(
                field.flag(
                    'Say when the screen locks and unlocks (macOS, Linux with systemd, Windows). Default: no.',
                ),
            ),
            apps: field.optional(
                field.list(
                    'App names to watch opening or closing, like Zoom or Spotify. Use the process name on Linux.',
                ),
            ),
            volumes: field.optional(
                field.flag(
                    'Tell me when a drive appears or disappears. This shares the drive name and mount path.',
                ),
            ),
            network: field.optional(
                field.flag(
                    'Tell me when network connections appear, change or disconnect. No outside checks.',
                ),
            ),
            seconds: field.optional(field.number('How often to look, in seconds. Default: 60.')),
        },
        validate(s) {
            if (s.events === 'App changes' && !s.apps?.some((app) => app.trim()))
                throw new Error('Enter at least one app name to watch.');
            const percent =
                s.events === 'Low battery'
                    ? s.battery
                    : s.events === 'Low disk space'
                      ? s.disk
                      : undefined;
            if (
                percent !== undefined &&
                (!Number.isFinite(percent) || percent <= 0 || percent > 100)
            )
                throw new Error('Enter a percentage above 0 and up to 100.');
        },
        watch: (s, kit) => watch(selected(s), kit, m),
    });

/** This machine's battery, power, disks, sleep and screen lock. */
export default system(machine);
