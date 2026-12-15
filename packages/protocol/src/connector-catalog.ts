// One lightweight catalog for the desktop, terminal and agent. No package code runs to browse it.
// apps/desktop/test/official-kinds.test.ts checks this against the plugins in the workspace.
export type OfficialKind = {
    package: string;
    type: 'channel' | 'signal';
    name: string;
    title: string;
    summary: string;
    category:
        | 'Everyday'
        | 'Messaging'
        | 'Web'
        | 'Team chat'
        | 'Development'
        | 'Computer'
        | 'Devices';
    line: string;
    keywords: string;
    /** Event labels and exact task phrases that can preselect them on a new draft. */
    events?: Record<string, string[]>;
    example?: string;
};

export const OFFICIAL_KINDS: OfficialKind[] = [
    {
        package: 'telegram',
        type: 'channel',
        name: 'telegram',
        summary: 'your Telegram: message sedge from anywhere, and it answers there',
        title: 'Telegram',
        category: 'Messaging',
        line: 'Chat with your bot and approve requests from your phone.',
        keywords: 'dm mobile alerts botfather',
    },
    {
        package: 'slack',
        type: 'channel',
        name: 'slack',
        summary: 'your Slack: message sedge in a DM, and it answers there',
        title: 'Slack',
        category: 'Messaging',
        line: 'Talk to sedge privately in your workspace.',
        keywords: 'dm direct message bot',
    },
    {
        package: 'whatsapp',
        type: 'channel',
        name: 'whatsapp',
        summary: 'your WhatsApp: message yourself to talk to sedge, and choose who else may',
        title: 'WhatsApp',
        category: 'Messaging',
        line: 'Send yourself a message or choose who can reach sedge.',
        keywords: 'phone linked device chat',
    },
    {
        package: 'imessage',
        type: 'channel',
        name: 'imessage',
        summary:
            'your iMessage, on a Mac: message yourself to talk to sedge, and choose who else may',
        title: 'iMessage',
        category: 'Messaging',
        line: 'Use Messages on your Mac to talk to sedge.',
        keywords: 'macos apple iphone texts',
    },
    {
        package: 'discord',
        type: 'channel',
        name: 'discord',
        summary: 'your Discord: DM your bot, and sedge answers there',
        title: 'Discord',
        category: 'Messaging',
        line: 'Message your bot privately and respond to approvals.',
        keywords: 'dm direct chat',
    },
    {
        package: 'ntfy',
        type: 'channel',
        name: 'ntfy',
        summary: 'ntfy: push notifications on your phone, and your replies and approvals back',
        title: 'ntfy',
        category: 'Messaging',
        line: 'Get push notifications and reply from your phone.',
        keywords: 'mobile alert notifications approvals',
    },
    {
        package: 'mail',
        type: 'channel',
        name: 'email',
        summary: 'email: write to sedge, and it answers by email',
        title: 'Email',
        category: 'Messaging',
        line: 'Start a conversation by email and get replies in your inbox.',
        keywords: 'gmail outlook microsoft google imap mail',
    },
    {
        package: 'web',
        type: 'channel',
        name: 'matrix',
        summary: 'messages and approvals in a private, unencrypted Matrix room for two',
        title: 'Matrix',
        category: 'Messaging',
        line: 'Pair in a private, unencrypted room for two.',
        keywords: 'element bot chat direct messages',
    },
    {
        package: 'web',
        type: 'channel',
        name: 'zulip',
        summary: 'private messages and approvals with a Zulip bot',
        title: 'Zulip',
        category: 'Messaging',
        line: 'Chat privately with your bot and answer requests.',
        keywords: 'dm direct messages approvals',
    },
    {
        package: 'web',
        type: 'channel',
        name: 'mattermost',
        summary: 'private messages and approvals with a Mattermost bot',
        title: 'Mattermost',
        category: 'Messaging',
        line: 'Get updates and send approvals in a direct message.',
        keywords: 'dm bot private chat',
    },
    {
        package: 'web',
        type: 'channel',
        name: 'rocketchat',
        summary: 'private messages and approvals with a Rocket.Chat bot',
        title: 'Rocket.Chat',
        category: 'Messaging',
        line: 'Pair a private bot conversation and respond to approvals.',
        keywords: 'rocket chat work bot messages direct self hosted',
    },
    {
        package: 'web',
        type: 'signal',
        name: 'web-value',
        summary:
            'changes to a price, stock level, status or other value on a web page or in a JSON response',
        title: 'Price or value',
        category: 'Everyday',
        line: 'Follow a price, stock level or number on a website.',
        keywords:
            'track sale price drop drops availability shopping restock sold out in stock api json number threshold',
        example: 'Tell me when the price drops and include the link.',
    },
    {
        package: 'calendar',
        type: 'signal',
        name: 'calendar-changes',
        summary: 'new, rescheduled or removed events on your calendar',
        title: 'Calendar changes',
        category: 'Everyday',
        line: 'Know when plans move, appear or get cancelled.',
        keywords: 'meeting moves moved rescheduled appointment events edits agenda ics ical',
        example: 'Tell me if a meeting moves or gets cancelled.',
    },
    {
        package: 'mail',
        type: 'signal',
        name: 'mailbox',
        summary: 'new mail in your mailbox, and sending, replying to and filing mail',
        title: 'Incoming email',
        category: 'Everyday',
        line: 'Watch an inbox, folder or Gmail label for new mail.',
        keywords: 'email outlook receipts invoices microsoft imap google',
        example: 'Flag anything that needs a reply today.',
    },
    {
        package: 'web',
        type: 'signal',
        name: 'weather',
        summary: 'rain, snow, heat or cold in the forecast for a place you choose',
        title: 'Weather forecast',
        category: 'Everyday',
        line: 'Get a heads-up about rain, snow, heat or cold.',
        keywords:
            'outside frost umbrella temperature hot cold heat weather precipitation garden plants today tomorrow tonight raining starts',
        example: 'Remind me to take an umbrella if rain is likely.',
    },
    {
        package: 'local',
        type: 'signal',
        name: 'files',
        summary: 'files created, changed or removed in a folder on this machine',
        title: 'Files in a folder',
        category: 'Computer',
        line: 'Notice when files appear, change or disappear.',
        keywords: 'local file downloads pdf added deleted move',
        example: 'Summarize new documents and leave the originals in place.',
    },
    {
        package: 'github',
        type: 'signal',
        name: 'github-release',
        summary: 'new releases of an app or library on GitHub, with optional previews',
        title: 'GitHub releases',
        category: 'Development',
        line: 'Follow new versions of an app or library.',
        keywords: 'update upgrade release published version changelog preview beta',
        example: 'Summarize the changes that affect everyday use.',
    },
    {
        package: 'calendar',
        type: 'signal',
        name: 'calendar',
        summary: 'your calendar: a word before each event, and the day ahead each morning',
        title: 'Calendar reminders',
        category: 'Everyday',
        line: 'Get a daily agenda or a reminder before a meeting.',
        keywords: 'appointment schedule morning events starts ics ical',
        example: 'Give me a short briefing before each meeting.',
    },
    {
        package: 'web',
        type: 'signal',
        name: 'feed',
        summary: 'new posts on an RSS, Atom or JSON Feed',
        title: 'News feed',
        category: 'Web',
        line: 'Keep up with new posts from a site or blog.',
        keywords:
            'rss atom json feed podcast newsletter article new content news website publications',
        example: 'Give me the headline, a sentence and the original link.',
    },
    {
        package: 'web',
        type: 'signal',
        name: 'bluesky',
        summary: 'new original posts from a public Bluesky profile, optionally matching a phrase',
        title: 'Bluesky',
        category: 'Web',
        line: 'Follow a public profile or posts about a topic.',
        keywords: 'social feed posts public handle news updates phrase bsky',
        example: 'Share the link and a short summary of each update.',
    },
    {
        package: 'web',
        type: 'signal',
        name: 'web-page',
        summary: 'a web page whose text changes',
        title: 'Web page',
        category: 'Web',
        line: 'Watch a page for new text, listings or announcements.',
        keywords: 'website updates changes jobs blog new openings',
        example: 'Tell me what changed in one sentence.',
    },
    {
        package: 'web',
        type: 'signal',
        name: 'statuspage',
        summary: 'new outages, progress updates and recoveries on a public Statuspage',
        title: 'Service outages',
        category: 'Web',
        line: 'Follow incidents and recoveries on a public Statuspage.',
        keywords: 'down recovery incident resolved downtime service status failure updates',
        example: 'Let me know when the service is working again.',
    },
    {
        package: 'web',
        type: 'signal',
        name: 'uptime',
        summary: 'website outages and recoveries as seen from this computer',
        title: 'Website availability',
        category: 'Web',
        line: 'Get an alert when a site goes down or comes back online.',
        keywords:
            'website site offline down goes going server error unreachable unavailable uptime outage downtime online check fails working stops http https health recovery restored',
        example: 'Tell me when the site goes down or comes back online.',
    },
    {
        package: 'web',
        type: 'signal',
        name: 'stream',
        summary:
            'messages pushed over server-sent events or a WebSocket: ntfy, Gotify, Home Assistant, any live feed',
        title: 'Live stream',
        category: 'Web',
        line: 'Follow live events from a feed or home server.',
        keywords: 'websocket server sent events sse ntfy gotify home assistant',
        example: 'Summarize important events and skip routine updates.',
    },
    {
        package: 'local',
        type: 'signal',
        name: 'webhook',
        summary:
            'HTTP POSTs to a local address: a sensor, a deploy hook, any service that sends webhooks',
        title: 'Webhook',
        category: 'Web',
        line: 'Receive notifications sent to a local web address.',
        keywords: 'http post deploy sensor events home assistant',
        example: 'Summarize the event and flag anything that needs attention.',
    },
    {
        package: 'telegram',
        type: 'signal',
        name: 'telegram-posts',
        summary: 'new posts, captions and optional edits in a Telegram group or channel',
        title: 'Telegram posts',
        category: 'Team chat',
        line: 'Watch a Telegram group or channel for new posts.',
        keywords: 'telegram group channel announcements updates edits caption topic',
        example: 'Give me a short summary of new announcements.',
    },
    {
        package: 'slack',
        type: 'signal',
        name: 'slack-channel',
        summary: 'new posts in a Slack channel, recent replies or one thread',
        title: 'Slack channel',
        category: 'Team chat',
        line: 'Follow channel posts, recent replies or a single thread.',
        keywords:
            'public private chat room messages announcements workspace link thread threads replies catch up missed responses',
        example: 'Tell me when a post asks for my input.',
    },
    {
        package: 'slack',
        type: 'signal',
        name: 'slack-activity',
        title: 'Slack activity',
        summary:
            'live Slack messages, app mentions, replies, reactions, edits, pins and membership changes',
        category: 'Team chat',
        line: 'Follow app mentions, replies, reactions, pins and edits.',
        keywords:
            'workspace threads emoji replies changes members join leave realtime socket mode activity slash command channel rename archive',
        events: {
            'App mentions': ['mentions', 'mention', 'app mention', 'bot mentions', 'bot mention'],
            Reactions: ['reaction', 'emoji reactions'],
            'Edits and deletions': ['edits', 'deletions'],
            Pins: ['pin'],
            'Channel changes': ['channel renamed'],
            'Slash command': ['slash commands'],
        },
        example: 'Tell me when someone pins a new announcement.',
    },
    {
        package: 'discord',
        type: 'signal',
        name: 'discord-channel',
        summary: 'new messages in one Discord server channel or thread',
        title: 'Discord channel',
        category: 'Team chat',
        line: 'Follow new messages in a server’s text channel.',
        keywords: 'guild room announcements chat team live updates realtime gateway link thread',
        events: {
            'Bot mentions': ['mentions', 'mention', 'bot mention'],
            Keywords: ['keyword', 'words', 'phrases'],
            'Mentions or keywords': [],
        },
        example: 'Summarize new announcements and flag upcoming dates.',
    },
    {
        package: 'web',
        type: 'signal',
        name: 'matrix-room',
        summary: 'new messages in one unencrypted Matrix room',
        title: 'Matrix room',
        category: 'Team chat',
        line: 'Watch new messages in an unencrypted room.',
        keywords: 'element chat team posts',
        example: 'Collect questions that still need a reply.',
    },
    {
        package: 'web',
        type: 'signal',
        name: 'zulip-topic',
        summary: 'new posts in a Zulip channel or a single topic',
        title: 'Zulip topic',
        category: 'Team chat',
        line: 'Follow a whole channel or just one topic.',
        keywords: 'stream messages posts room',
        example: 'Summarize new decisions and next steps.',
    },
    {
        package: 'web',
        type: 'signal',
        name: 'mattermost-channel',
        summary: 'new posts in one Mattermost channel',
        title: 'Mattermost channel',
        category: 'Team chat',
        line: 'Watch posts in a channel your bot has joined.',
        keywords: 'chat posts room messages',
        example: 'Flag messages that need a response today.',
    },
    {
        package: 'web',
        type: 'signal',
        name: 'rocketchat-channel',
        summary: 'new messages in a public Rocket.Chat channel',
        title: 'Rocket.Chat channel',
        category: 'Team chat',
        line: 'Follow posts in a public workspace channel.',
        keywords: 'rocket chat team channel messages self hosted',
        example: 'Summarize the updates and flag any requests for me.',
    },
    {
        package: 'github',
        type: 'signal',
        name: 'github',
        summary:
            'pull requests waiting for your review, issues and PRs assigned to you, and mentions',
        title: 'GitHub activity',
        category: 'Development',
        line: 'Track your reviews, assignments and mentions.',
        keywords: 'review prs opened closed tickets repo',
        example: 'Tell me when someone requests my review.',
    },
    {
        package: 'web',
        type: 'signal',
        name: 'npm-version',
        summary: 'a new version on a public npm package’s release tag like latest or beta',
        title: 'npm releases',
        category: 'Development',
        line: 'Follow updates to a public npm package.',
        keywords: 'registry package version tag library node javascript beta',
        example: 'Tell me the package name and what version it moved to.',
    },
    {
        package: 'github',
        type: 'signal',
        name: 'github-ci',
        summary: 'GitHub Actions runs that fail on a branch',
        title: 'GitHub Actions',
        category: 'Development',
        line: 'Know when a workflow or build fails.',
        keywords: 'ci tests check error failure runs deployments',
        example: 'Tell me which step failed and link to the run.',
    },
    {
        package: 'local',
        type: 'signal',
        name: 'mcp',
        summary:
            "one of your MCP servers (from mcp.json), asked on a schedule: a tool's or a resource's answer that changes, or new items in a list it gives (issues, tickets, messages)",
        title: 'MCP server',
        category: 'Development',
        line: 'Follow changes in a tool’s results or a resource.',
        keywords: 'tickets query server integration api',
        example: 'Show me the new items since the previous check.',
    },
    {
        package: 'local',
        type: 'signal',
        name: 'command',
        summary:
            'a shell command: what a long-running one prints (tail -f, a sensor feed), or a change in what one prints on a schedule',
        title: 'Shell command',
        category: 'Development',
        line: 'Watch a command’s output or follow a log.',
        keywords: 'terminal script process tail logs printed run',
        example: 'Explain the new output in plain language.',
    },
    {
        package: 'local',
        type: 'signal',
        name: 'system',
        summary: 'this computer’s battery, power, storage, sleep, lock, network and selected apps',
        title: 'This computer',
        category: 'Computer',
        line: 'Watch battery, disk space, running apps or network changes.',
        keywords:
            'pc macbook laptop sleep wake up woke screen lock unlock storage power low charge charging empty full free space open close start launch application network wifi wi-fi disconnected drives volume mount usb disk connected unplugged',
        events: {
            'Low battery': ['battery low', 'battery'],
            'Low disk space': ['disk space', 'low storage', 'disk full', 'storage low'],
            'Power changes': ['power', 'charger unplugged'],
            'Wake from sleep': ['wake', 'wakes up', 'laptop wakes up', 'computer wakes up'],
            'Screen lock': ['screen locks', 'screen unlocks', 'screen unlock'],
            'App changes': ['app starts', 'app opens', 'app closes', 'apps'],
            Drives: ['drive connects', 'drive connected', 'usb drive', 'drive unplugged'],
            'Network changes': ['network', 'wifi disconnects', 'wi-fi disconnects'],
        },
        example: 'Tell me what changed and whether I need to do anything.',
    },
    {
        package: 'local',
        type: 'signal',
        name: 'presence',
        summary: 'a network device or a named Bonjour service becoming available or going away',
        title: 'Device presence',
        category: 'Devices',
        line: 'Notice a device joining or leaving the network.',
        keywords:
            'wifi arrives leaves phone laptop lan local network who is home mac address bonjour mdns online offline',
        events: {
            'AirPrint printer': ['AirPrint', 'printer', 'printer online', 'printer offline'],
            'Secure printer': ['IPPS'],
            'AirPlay device': ['AirPlay', 'AirPlay speaker', 'AirPlay TV'],
            'Google Cast device': ['Google Cast', 'Chromecast'],
        },
        example: 'Tell me when this device goes offline or comes back.',
    },
    {
        package: 'web',
        type: 'signal',
        name: 'home-assistant',
        summary: 'changes in one device or sensor state on your Home Assistant server',
        title: 'Home Assistant',
        category: 'Devices',
        line: 'Watch a light, door or sensor at home.',
        keywords: 'smart home motion doorbell lamp thermostat device sensor power switch entity',
        example: 'Let me know when the front door opens.',
    },
    {
        package: 'mqtt',
        type: 'signal',
        name: 'mqtt',
        summary: 'messages on MQTT topics: sensors, home automation, devices',
        title: 'MQTT',
        category: 'Devices',
        line: 'Follow readings and messages from your smart home.',
        keywords: 'automation broker sensor home assistant thermostat temperature topics',
        example: 'Summarize changes in the sensor readings.',
    },
    {
        package: 'local',
        type: 'signal',
        name: 'ftp',
        summary: 'new files uploaded by a scanner or other device using passive FTP',
        title: 'Scanner uploads',
        category: 'Devices',
        line: 'Receive files from a device using passive FTP.',
        keywords: 'file drop uploads printer document scan camera',
        example: 'Tell me the name and size of each new file.',
    },
    {
        package: 'mail',
        type: 'signal',
        name: 'smtp',
        summary:
            'email alerts sent directly from a printer, scanner or other device on your network',
        title: 'Device email',
        category: 'Devices',
        line: 'Receive mail from a printer or device without an inbox.',
        keywords: 'smtp scanner ups router nas local alerts',
        example: 'Explain the alert and suggest a next step.',
    },
    {
        package: 'local',
        type: 'signal',
        name: 'onvif',
        summary: 'motion, doorbell and other event notifications from a local ONVIF camera',
        title: 'Camera events',
        category: 'Devices',
        line: 'Watch local motion or doorbell events without video.',
        keywords: 'local onvif notifications camera doorbell',
        example: 'Notify me when someone rings the doorbell.',
    },
    {
        package: 'local',
        type: 'signal',
        name: 'modbus',
        summary: 'changes in a meter or sensor reading using read-only Modbus TCP',
        title: 'Meter readings',
        category: 'Devices',
        line: 'Track an energy meter or sensor over Modbus TCP.',
        keywords: 'power solar battery water register coil temperature',
        example: 'Tell me how the reading changed.',
    },
    {
        package: 'local',
        type: 'signal',
        name: 'serial',
        summary:
            'lines and JSON readings from a USB sensor, microcontroller or other serial device',
        title: 'Serial device',
        category: 'Devices',
        line: 'Follow sensor readings over USB or a serial port.',
        keywords: 'arduino esp32 serial port com linux windows microcontroller',
        example: 'Summarize changes in the readings.',
    },
    {
        package: 'local',
        type: 'signal',
        name: 'syslog',
        summary: 'syslog messages from a NAS, router, firewall or server, over UDP or TCP',
        title: 'Syslog',
        category: 'Devices',
        line: 'Receive logs from a router, server or storage device.',
        keywords: 'udp tcp local messages nas network event',
        example: 'Flag warnings that need attention.',
    },
];

export const officialKind = (name: string) => OFFICIAL_KINDS.find((k) => k.name === name);

const watchWords = new Set(['watch', 'monitor', 'track', 'listen', 'listening', 'follow', 'read']);
const fillers = new Set([
    ...watchWords,
    'a',
    'to',
    'an',
    'the',
    'my',
    'me',
    'us',
    'i',
    'in',
    'on',
    'if',
    'is',
    'of',
    'and',
    'for',
    'when',
    'notify',
    'alert',
    'tell',
    'get',
    'with',
    'send',
    'new',
    'it',
    'let',
    'know',
    'any',
    'from',
    'show',
    'please',
    'about',
    'via',
]);
const words = (text: string) =>
    text
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean);

const task = (tokens: string[]) => tokens.filter((t) => !fillers.has(t));
const searchIndex = new Map<
    OfficialKind,
    { title: string[]; text: string[]; events: Map<string, string> }
>();
function indexed(k: OfficialKind) {
    let entry = searchIndex.get(k);
    if (!entry) {
        const title = words(k.title + ' ' + k.name);
        const events = new Map<string, string>();
        for (const [label, aliases] of Object.entries(k.events ?? {})) {
            for (const phrase of [label, ...aliases])
                events.set(task(words(phrase)).join(' '), label);
        }
        const text = [
            ...title,
            ...(k.type === 'channel' ? ['chat', 'talk'] : []),
            ...(k.category === 'Team chat' ? ['messages', 'posts'] : []),
            ...words([...events.keys()].join(' ')),
            ...words(
                [k.package, k.type + 's', k.category, k.line, k.keywords, k.summary].join(' '),
            ),
        ];
        entry = { title, text, events };
        searchIndex.set(k, entry);
    }
    return entry;
}

function eventFor(k: OfficialKind, terms: string[]) {
    if (!k.events) return;
    const phrase =
        k.name === 'slack-activity' || k.name === 'discord-channel'
            ? terms.filter((t) => t !== k.package)
            : terms;
    return indexed(k).events.get(phrase.join(' '));
}

/** The event a complete task would select, even before its package is installed. */
export function suggestedEvent(kind: OfficialKind, query: string) {
    return eventFor(kind, task(words(query)));
}

/** Only preselect a listed option offered by the installed official connector.
 * Partial searches, general browsing and existing watches keep their own settings. */
export function suggestedSettings(
    kind: { name: string; origin: string; fields: readonly FormField[] },
    query: string,
): Record<string, string> {
    const own = officialKind(kind.name);
    if (!query || !own?.events || kind.origin !== '@sedge-hq/' + own.package) return {};
    const event = suggestedEvent(own, query);
    const field = kind.fields.find((f) => f.name === 'events' && !f.secret);
    return event && field?.choices?.includes(event) ? { events: event } : {};
}

/** Match prefixes so typing "telegr" works without finding "files" inside "profile". */
export function searchConnectors(query: string, type?: OfficialKind['type']) {
    const all = OFFICIAL_KINDS.filter((k) => !type || k.type === type);
    const exact = query.trim().toLowerCase();
    if (exact.startsWith('@sedge-hq/'))
        return all.filter((k) => ('@sedge-hq/' + k.package).startsWith(exact));
    const tokens = words(exact);
    if (!tokens.length) return all;
    const terms = task(tokens);
    // A service can offer both a private chat and a watch. Keep both discoverable,
    // but put the watch first for "monitor Slack" or "new messages in Discord".
    const watching =
        tokens.some((t) => watchWords.has(t)) ||
        (terms.length > 1 && terms.some((t) => t === 'channel' || t === 'channels')) ||
        (tokens.includes('new') && terms.some((t) => t === 'message' || t === 'messages'));
    const matches = (fields: string[]) =>
        (terms.length ? terms : tokens).every((t) => {
            const stem = t.length > 4 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t;
            return fields.some((word) => word.startsWith(stem));
        });
    return all
        .flatMap((k) => {
            const entry = indexed(k);
            if (!matches(entry.text)) return [];
            if (k.name === exact || k.title.toLowerCase() === exact) return [{ k, rank: 0 }];
            if (watching && k.type === 'channel') return [{ k, rank: 3 }];
            return [{ k, rank: eventFor(k, terms) || matches(entry.title) ? 1 : 2 }];
        })
        .sort((a, b) => a.rank - b.rank)
        .map((row) => row.k);
}

// A single keyword can have another meaning in the manual (apps, charge, terminal).
// Only take over the ranking for unambiguous short queries and full names.
const standalone = new Set([
    'airplay',
    'airprint',
    'atom',
    'battery',
    'bonjour',
    'chromecast',
    'forecast',
    'ipps',
    'mdns',
    'printer',
    'rain',
    'rss',
    'snow',
    'temperature',
]);

/** The manual also covers non-connector topics. Keep broad or partial searches there,
 * but take a specific service, task or event to the same setup as Connectors. */
export function connectorTopic(query: string) {
    const q = query.trim().toLowerCase();
    const [first, second] = searchConnectors(q);
    if (!first) return;
    if (first.name === q || first.title.toLowerCase() === q) return first;
    const tokens = words(q);
    const terms = task(tokens);
    if (!terms.length) return;
    if (tokens.length === 1 && !standalone.has(q)) return;
    if (eventFor(first, terms)) return first;
    const entry = indexed(first);
    if (!terms.every((t) => entry.text.includes(t))) return;
    if (!second || terms.some((t) => entry.title.includes(t))) return first;
}

/** Keep the terminal useful offline, including the short name that installs each result. */
export function connectorList(query = '', type?: OfficialKind['type']) {
    const list = searchConnectors(query, type);
    return [...new Set(list.map((k) => k.type))]
        .map((group) => {
            const entries = list.filter((k) => k.type === group);
            const heading = group === 'channel' ? 'Channels' : 'Signals';
            return [heading, ...entries.map((k) => '  ' + k.name.padEnd(20) + ' ' + k.line)].join(
                '\n',
            );
        })
        .join('\n\n');
}

export const CONNECTOR_NAME = /^[a-z][a-z0-9-]{0,31}$/;
export const NAME_HINT =
    'Start with a lowercase letter. Use up to 32 lowercase letters, numbers and dashes.';

type FormField = {
    name: string;
    secret: boolean;
    optional: boolean;
    input?: 'number' | 'flag' | 'list' | undefined;
    choices?: readonly string[] | undefined;
    account?: readonly unknown[] | undefined;
    instead?: string | undefined;
};
/** A specific event uses only its own settings. Hidden fields stay in the
 * draft in case the user goes back, but never block setup or reach the daemon. */
export function setupFields<F extends FormField>(
    kind: { name: string; origin: string; fields: readonly F[] },
    settings: Record<string, unknown>,
): readonly F[] {
    if (
        kind.name === 'slack-channel' &&
        kind.origin === '@sedge-hq/slack' &&
        typeof settings.channel === 'string' &&
        /\/archives\/[CG][A-Z0-9]+\/p\d{15,16}(?:[/?]|$)/.test(settings.channel.trim())
    ) {
        // A Slack message link already selects a single thread.
        return kind.fields.filter((f) => f.name !== 'includeReplies');
    }
    if (
        kind.name === 'slack-activity' &&
        kind.origin === '@sedge-hq/slack' &&
        settings.events &&
        settings.events !== 'All activity'
    ) {
        return settings.events === 'Slash command'
            ? kind.fields.map((f) => (f.name === 'command' ? { ...f, optional: false } : f))
            : kind.fields.filter((f) => f.name !== 'command');
    }
    if (kind.name === 'discord-channel' && kind.origin === '@sedge-hq/discord') {
        return settings.events === 'Keywords' || settings.events === 'Mentions or keywords'
            ? kind.fields.map((f) => (f.name === 'keywords' ? { ...f, optional: false } : f))
            : kind.fields.filter((f) => f.name !== 'keywords');
    }
    if (kind.name === 'presence' && kind.origin === '@sedge-hq/local') {
        const service = settings.events && settings.events !== 'Network device';
        return kind.fields
            .filter((f) => !service || f.name !== 'mac')
            .map((f) =>
                f.name === 'device'
                    ? {
                          ...f,
                          optional: !service && !!settings.mac,
                          description: service
                              ? 'Enter the exact Bonjour name on your network. It can differ from the display name.'
                              : 'Enter an address or host name like pixel.local, or use the MAC address below.',
                      }
                    : f,
            );
    }
    if (kind.name !== 'system' || kind.origin !== '@sedge-hq/local' || !settings.events)
        return kind.fields;
    const extra =
        settings.events === 'Low battery'
            ? ['battery']
            : settings.events === 'Low disk space'
              ? ['disk', 'paths']
              : settings.events === 'App changes'
                ? ['apps']
                : [];
    return kind.fields
        .filter((f) => f.name === 'events' || f.name === 'seconds' || extra.includes(f.name))
        .map((f) => (f.name === 'apps' ? { ...f, optional: false } : f));
}

/** Settings worth showing first. Everything else is still available under More settings. */
export function mainSetting(kind: string, field: FormField, events?: unknown) {
    const main: Record<string, string[]> = {
        mcp: ['tool', 'arguments'],
        mailbox: ['folder'],
        'github-release': ['previews'],
        ftp: ['host', 'senders', 'port'],
        smtp: ['host', 'senders', 'port', 'to'],
        modbus: ['kind', 'format', 'addresses'],
        presence: ['events', 'device', 'mac'],
        'discord-channel': ['events', 'keywords', 'live'],
        serial: ['baud'],
        onvif: ['topics'],
        system: events
            ? ['events', 'battery', 'disk', 'paths', 'apps']
            : ['events', 'apps', 'network', 'volumes'],
        stream: ['outages'],
        uptime: ['events'],
        'slack-channel': ['includeReplies'],
        'slack-activity': ['events', 'command'],
        'telegram-posts': ['contains', 'edits'],
        weather: ['condition', 'threshold', 'hours'],
        'home-assistant': ['state'],
        bluesky: ['contains'],
        'web-value': ['select'],
    };
    return (
        !field.optional || !!field.account || !!field.instead || !!main[kind]?.includes(field.name)
    );
}

/** A full map link already contains the coordinates. Read them locally and keep only
 * town-level coordinates in the connection, never the original link or place name. */
function mapCoordinates(input: string) {
    const hint =
        'Paste latitude, longitude or a full map link with coordinates. Short links don’t include them.';
    let map: URL;
    try {
        map = new URL(input);
    } catch {
        throw new Error(hint);
    }
    const pair = /^([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)$/;
    const place = map.pathname.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
    const center = map.pathname.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:[/,]|$)/);
    const osm = map.hash.match(/#map=[\d.]+\/(-?[\d.]+)\/(-?[\d.]+)(?:&|$)/);
    const marker = pair.exec(map.searchParams.get('mlat') + ',' + map.searchParams.get('mlon'));
    const explicit = ['coordinate', 'll', 'q', 'query', 'center']
        .map((k) => pair.exec(map.searchParams.get(k)?.trim() ?? ''))
        .find(Boolean);
    const parts = place ?? explicit ?? marker ?? osm ?? center;
    if (
        !parts ||
        !Number.isFinite(+parts[1]!) ||
        !Number.isFinite(+parts[2]!) ||
        Math.abs(+parts[1]!) > 90 ||
        Math.abs(+parts[2]!) > 180
    )
        throw new Error(hint);
    return Number(parts[1]).toFixed(2) + ', ' + Number(parts[2]).toFixed(2);
}

/** Decode only types the plugin declared. In particular, numeric-looking IDs must stay strings. */
export function connectorValue(field: FormField, raw: string, kind?: string) {
    const value = raw.trim();
    if (!value) return undefined;
    if (field.secret) return value;
    if (kind === 'weather' && field.name === 'location' && /^https?:\/\//i.test(value))
        return mapCoordinates(value);
    if (field.input === 'number') {
        if (!Number.isFinite(Number(value)))
            throw new Error('Enter a number for ' + field.name + '.');
        return Number(value);
    }
    if (field.input === 'list') {
        const items = value
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean);
        if (!items.length) throw new Error('Enter at least one value for ' + field.name + '.');
        return items;
    }
    if (field.input === 'flag') {
        if (!['true', 'false'].includes(value))
            throw new Error('Choose Yes or No for ' + field.name + '.');
        return value === 'true';
    }
    if (field.choices && !field.choices.includes(value))
        throw new Error('Choose a value for ' + field.name + '.');
    return value;
}

/** Some connectors offer a choice between an account and a password or token. */
export function alternateSetting(kind: string, fields: readonly FormField[], name: string) {
    const bySchema =
        fields.find((f) => f.name === name)?.instead ??
        fields.find((f) => f.instead === name)?.name;
    if (bySchema) return bySchema;
    const other =
        kind === 'github-release'
            ? 'token'
            : kind === 'mailbox' || kind === 'email'
              ? 'password'
              : undefined;
    if (!other) return;
    return name === 'account' ? other : name === other ? 'account' : undefined;
}

export function settingRequired(
    kind: string,
    fields: readonly FormField[],
    field: FormField,
    has: (key: string) => boolean,
) {
    const other = alternateSetting(kind, fields, field.name);
    if (other && (field.instead || fields.some((f) => f.instead === field.name)))
        return !has(other);
    if (
        (kind === 'mailbox' || kind === 'email') &&
        (field.name === 'address' || field.name === 'password')
    )
        return !has('account');
    return !field.optional;
}

export function settingLabel(name: string, kind?: string) {
    if (kind === 'presence') {
        if (name === 'events') return 'Device type';
        if (name === 'mac') return 'MAC address';
        if (name === 'name') return 'Nickname';
    }
    if (kind === 'slack-channel' && name === 'channel') return 'Channel or thread';
    if (kind === 'modbus' && name === 'addresses') return 'More readings';
    if (kind === 'discord-channel' && name === 'live') return 'Live updates';
    const labels: Record<string, string> = {
        account: 'Account',
        botToken: 'Bot token',
        entity: 'Entity ID',
        contains: 'Words to look for',
        userId: 'User ID',
        select: 'What to track',
        appToken: 'App token',
        repo: 'Repository',
        glob: 'File pattern',
        baud: 'Baud rate',
        senders: 'Allowed senders',
        api: 'API address',
        imap: 'IMAP server',
        smtp: 'SMTP server',
        url: 'URL',
        cwd: 'Working folder',
        id: 'ID',
        tls: 'TLS',
    };
    const words = name.replace(
        /([a-z])([A-Z])/g,
        (_, a: string, b: string) => a + ' ' + b.toLowerCase(),
    );
    return Object.hasOwn(labels, name)
        ? labels[name]!
        : words.charAt(0).toUpperCase() + words.slice(1);
}

/** A running plugin may still be waiting for a pairing code or retrying a failed request.
 * Only interpret the status prefixes the kit and first-party plugins actually produce.
 * A room name such as #build-errors or a failure count is not a connection failure. */
export function connectorStatus(connection: {
    running: boolean;
    enabled?: boolean | undefined;
    status: string;
    type: string;
}) {
    if (connection.enabled === false) return 'Off';
    const line = connection.status.trim();
    if (
        !connection.running ||
        connection.type === 'unknown' ||
        /^(?:failed\b|error[: ]|ended:|could not\b|couldn[’']t\b|can[’']t read your messages|unlinked from your phone)/i.test(
            line,
        )
    )
        return 'Needs attention';
    if (
        connection.type === 'channel' &&
        (/\bpairing code\b|open the invite link to pair/i.test(line) || line.startsWith('link it:'))
    )
        return 'Finish pairing';
    if (/^(?:starting|connecting|opening)\b/i.test(line)) return 'Starting';
    return 'Connected';
}
