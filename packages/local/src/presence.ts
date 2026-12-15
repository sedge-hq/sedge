import { defineSignal, field, type Happening, type Kit, type Plugin } from '@sedge-hq/kit';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { networkInterfaces } from 'node:os';
import { advertised, instanceName, type Service, services } from './bonjour';
import { type Run, run } from './run';

/** A neighbour this machine knows the hardware address of, and whether it answered lately. */
export interface Neighbour {
    readonly ip: string;
    readonly mac: string;
    /** Linux says when an entry was just confirmed; elsewhere an entry may be minutes old. */
    readonly fresh: boolean;
}

/** `a:b:c:d:e:f`, `AA-BB-…` and the like, as `0a:0b:…`. */
export const mac = (text: string) =>
    text
        .toLowerCase()
        .split(/[:-]/)
        .map((part) => part.padStart(2, '0'))
        .join(':');

const MAC = /([0-9a-f]{1,2}(?:[:-][0-9a-f]{1,2}){5})/i;

/** The neighbour table as `ip neigh`, `arp -an` (macOS, Linux) or `arp -a` (Windows) print it. */
export const neighbours = (printed: string): Array<Neighbour> =>
    printed.split(/\r?\n/).flatMap((line): Array<Neighbour> => {
        // ip neigh: 192.168.1.20 dev wlan0 lladdr aa:bb:cc:dd:ee:ff REACHABLE
        const linux = /^(\S+) dev \S+ lladdr (\S+)(?: router)? (\w+)/.exec(line.trim());
        if (linux) {
            return [
                {
                    ip: linux[1]!,
                    mac: mac(linux[2]!),
                    fresh: ['REACHABLE', 'PERMANENT'].includes(linux[3]!),
                },
            ];
        }
        // arp -an: ? (192.168.1.20) at a:b:c:d:e:f on en0 ifscope [ethernet]
        const bsd = /\(([^)]+)\) at (\S+)/.exec(line);
        if (bsd) return MAC.test(bsd[2]!) ? [{ ip: bsd[1]!, mac: mac(bsd[2]!), fresh: false }] : [];
        // arp -a on Windows:   192.168.1.20          aa-bb-cc-dd-ee-ff     dynamic
        const windows = /^\s*(\d+\.\d+\.\d+\.\d+)\s+([0-9a-f-]{17})\s+\w+/i.exec(line);
        if (windows) return [{ ip: windows[1]!, mac: mac(windows[2]!), fresh: false }];
        return [];
    });

export interface Machine {
    readonly run: Run;
    readonly advertised?: typeof advertised;
    readonly connected?: (ipv4: boolean) => boolean;
    readonly platform: NodeJS.Platform;
    /** A host name's address, or undefined. */
    readonly lookup: (host: string) => Promise<string | undefined>;
}

const machine: Machine = {
    run,
    platform: process.platform,
    connected: (ipv4) =>
        Object.values(networkInterfaces()).some((addrs) =>
            addrs?.some((a) => !a.internal && (!ipv4 || a.family === 'IPv4')),
        ),
    lookup: (host) =>
        dnsLookup(host, { family: 4 }).then(
            (found) => found.address,
            () => undefined,
        ),
};

const ping = (platform: NodeJS.Platform, host: string): Array<string> =>
    platform === 'win32'
        ? ['ping', '-n', '1', '-w', '1000', host]
        : platform === 'darwin'
          ? ['ping', '-c', '1', '-t', '2', host]
          : ['ping', '-c', '1', '-W', '2', host];

const table = async ({ run, platform }: Machine): Promise<Array<Neighbour>> => {
    if (platform === 'linux') {
        const ip = await run(['ip', 'neigh', 'show']);
        if (ip.code === 0) return neighbours(ip.out);
    }
    const arp = await run(platform === 'win32' ? ['arp', '-a'] : ['arp', '-an']);
    return arp.code === 0 ? neighbours(arp.out) : [];
};

interface Settings {
    readonly events?: 'Network device' | Service | undefined;
    readonly device?: string | undefined;
    readonly mac?: string | undefined;
    readonly name?: string | undefined;
    readonly seconds?: number | undefined;
    readonly away?: number | undefined;
}

/** Whether the device is on the network now, and the address it has. */
export const look = async (
    s: Settings,
    m: Machine,
): Promise<{ here: boolean; ip?: string; mac?: string }> => {
    const wanted = s.mac ? mac(s.mac) : undefined;
    let ip =
        s.device && isIP(s.device) ? s.device : s.device ? await m.lookup(s.device) : undefined;
    if (!ip && wanted) ip = (await table(m)).find((n) => n.mac === wanted)?.ip;
    const target = ip ?? s.device;
    let answered = false;
    if (target) {
        const pinged = await m.run(ping(m.platform, target));
        if (pinged.code === 127) throw new Error('ping is not available on this system');
        answered = pinged.code === 0;
    }
    const known = await table(m);
    const entry = known.find((n) => (wanted ? n.mac === wanted : n.ip === ip));
    // With a MAC, the address that answered must be that device's; without, an answer is enough.
    const here = wanted
        ? entry !== undefined && (entry.fresh || (answered && entry.ip === ip))
        : answered || (entry?.fresh ?? false);
    return {
        here,
        ...((entry?.ip ?? ip) ? { ip: entry?.ip ?? ip } : {}),
        ...(entry ? { mac: entry.mac } : {}),
    };
};

const clock = (at: number) =>
    new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function validate(s: Settings) {
    if (s.events && s.events !== 'Network device') {
        instanceName(s.device ?? '');
        if (s.mac) throw new Error('For a Bonjour device use only its advertised name.');
    } else {
        if (!s.device?.trim() && !s.mac)
            throw new Error('Give the device’s address or name, or its MAC.');
        if (s.device && /^\s*-/.test(s.device)) throw new Error('Enter a device address or name.');
        if (s.mac && MAC.exec(s.mac)?.[0] !== s.mac)
            throw new Error('Enter all six parts of the MAC address.');
    }
}

async function* watch(s: Settings, kit: Kit, m: Machine): AsyncGenerator<Happening> {
    const service = s.events && s.events !== 'Network device' ? s.events : undefined;
    const identity = JSON.stringify([service, s.device, s.mac]);
    const old = await kit.memo.get('device');
    let changed = old !== identity;
    let baseline = changed && (old !== undefined || !!service);
    const name = s.name ?? s.device ?? s.mac!;
    const every = Math.max(s.seconds ?? 60, service ? 5 : 0.01) * 1000;
    const away = Math.max(s.away ?? 5, 0) * 60_000;
    while (!kit.signal.aborted) {
        // An offline computer cannot tell whether someone else left the network.
        if (m.connected && !m.connected(!!service)) {
            kit.status('Waiting for this computer to reconnect');
            await kit.sleep(every);
            continue;
        }
        const found: Awaited<ReturnType<typeof look>> = service
            ? { here: await (m.advertised ?? advertised)(s.device!, service, kit.signal) }
            : await look(s, m);
        if (kit.signal.aborted) return;
        if (!found.here && m.connected && !m.connected(!!service)) {
            kit.status('Waiting for this computer to reconnect');
            await kit.sleep(every);
            continue;
        }
        const at = Date.now();
        const was = baseline ? undefined : await kit.memo.get('here');
        const seen = Number((await kit.memo.get('seen')) ?? at);
        if (found.here) await kit.memo.set('seen', String(at));
        const details = {
            device: s.device ?? found.ip,
            ...(service ? { service } : {}),
            name,
            ...(found.ip ? { ip: found.ip } : {}),
            ...(found.mac ? { mac: found.mac } : {}),
        };
        if (was === undefined) {
            await kit.memo.set('here', String(found.here));
            if (!found.here) await kit.memo.set('seen', String(at - away));
        } else if (found.here && was === 'false') {
            await kit.memo.set('here', 'true');
            yield {
                text: service
                    ? name + ' is available.'
                    : `${name} joined the network${found.ip ? ` (${found.ip})` : ''}.`,
                details: { event: 'joined', present: true, ...details },
            };
        } else if (!found.here && was === 'true' && at - seen >= away) {
            await kit.memo.set('here', 'false');
            yield {
                text: service
                    ? name + ' is no longer available.'
                    : `${name} left the network (last seen ${clock(seen)}).`,
                details: {
                    event: 'left',
                    present: false,
                    ...details,
                    lastSeen: new Date(seen).toISOString(),
                },
            };
        }
        if (changed) {
            await kit.memo.set('device', identity);
            changed = false;
        }
        baseline = false;
        const here = found.here || (was === 'true' && at - seen < away);
        kit.status(
            found.here
                ? `${name} is here${found.ip ? ` (${found.ip})` : ''}`
                : here
                  ? `${name} hasn't answered since ${clock(seen)}`
                  : `${name} is away`,
        );
        await kit.sleep(every);
    }
}

/** The presence kind, with the commands it runs given: tests hand it a fake machine. */
export const presence = (m: Machine): Plugin =>
    defineSignal({
        name: 'presence',
        summary: 'a network device or a named Bonjour service becoming available or going away',
        settings: {
            events: field.optional(
                field.oneOf(
                    ['Network device', ...(Object.keys(services) as Service[])],
                    'Choose a network device by address, or a Bonjour device by its exact advertised name. The name is sent on this network.',
                ),
            ),
            device: field.optional(
                field.text(
                    'Enter a network address or host name, or the exact Bonjour name for a service.',
                ),
            ),
            mac: field.optional(
                field.text(
                    'Its hardware (MAC) address, aa:bb:cc:dd:ee:ff: found in this machine’s ARP table, so it is known even when its address changes.',
                ),
            ),
            name: field.optional(field.text('What to call it: "Ada’s phone".')),
            seconds: field.optional(field.number('How often to look, in seconds. Default: 60.')),
            away: field.optional(
                field.number(
                    'Minutes without an answer before it counts as gone; phones sleep their Wi-Fi. Default: 5.',
                ),
            ),
        },
        validate,
        watch: (s, kit) => watch(s, kit, m),
    });

/** A device joining or leaving the local network. */
export default presence(machine);
