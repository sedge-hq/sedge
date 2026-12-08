// The channels and signals sedge's own packages bring, so New channel and New signal offer them all and
// install what's picked. What each does is the package's own words (test/official-kinds.test.ts checks
// they're the same). No NSH imports, so the tests can run it.

export type OfficialKind = {
    /** The short name `sedge install` takes. */
    package: string;
    type: 'channel' | 'signal';
    name: string;
    /** What people call it. */
    title: string;
    summary: string;
};

export const OFFICIAL_KINDS: OfficialKind[] = [
    {
        package: 'telegram',
        type: 'channel',
        name: 'telegram',
        title: 'Telegram',
        summary: 'your Telegram: message sedge from anywhere, and it answers there',
    },
    {
        package: 'slack',
        type: 'channel',
        name: 'slack',
        title: 'Slack',
        summary: 'your Slack: message sedge in a DM, and it answers there',
    },
    {
        package: 'whatsapp',
        type: 'channel',
        name: 'whatsapp',
        title: 'WhatsApp',
        summary: 'your WhatsApp: message yourself to talk to sedge, and choose who else may',
    },
    {
        package: 'imessage',
        type: 'channel',
        name: 'imessage',
        title: 'iMessage',
        summary:
            'your iMessage, on a Mac: message yourself to talk to sedge, and choose who else may',
    },
    {
        package: 'discord',
        type: 'channel',
        name: 'discord',
        title: 'Discord',
        summary: 'your Discord: DM your bot, and sedge answers there',
    },
    {
        package: 'ntfy',
        type: 'channel',
        name: 'ntfy',
        title: 'ntfy',
        summary: 'ntfy: push notifications on your phone, and your replies and approvals back',
    },
    {
        package: 'mail',
        type: 'channel',
        name: 'email',
        title: 'Email',
        summary: 'email: write to sedge, and it answers by email',
    },
    {
        package: 'mail',
        type: 'signal',
        name: 'mailbox',
        title: 'Mailbox',
        summary: 'new mail in your mailbox, and sending, replying to and filing mail',
    },
    {
        package: 'calendar',
        type: 'signal',
        name: 'calendar',
        title: 'Calendar',
        summary: 'your calendar: a word before each event, and the day ahead each morning',
    },
    {
        package: 'github',
        type: 'signal',
        name: 'github',
        title: 'GitHub',
        summary:
            'pull requests waiting for your review, issues and PRs assigned to you, and mentions',
    },
    {
        package: 'github',
        type: 'signal',
        name: 'github-ci',
        title: 'GitHub Actions',
        summary: 'GitHub Actions runs that fail on a branch',
    },
    {
        package: 'web',
        type: 'signal',
        name: 'web-page',
        title: 'Web page',
        summary: 'a web page whose text changes',
    },
    {
        package: 'web',
        type: 'signal',
        name: 'web-value',
        title: 'Value on a page',
        summary:
            'a value on a web page or from a JSON API (a price, a stock count, a status) that changes, and the site going down',
    },
    {
        package: 'web',
        type: 'signal',
        name: 'feed',
        title: 'Feed',
        summary: 'new posts on an RSS or Atom feed',
    },
    {
        package: 'web',
        type: 'signal',
        name: 'stream',
        title: 'Live stream',
        summary:
            'messages pushed over server-sent events or a WebSocket: ntfy, Gotify, Home Assistant, any live feed',
    },
    {
        package: 'local',
        type: 'signal',
        name: 'webhook',
        title: 'Webhook',
        summary:
            'HTTP POSTs to a local address: a sensor, a deploy hook, any service that sends webhooks',
    },
    {
        package: 'local',
        type: 'signal',
        name: 'files',
        title: 'Files in a folder',
        summary: 'files created, changed or removed in a folder on this machine',
    },
    {
        package: 'local',
        type: 'signal',
        name: 'command',
        title: 'Shell command',
        summary:
            'a shell command: what a long-running one prints (tail -f, a sensor feed), or a change in what one prints on a schedule',
    },
    {
        package: 'local',
        type: 'signal',
        name: 'mcp',
        title: 'MCP server',
        summary:
            "one of your MCP servers (from mcp.json), asked on a schedule: a tool's or a resource's answer that changes, or new items in a list it gives (issues, tickets, messages)",
    },
    {
        package: 'local',
        type: 'signal',
        name: 'system',
        title: 'This computer',
        summary:
            'this machine: low battery, plugged in or not, a disk nearly full, waking from sleep, the screen locking',
    },
    {
        package: 'local',
        type: 'signal',
        name: 'presence',
        title: 'Who is home',
        summary: 'a device (a phone, a laptop) joining or leaving the local network: who is home',
    },
    {
        package: 'local',
        type: 'signal',
        name: 'syslog',
        title: 'Syslog',
        summary: 'syslog messages from a NAS, router, firewall or server, over UDP or TCP',
    },
    {
        package: 'mqtt',
        type: 'signal',
        name: 'mqtt',
        title: 'MQTT',
        summary: 'messages on MQTT topics: sensors, home automation, devices',
    },
];

type Installed = { name: string; type: string; summary: string };
export type KindChoice<K extends Installed> = {
    name: string;
    title: string;
    summary: string;
    /** It's installed: this is it. */
    kind?: K;
    /** It isn't: the package that brings it. */
    package?: string;
};

/** What New channel or New signal offers: sedge's own in their order, installed or not, then the rest. */
export function kindChoices<K extends Installed>(
    type: 'channel' | 'signal',
    installed: ReadonlyArray<K>,
): Array<KindChoice<K>> {
    const here = installed.filter((kind) => kind.type === type);
    const own = OFFICIAL_KINDS.filter((kind) => kind.type === type);
    return [
        ...own.map((kind) => {
            const there = here.find((k) => k.name === kind.name);
            return {
                name: kind.name,
                title: kind.title,
                summary: there?.summary ?? kind.summary,
                ...(there ? { kind: there } : { package: kind.package }),
            };
        }),
        ...here
            .filter((k) => !own.some((kind) => kind.name === k.name))
            .map((kind) => ({
                name: kind.name,
                title: kind.name,
                summary: kind.summary,
                kind,
            })),
    ];
}
