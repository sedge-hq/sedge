import { defineSignal, field, type Happening, type Kit } from '@sedge-hq/kit';
import { clip, queue } from './queue';

const KEEP = 8_000;
/** A TCP sender that never ends its line is cut off here. */
const LONGEST = 64 * 1024;

export const SEVERITIES = [
    'emergency',
    'alert',
    'critical',
    'error',
    'warning',
    'notice',
    'info',
    'debug',
] as const;

const FACILITIES = [
    'kern',
    'user',
    'mail',
    'daemon',
    'auth',
    'syslog',
    'lpr',
    'news',
    'uucp',
    'cron',
    'authpriv',
    'ftp',
    'ntp',
    'audit',
    'alert',
    'clock',
    ...Array.from({ length: 8 }, (_, i) => `local${i}`),
];

export interface Syslog {
    readonly level: number;
    readonly severity: (typeof SEVERITIES)[number];
    readonly facility: string;
    readonly host?: string;
    readonly app?: string;
    readonly pid?: string;
    readonly time?: string;
    readonly message: string;
}

const MONTH = /^([A-Z][a-z]{2} {1,2}\d{1,2} \d{2}:\d{2}:\d{2})(?: (.*))?$/s;
const ISO = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)(?: (.*))?$/s;
const TAG = /^([^\s:[\]]+)(?:\[([^\]]*)\])?:$/;

const nil = (value: string | undefined) =>
    value === undefined || value === '-' ? undefined : value;

/**
 * A syslog line, RFC 5424 or the older BSD form (RFC 3164) as routers and NASes send it: with or
 * without a time, a host, or a tag. What doesn't parse is the message, at the default priority.
 */
export const parseSyslog = (line: string): Syslog => {
    const pri = /^<(\d{1,3})>(.*)$/s.exec(line.trim());
    const value = pri ? Math.min(Number(pri[1]), 191) : 13;
    const rest = pri ? pri[2]! : line.trim();
    const level = value % 8;
    const head = {
        level,
        severity: SEVERITIES[level]!,
        facility: FACILITIES[value >> 3] ?? `facility${value >> 3}`,
    };
    const modern =
        /^1 (\S+) (\S+) (\S+) (\S+) (\S+) (-|(?:\[(?:[^\]\\]|\\.)*\])+)(?: (.*))?$/s.exec(rest);
    if (modern) {
        const [, time, host, app, pid, , , message = ''] = modern;
        return {
            ...head,
            ...(nil(time) ? { time: time! } : {}),
            ...(nil(host) ? { host: host! } : {}),
            ...(nil(app) ? { app: app! } : {}),
            ...(nil(pid) ? { pid: pid! } : {}),
            message: message.replace(/^﻿/, '').trim(),
        };
    }
    const stamped = MONTH.exec(rest) ?? ISO.exec(rest);
    const body = stamped ? (stamped[2] ?? '') : rest;
    const words = body.split(' ');
    // "host tag[pid]: message", "tag: message", or only a message.
    const tagged = TAG.exec(words[0] ?? '');
    const hosted = !tagged && words.length > 1 ? TAG.exec(words[1] ?? '') : null;
    const tag = tagged ?? hosted;
    const host = hosted ? words[0] : undefined;
    const message = tag ? words.slice(hosted ? 2 : 1).join(' ') : body;
    return {
        ...head,
        ...(stamped ? { time: stamped[1]! } : {}),
        ...(host ? { host } : {}),
        ...(tag ? { app: tag[1]! } : {}),
        ...(tag?.[2] ? { pid: tag[2] } : {}),
        message: message.trim(),
    };
};

const happeningOf = (line: string, from: string): Happening | undefined => {
    if (!line.trim()) return undefined;
    const parsed = parseSyslog(clip(line, KEEP));
    const host = parsed.host ?? from;
    return {
        text: `${parsed.severity} from ${host}${parsed.app ? ` ${parsed.app}` : ''}: ${parsed.message}`,
        details: { ...parsed, host, from },
    };
};

/**
 * Splits a TCP stream into messages: RFC 6587's octet counting ("12 <34>message") when the sender
 * uses it, otherwise one per line.
 */
export const framer = () => {
    let buffer = Buffer.alloc(0);
    return (chunk: Uint8Array): Array<string> => {
        buffer = Buffer.concat([buffer, chunk]);
        const out: Array<string> = [];
        for (;;) {
            const counted = /^(\d{1,6}) </.exec(buffer.subarray(0, 8).toString('latin1'));
            if (counted) {
                const start = counted[1]!.length + 1;
                const end = start + Number(counted[1]);
                if (buffer.length < end) break;
                out.push(buffer.subarray(start, end).toString('utf8'));
                buffer = buffer.subarray(end);
                continue;
            }
            const newline = buffer.findIndex((byte) => byte === 10 || byte === 0);
            if (newline < 0) {
                if (buffer.length > LONGEST) {
                    out.push(buffer.toString('utf8'));
                    buffer = Buffer.alloc(0);
                }
                break;
            }
            out.push(buffer.subarray(0, newline).toString('utf8').replace(/\r$/, ''));
            buffer = buffer.subarray(newline + 1);
        }
        return out.filter((line) => line.trim() !== '');
    };
};

interface Settings {
    readonly port?: number | undefined;
    readonly host?: string | undefined;
}

async function* listen(s: Settings, kit: Kit): AsyncGenerator<Happening> {
    const port = s.port ?? 5514;
    const hostname = s.host ?? '127.0.0.1';
    const received = queue<Happening>(kit.signal);
    const take = (line: string, from: string) => {
        const happening = happeningOf(line, from);
        if (happening) received.push(happening);
    };
    const udp = await Bun.udpSocket({
        hostname,
        port,
        socket: {
            data: (_socket, data, _port, address) =>
                take(
                    Buffer.from(data)
                        .toString('utf8')
                        .replace(/\r?\n$/, ''),
                    address,
                ),
        },
    });
    const frames = new WeakMap<object, (chunk: Uint8Array) => Array<string>>();
    let tcp: Bun.TCPSocketListener;
    try {
        tcp = Bun.listen({
            hostname,
            port,
            socket: {
                open: (socket) => void frames.set(socket, framer()),
                data: (socket, data) => {
                    for (const line of frames.get(socket)?.(data) ?? [])
                        take(line, socket.remoteAddress);
                },
            },
        });
    } catch (error) {
        udp.close();
        throw error;
    }
    kit.status(`listening for syslog on ${hostname}:${port} (UDP and TCP)`);
    try {
        yield* received;
    } finally {
        udp.close();
        tcp.stop(true);
    }
}

/** Syslog from a NAS, a router, a firewall, a server: each message is an event. */
export default defineSignal({
    name: 'syslog',
    summary: 'syslog messages from a NAS, router, firewall or server, over UDP or TCP',
    settings: {
        port: field.optional(
            field.number('The port to listen on, UDP and TCP. Default: 5514 (514 needs root).'),
        ),
        host: field.optional(
            field.text(
                'The address to listen on. Default: 127.0.0.1, this machine only; 0.0.0.0 hears devices on your network.',
            ),
        ),
    },
    watch: listen,
});
