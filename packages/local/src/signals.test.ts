import type { Happening } from '@sedge-hq/kit';
import { mkdtemp, rename, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import files, { settled } from './files';
import { mac, neighbours, presence, type Machine as PresenceMachine } from './presence';
import type { Ran } from './run';
import syslog, { framer, parseSyslog } from './syslog';
import {
    activeApps,
    look,
    macPower,
    system,
    type Machine as SystemMachine,
    windowsPower,
} from './system';

const fakeHost = () => {
    const memo = new Map<string, string>();
    const happened: Array<Happening> = [];
    const statuses: Array<string> = [];
    return {
        happened,
        statuses,
        memo,
        host: {
            status: (line: string) => void statuses.push(line),
            memoGet: async (key: string) => memo.get(key),
            memoSet: async (key: string, value: string) => void memo.set(key, value),
            happened: async (h: Happening) => void happened.push(h),
            received: async () => {},
            claim: async () => false,
        },
    };
};
const until = async (check: () => boolean, tries = 500) => {
    for (let i = 0; i < tries && !check(); i++) await Bun.sleep(10);
};
const freePort = () => {
    const probe = Bun.serve({ port: 0, fetch: () => new Response() });
    const port = probe.port!;
    void probe.stop(true);
    return port;
};

describe('files, settling', () => {
    it('waits for a file to hold still, so a download written in pieces is one event', () => {
        const pending = new Map();
        const t = 1_000_000;
        // First seen half-written, with a time of change just now.
        expect(settled({}, { 'a.pdf': `10:${t}` }, pending, 2000, t).ready).toEqual({});
        expect(settled({}, { 'a.pdf': `20:${t + 1000}` }, pending, 2000, t + 1000).ready).toEqual(
            {},
        );
        // Still the same a second later: not yet.
        expect(settled({}, { 'a.pdf': `20:${t + 1000}` }, pending, 2000, t + 2000)).toEqual({
            ready: {},
            waiting: 1,
        });
        // Held still for the settle time: ready.
        expect(settled({}, { 'a.pdf': `20:${t + 1000}` }, pending, 2000, t + 3000).ready).toEqual({
            'a.pdf': `20:${t + 1000}`,
        });
    });

    it('takes a file last changed long enough ago at once, with what else changed', () => {
        const t = 1_000_000;
        expect(
            settled({ 'gone.txt': '1:1' }, { 'old.csv': `5:${t - 60_000}` }, new Map(), 2000, t)
                .ready,
        ).toEqual({ 'old.csv': `5:${t - 60_000}` });
        // A removal waits for the file still being written, to be reported with it.
        expect(settled({ 'gone.txt': '1:1' }, { 'new.csv': `5:${t}` }, new Map(), 2000, t)).toEqual(
            { ready: { 'gone.txt': '1:1' }, waiting: 1 },
        );
    });

    it('reports a file that never holds still after a minute anyway', () => {
        const pending = new Map();
        const t = 1_000_000;
        for (let i = 0; i < 60; i++) {
            expect(
                settled({}, { 'app.log': `${i}:${t + i * 1000}` }, pending, 2000, t + i * 1000)
                    .ready,
            ).toEqual({});
        }
        expect(
            settled({}, { 'app.log': `60:${t + 60_000}` }, pending, 2000, t + 60_000).ready,
        ).toEqual({
            'app.log': `60:${t + 60_000}`,
        });
    });

    it('reports a download once, under its final name, and skips the partial file', async () => {
        const dir = await mkdtemp(join(tmpdir(), 'sedge-settle-'));
        const { host, happened, statuses } = fakeHost();
        const running = files.start({ path: dir, seconds: 0.02, settle: 0.3 }, host);
        await until(() => statuses.length > 0);
        const partial = join(dir, 'report.pdf.crdownload');
        await writeFile(partial, 'part 1');
        await Bun.sleep(100);
        await writeFile(partial, 'part 1, part 2');
        await writeFile(join(dir, '.notes.txt.swp'), 'editor noise');
        await rename(partial, join(dir, 'report.pdf'));
        await until(() => happened.length > 0);
        await Bun.sleep(400);
        await running.stop();
        expect(happened.map((h) => h.text)).toEqual([`In ${dir}: 1 created.\n+ report.pdf`]);
    });

    it('with an empty skip list, reports the files it would otherwise leave out', async () => {
        const dir = await mkdtemp(join(tmpdir(), 'sedge-skip-'));
        const { host, happened, statuses } = fakeHost();
        const running = files.start({ path: dir, seconds: 0.02, settle: 0, skip: [] }, host);
        await until(() => statuses.length > 0);
        await writeFile(join(dir, 'draft.tmp'), 'x');
        await until(() => happened.length > 0);
        await running.stop();
        expect(happened[0]?.text).toBe(`In ${dir}: 1 created.\n+ draft.tmp`);
    });
});

/**
 * Syslog, once it listens. It needs its port free for UDP and TCP, and another program can have
 * either: then its first status says it failed, and this tries another port.
 */
const listening = async () => {
    const said: Array<string> = [];
    for (let tries = 0; tries < 10; tries++) {
        const port = freePort();
        const { host, happened, statuses } = fakeHost();
        const running = syslog.start({ port }, host);
        await until(() => statuses.length > 0);
        if (statuses[0]?.startsWith('listening')) return { port, running, happened };
        await running.stop();
        said.push(statuses[0] ?? 'no status');
        if (statuses.length === 0) break;
    }
    throw new Error(`syslog never listened: ${said.join('; ')}`);
};

describe('syslog', () => {
    it('reads RFC 5424 and the BSD form routers send', () => {
        expect(
            parseSyslog(
                '<165>1 2024-05-01T12:00:00.003Z nas.local smartd 4242 ID47 [exampleSDID@32473 iut="3"] ﻿Disk /dev/sda failing',
            ),
        ).toEqual({
            level: 5,
            severity: 'notice',
            facility: 'local4',
            time: '2024-05-01T12:00:00.003Z',
            host: 'nas.local',
            app: 'smartd',
            pid: '4242',
            message: 'Disk /dev/sda failing',
        });
        expect(parseSyslog('<11>May  1 12:00:00 router dnsmasq[312]: no address range')).toEqual({
            level: 3,
            severity: 'error',
            facility: 'user',
            time: 'May  1 12:00:00',
            host: 'router',
            app: 'dnsmasq',
            pid: '312',
            message: 'no address range',
        });
        expect(parseSyslog('<28>kernel: link down')).toMatchObject({
            severity: 'warning',
            facility: 'daemon',
            app: 'kernel',
            message: 'link down',
        });
        expect(parseSyslog('just text')).toMatchObject({
            severity: 'notice',
            message: 'just text',
        });
    });

    it('frames TCP by octet counting or by line, across chunks', () => {
        const next = framer();
        const enc = new TextEncoder();
        expect(next(enc.encode('15 <13>hello w'))).toEqual([]);
        expect(next(enc.encode('orld<13>line one\r\n<13>line'))).toEqual([
            '<13>hello world',
            '<13>line one',
        ]);
        expect(next(enc.encode(' two\n'))).toEqual(['<13>line two']);
    });

    it('turns UDP and TCP messages from devices into events', async () => {
        const { port, running, happened } = await listening();
        const udp = await Bun.udpSocket({});
        try {
            // UDP may drop a message, even on one machine: send it again if it doesn't arrive.
            for (let sent = 0; sent < 5 && happened.length === 0; sent++) {
                udp.send(
                    '<11>May  1 12:00:00 router dnsmasq[312]: no address range',
                    port,
                    '127.0.0.1',
                );
                await until(() => happened.length > 0, 100);
            }
            const tcp = await Bun.connect({
                hostname: '127.0.0.1',
                port,
                socket: { data: () => {} },
            });
            tcp.write('<165>1 - nas smartd - - - Disk failing\n');
            await until(() => happened.length > 1);
            tcp.end();
        } finally {
            udp.close();
            await running.stop();
        }
        expect(happened).toEqual([
            {
                text: 'error from router dnsmasq: no address range',
                details: {
                    level: 3,
                    severity: 'error',
                    facility: 'user',
                    time: 'May  1 12:00:00',
                    host: 'router',
                    app: 'dnsmasq',
                    pid: '312',
                    message: 'no address range',
                    from: '127.0.0.1',
                },
            },
            {
                text: 'notice from nas smartd: Disk failing',
                details: {
                    level: 5,
                    severity: 'notice',
                    facility: 'local4',
                    host: 'nas',
                    app: 'smartd',
                    message: 'Disk failing',
                    from: '127.0.0.1',
                },
            },
        ]);
    }, 30_000);
});

/** A machine whose commands answer from a script the test changes as it goes. */
const scripted = (answer: (argv: ReadonlyArray<string>) => Ran) => {
    const ran: Array<string> = [];
    return {
        ran,
        run: async (argv: ReadonlyArray<string>) => {
            ran.push(argv.join(' '));
            return answer(argv);
        },
    };
};

describe('presence', () => {
    it('reads neighbour tables from Linux, macOS and Windows', () => {
        expect(
            neighbours(
                [
                    '192.168.1.20 dev wlan0 lladdr aa:bb:cc:dd:ee:ff REACHABLE',
                    '192.168.1.21 dev wlan0 lladdr aa:bb:cc:dd:ee:00 STALE',
                    '192.168.1.22 dev wlan0  FAILED',
                    '? (192.168.1.30) at a:b:c:d:e:f on en0 ifscope [ethernet]',
                    '? (192.168.1.31) at (incomplete) on en0 ifscope [ethernet]',
                    '  192.168.1.40          11-22-33-44-55-66     dynamic',
                ].join('\n'),
            ),
        ).toEqual([
            { ip: '192.168.1.20', mac: 'aa:bb:cc:dd:ee:ff', fresh: true },
            { ip: '192.168.1.21', mac: 'aa:bb:cc:dd:ee:00', fresh: false },
            { ip: '192.168.1.30', mac: '0a:0b:0c:0d:0e:0f', fresh: false },
            { ip: '192.168.1.40', mac: '11:22:33:44:55:66', fresh: false },
        ]);
        expect(mac('AA-B-0C-D-E-F')).toBe('aa:0b:0c:0d:0e:0f');
    });

    it('says when a phone found by its MAC joins, and that it left only after the grace time', async () => {
        let home = false;
        // When the phone last answered: the grace time runs from there, not from when the test
        // sent it away (a slow machine can poll well before that).
        let lastSeen = 0;
        const { run, ran } = scripted((argv) => {
            if (argv[0] === 'ping') {
                if (home) lastSeen = Date.now();
                return { code: home ? 0 : 2, out: '' };
            }
            if (argv[0] === 'arp') {
                if (home) lastSeen = Date.now();
                return {
                    code: 0,
                    out: home
                        ? '? (192.168.1.20) at 0:11:22:33:44:55 on en0 ifscope [ethernet]'
                        : '',
                };
            }
            return { code: 1, out: '' };
        });
        const machine: PresenceMachine = { run, platform: 'darwin', lookup: async () => undefined };
        const { host, happened, statuses } = fakeHost();
        const running = presence(machine).start(
            { mac: '00:11:22:33:44:55', name: 'Ada’s phone', seconds: 0.02, away: 0.005 },
            host,
        );
        await until(() => statuses.length > 0);
        home = true;
        await until(() => happened.length === 1);
        home = false;
        await until(() => happened.length === 2);
        const after = Date.now() - lastSeen;
        await running.stop();
        expect(happened[0]).toEqual({
            text: 'Ada’s phone joined the network (192.168.1.20).',
            details: {
                event: 'joined',
                present: true,
                device: '192.168.1.20',
                name: 'Ada’s phone',
                ip: '192.168.1.20',
                mac: '00:11:22:33:44:55',
            },
        });
        expect(happened[1]?.details).toMatchObject({ event: 'left', present: false });
        // 0.005 minutes is 300 ms of silence before it counts as gone.
        expect(after).toBeGreaterThanOrEqual(250);
        expect(ran).toContain('ping -c 1 -t 2 192.168.1.20');
    });

    it('on Linux, counts a device that answers ARP but not ping as here', async () => {
        const { run } = scripted((argv) =>
            argv[0] === 'ping'
                ? { code: 1, out: '' }
                : argv[0] === 'ip'
                  ? { code: 0, out: '10.0.0.5 dev eth0 lladdr aa:aa:aa:aa:aa:aa REACHABLE' }
                  : { code: 1, out: '' },
        );
        const { host, statuses } = fakeHost();
        const running = presence({ run, platform: 'linux', lookup: async () => undefined }).start(
            { device: '10.0.0.5', seconds: 0.02 },
            host,
        );
        await until(() => statuses.length > 0);
        await running.stop();
        expect(statuses[0]).toBe('10.0.0.5 is here (10.0.0.5)');
    });
});

describe('system', () => {
    it('compares names across operating systems without matching helpers or partial names', () => {
        const apps = ['Sedge', 'Zoom', 'Spotify', 'Safari', 'Mail'];
        expect(
            activeApps(
                apps,
                '/Applications/Safari.app/Contents/MacOS/Safari\n/Applications/zoom.us.app/Contents/MacOS/Zoom\n/Applications/Mail.app/Contents/Frameworks/MailHelper',
                'darwin',
            ),
        ).toEqual(['Zoom', 'Safari']);
        expect(activeApps(apps, 'COMMAND\nspotify\nmy-mail\nzoom-helper', 'linux')).toEqual([
            'Spotify',
        ]);
        expect(activeApps(apps, '"SEDGE.EXE","589"\n"MailHelper.exe","4"', 'win32')).toEqual([
            'Sedge',
        ]);
    });
    it('spots drives appearing and disappearing without listing their files or reporting failed checks as removals', async () => {
        const base = '20 1 0:9 / / rw - tmpfs tmpfs rw';
        const cases = [
            [
                'darwin',
                '/dev/test on / (apfs, local)',
                '//secret.host/share on /Volumes/Family photos (smbfs, nodev)',
                '/Volumes/Family photos',
            ],
            [
                'linux',
                base,
                '23 1 8:65 / /run/media/demo/Family\\040photos rw - ext4 /dev/sdz1 rw',
                '/run/media/demo/Family photos',
            ],
            ['win32', 'C:\\', 'D:\\', 'D:\\'],
        ] as const;
        for (const [platform, initial, row, expected] of cases) {
            let table: string | undefined = initial;
            const m: SystemMachine = {
                platform,
                now: Date.now,
                read: async (path) => (path === '/proc/self/mountinfo' ? table : undefined),
                list: async () => [],
                run: async () => ({ code: table ? 0 : 1, out: table ?? '' }),
                space: async () => ({ total: 1000, free: 900 }),
            };
            const settings = { volumes: true };
            const start = await look(settings, m, undefined);
            expect(start.found).toEqual([]);
            table += '\n' + row;
            const plugged = await look(settings, m, start.seen);
            expect(plugged.found.map((e) => e.details)).toContainEqual(
                expect.objectContaining({ event: 'mounted', path: expected }),
            );
            expect(JSON.stringify(plugged)).not.toContain('secret.host');
            table = undefined;
            const unavailable = await look(settings, m, plugged.seen);
            expect(unavailable.found).toEqual([]);
            table = initial;
            const removed = await look(settings, m, unavailable.seen);
            expect(removed.found.map((e) => e.details)).toContainEqual(
                expect.objectContaining({ event: 'unmounted', path: expected }),
            );
            expect((await look(settings, m, removed.seen)).found).toEqual([]);
        }
    });

    it('sends one event per app or interface change and keeps other processes and addresses private', async () => {
        let ps: Ran = { code: 0, out: 'my-unrelated-process\nzoom' };
        let active = '';
        const m: SystemMachine = {
            platform: 'linux',
            run: async () => ps,
            now: Date.now,
            read: async () => undefined,
            list: async () => [],
            space: async () => ({ total: 1000, free: 900 }),
            network: () =>
                active
                    ? {
                          [active]: [
                              {
                                  internal: false,
                                  address: '192.168.0.3',
                                  family: 'IPv4',
                                  mac: '11:22:33:44:55:66',
                                  netmask: '255.255.255.0',
                                  cidr: '192.168.0.3/24',
                              },
                          ],
                      }
                    : {},
        };
        const settings = { apps: ['Zoom', 'Sedge'], network: true };
        const baseline = await look(settings, m, undefined);
        expect(baseline.found).toEqual([]);
        ps = { code: 1, out: '' };
        const missing = await look(settings, m, baseline.seen);
        expect(missing.found).toEqual([]);
        ps = { code: 0, out: 'my-unrelated-process\nsedge' };
        active = 'eth0';
        const on = await look(settings, m, missing.seen);
        expect(on.found.map((h) => h.details)).toEqual([
            { event: 'app-closed', app: 'Zoom', open: false },
            { event: 'app-opened', app: 'Sedge', open: true },
            { event: 'network-up', active: true, count: 1 },
        ]);
        expect(JSON.stringify(on)).not.toMatch(/my-unrelated-process|192\.168|11:22/);
        expect((await look(settings, m, on.seen)).found).toEqual([]);
        active = 'wlan0';
        expect((await look(settings, m, on.seen)).found[0]?.details).toMatchObject({
            event: 'network-changed',
        });
        active = '';
        expect((await look(settings, m, on.seen)).found[0]?.details).toMatchObject({
            event: 'network-down',
        });
    });
    it('reads macOS and Windows power', () => {
        expect(
            macPower(
                "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t18%; discharging; 0:40 remaining present: true",
            ),
        ).toEqual({ onPower: false, battery: 18 });
        expect(macPower("Now drawing from 'AC Power'\n")).toEqual({ onPower: true });
        expect(windowsPower('{"EstimatedChargeRemaining":55,"BatteryStatus":2}')).toEqual({
            onPower: true,
            battery: 55,
        });
        expect(windowsPower('')).toEqual({ onPower: true });
    });

    it('can watch only a battery threshold without checking storage or sending plug and wake alerts', async () => {
        let onPower = true,
            level = 55,
            clock = 0,
            diskChecks = 0;
        const { host, statuses, happened } = fakeHost();
        const plugin = system({
            platform: 'darwin',
            run: async () => ({
                code: 0,
                out:
                    "Now drawing from '" +
                    (onPower ? 'AC' : 'Battery') +
                    " Power'\n -InternalBattery-0 (id=1)\t" +
                    level +
                    '%; x',
            }),
            read: async () => undefined,
            list: async () => [],
            space: async () => {
                diskChecks++;
                return { total: 100, free: 99 };
            },
            now: () => Date.now() + clock,
        });
        expect(plugin.check({ events: 'App changes' })).toContain('app name');
        expect(plugin.check({ events: 'Low battery', battery: 0 })).toContain('percent');
        const run = plugin.start({ events: 'Low battery', battery: 25, seconds: 0.02 }, host);
        try {
            await until(() => statuses.some((s) => s.includes('on power')));
            onPower = false;
            clock += 3600000;
            await until(() => statuses.some((s) => s.includes('on battery')));
            level = 23;
            await until(() => happened.some((h) => h.text.includes('Battery low')));
            expect(happened.map((h) => h.text)).toEqual(['Battery low: 23%, on battery.']);
            expect(diskChecks).toBe(0);
        } finally {
            await run.stop();
        }
    });

    it('reports unplugging, low battery, a full disk, the screen locking and waking from sleep, each once', async () => {
        const state = { battery: 50, onPower: true, free: 50, locked: false, clock: 0 };
        const { run } = scripted((argv) => {
            if (argv[0] === 'pmset')
                return {
                    code: 0,
                    out: `Now drawing from '${state.onPower ? 'AC Power' : 'Battery Power'}'\n -InternalBattery-0 (id=1)\t${state.battery}%; x`,
                };
            if (argv[0] === 'ioreg')
                return {
                    code: 0,
                    out: `<key>IOConsoleLocked</key>\n\t<${state.locked}/>`,
                };
            return { code: 1, out: '' };
        });
        const machine: SystemMachine = {
            run,
            platform: 'darwin',
            read: async () => undefined,
            list: async () => [],
            space: async () => ({ total: 100, free: state.free }),
            now: () => Date.now() + state.clock,
        };
        const { host, happened, statuses } = fakeHost();
        const running = system(machine).start(
            { paths: ['/data'], lock: true, seconds: 0.02 },
            host,
        );
        const step = async (change: () => void, events: number) => {
            change();
            await until(() => happened.length >= events);
            await Bun.sleep(60);
        };
        await until(() => statuses.length > 0);
        await step(() => (state.onPower = false), 1);
        await step(() => (state.battery = 15), 2);
        await step(() => (state.battery = 12), 2);
        await step(() => (state.free = 5), 3);
        await step(() => (state.locked = true), 4);
        await step(() => (state.clock += 2 * 3_600_000), 5);
        await running.stop();
        expect(happened.map((h) => h.text)).toEqual([
            'Unplugged: on battery, battery at 50%.',
            'Battery low: 15%, on battery.',
            'Disk nearly full: /data is 95% full, 0 GB free.',
            'The screen locked.',
            'This machine woke after about 120 min asleep.',
        ]);
        expect(happened.map((h) => (h.details as { event: string }).event)).toEqual([
            'on-battery',
            'battery-low',
            'disk-full',
            'locked',
            'woke',
        ]);
    });

    // statfs on a real folder, on whatever this runs on.
    it('reads this machine’s disk', async () => {
        const { host, statuses } = fakeHost();
        const running = (await import('./system')).default.start(
            { paths: [tmpdir()], battery: 0, seconds: 10 },
            host,
        );
        // PowerShell (Windows) can take seconds to start on a busy machine.
        await until(() => statuses.length > 0, 2500);
        await running.stop();
        expect(statuses[0]).toMatch(/% full/);
    }, 30_000);
});
