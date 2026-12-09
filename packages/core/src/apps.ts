import { Schema } from 'effect';
import { isEmoji } from './emoji';
import { parseDuration } from './events';

/**
 * Apps: small interfaces sedge makes when you ask (a to-do board, a form, a chart of a value), each
 * a web page built with ui-sdk that the desktop app shows in a web view. Every app can be shown two
 * ways: as a page, in a tab of its own (listed under Apps in the sidebar unless `sidebar` is off),
 * or as a tile on any number of dashboards; its page knows which, and how big it is. A dashboard is
 * only a layout of apps. Apps keep records in the daemon, read sources (a signal's events, what
 * sedge sent you, a workflow's runs, an MCP tool asked every so often), and reach sedge only through
 * the bridge, for what their entry allows.
 *
 * An app is also a signal (`app:<name>`): a change you make on its page is an event, which starts
 * the workflows that start from it or wakes its agent. And a channel: sedge and workflows write
 * into it through the outbox (thread `app:<name>`), and what they write becomes its records.
 */

/** App names: what config.json and the tools use. */
export const APP_NAME = /^[a-z0-9][a-z0-9-]{0,47}$/;
/** The signal an app's changes are events of, and the thread that writes into it. */
export const appSignal = (name: string) => `app:${name}`;
export const appOf = (signalOrThread: string) =>
    signalOrThread.startsWith('app:') ? signalOrThread.slice(4) : undefined;

const Id = { id: Schema.String };
/** How many of the latest to keep in view (default 20). */
const Keep = { keep: Schema.optional(Schema.Number) };

/** What a page reads, by its `id`: kept current by the daemon, pushed to the page as it changes. */
export const AppSource = Schema.Union([
    /** A signal's latest events, as they come. */
    Schema.Struct({ ...Id, kind: Schema.Literal('signal'), signal: Schema.String, ...Keep }),
    /** An MCP tool asked `every` so often (`30s`, `5m`, `1h`); its answer, parsed when it's JSON. */
    Schema.Struct({
        ...Id,
        kind: Schema.Literal('mcp'),
        server: Schema.String,
        tool: Schema.String,
        /** The tool's arguments, as JSON. */
        arguments: Schema.optional(Schema.String),
        every: Schema.String,
    }),
    /** What sedge sent: to you (a thread, `main` by default), newest first. */
    Schema.Struct({
        ...Id,
        kind: Schema.Literal('outbox'),
        thread: Schema.optional(Schema.String),
        ...Keep,
    }),
    /** What came in: events, messages and tasks (one source's, or all), newest first. */
    Schema.Struct({
        ...Id,
        kind: Schema.Literal('inbox'),
        source: Schema.optional(Schema.String),
        ...Keep,
    }),
    /** A workflow's runs (or all workflows'), newest first. */
    Schema.Struct({
        ...Id,
        kind: Schema.Literal('runs'),
        workflow: Schema.optional(Schema.String),
        ...Keep,
    }),
    /** Named values (`state.<name>`): the ones named, or all. */
    Schema.Struct({
        ...Id,
        kind: Schema.Literal('state'),
        names: Schema.optional(Schema.Array(Schema.String)),
    }),
    /** Another app's records. */
    Schema.Struct({ ...Id, kind: Schema.Literal('records'), app: Schema.String }),
]);
export type AppSource = typeof AppSource.Type;

export const AppEntry = Schema.Struct({
    title: Schema.String,
    description: Schema.optional(Schema.String),
    /** Listed under Apps in the sidebar (default true); off for one that lives on dashboards. */
    sidebar: Schema.optional(Schema.Boolean),
    sources: Schema.optional(Schema.Array(AppSource)),
    /**
     * Its changes are events of the signal `app:<name>`: workflows that start from it take them;
     * otherwise, with `wake`, they wake `agent` (sedge when left out).
     */
    signal: Schema.optional(
        Schema.Struct({
            wake: Schema.optional(Schema.Boolean),
            agent: Schema.optional(Schema.String),
        }),
    ),
    /** What its page may ask of sedge beyond its own records and sources. */
    allow: Schema.optional(
        Schema.Struct({
            /** Ask sedge something (goes through the inbox; the answer comes back to the page). */
            ask: Schema.optional(Schema.Boolean),
            /** Start these workflows. */
            workflows: Schema.optional(Schema.Array(Schema.String)),
            /** Call these MCP tools, as `server/tool`. */
            tools: Schema.optional(Schema.Array(Schema.String)),
        }),
    ),
    /**
     * `sedge` (the default): sedge's colours, type and shapes, following light and dark. `own`: the
     * page brings its own design system; sedge's tokens are still there to use.
     */
    theme: Schema.optional(Schema.Literals(['sedge', 'own'])),
    /** Its size when it's put on a dashboard, in square grid cells (48 columns wide); 16 × 12 by default. */
    size: Schema.optional(Schema.Struct({ w: Schema.Number, h: Schema.Number })),
    /** An emoji that stands for it in the sidebar, its tab and the Apps page (🎹, 📊, ♟️). */
    icon: Schema.optional(Schema.String),
    /** The colour of its tile on the Apps page, as `#rrggbb`. */
    color: Schema.optional(Schema.String),
});
export type AppEntry = typeof AppEntry.Type;

/** An app on a dashboard: where, in grid cells, and how big. */
export const DashboardTile = Schema.Struct({
    app: Schema.String,
    x: Schema.Number,
    y: Schema.Number,
    w: Schema.Number,
    h: Schema.Number,
});
export type DashboardTile = typeof DashboardTile.Type;

/** Plain colours a dashboard can be filled with, each with a light and a dark shade. */
export const DASHBOARD_COLORS = ['sage', 'sky', 'sand', 'rose', 'violet', 'slate'] as const;
/** Soft gradients, again in a light and a dark version. */
export const DASHBOARD_GRADIENTS = ['dawn', 'dusk', 'aurora', 'ocean'] as const;
/** Patterns drawn over the fill: the grid's own cells, a dot at each corner, or diagonal lines. */
export const DASHBOARD_PATTERNS = ['grid', 'dots', 'lines'] as const;

/** A colour of the user's own, `#rrggbb`: nothing else, so it can't carry anything into CSS. */
const OwnColor = Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/i));

/** Where a radial or conic gradient is centred. */
export const GRADIENT_PLACES = [
    'center',
    'top',
    'bottom',
    'left',
    'right',
    'top left',
    'top right',
    'bottom left',
    'bottom right',
] as const;

/**
 * A gradient of the user's own: two to four colours, along `angle` (degrees, 0 is upwards, for a
 * linear or conic one) from `at` (a radial or conic one's centre).
 */
export const OwnGradient = Schema.Struct({
    kind: Schema.Literals(['linear', 'radial', 'conic']),
    stops: Schema.Array(OwnColor).check(Schema.isMinLength(2), Schema.isMaxLength(4)),
    angle: Schema.optional(
        Schema.Number.check(Schema.isInt(), Schema.isBetween({ minimum: 0, maximum: 359 })),
    ),
    at: Schema.optional(Schema.Literals(GRADIENT_PLACES)),
});
export type OwnGradient = typeof OwnGradient.Type;

/**
 * What's behind a dashboard's tiles: a fill (one of sedge's colours or gradients, or a colour of
 * your own, else the app's plain background), a pattern over it, or a picture of the user's (a file the desktop app keeps, by
 * name), which takes the fill's place. Nothing set is plain.
 */
export const DashboardBackground = Schema.Struct({
    /** A preset (a colour or a gradient), or the user's own: a `#rrggbb` colour, or a gradient. */
    fill: Schema.optional(
        Schema.Union([
            Schema.Literals([...DASHBOARD_COLORS, ...DASHBOARD_GRADIENTS]),
            OwnColor,
            OwnGradient,
        ]),
    ),
    pattern: Schema.optional(Schema.Literals(DASHBOARD_PATTERNS)),
    picture: Schema.optional(
        Schema.String.check(Schema.isPattern(/^[\w-]+\.(png|jpe?g|gif|webp|heic)$/i)),
    ),
});
export type DashboardBackground = typeof DashboardBackground.Type;

export const DashboardEntry = Schema.Struct({
    title: Schema.String,
    /** What it's for, in a line: under its title. */
    description: Schema.optional(Schema.String),
    tiles: Schema.Array(DashboardTile),
    background: Schema.optional(DashboardBackground),
    /** An emoji that stands for it, as an app's `icon`. */
    icon: Schema.optional(Schema.String),
    /** Its tile's colour on the Apps page, `#rrggbb`. */
    color: Schema.optional(Schema.String),
});
export type DashboardEntry = typeof DashboardEntry.Type;

/** A record of an app: its id, and what the page or sedge put in it. */
export interface AppRecord {
    readonly id: string;
    readonly data: Readonly<Record<string, unknown>>;
    readonly createdAt: number;
    readonly updatedAt: number;
}

/** A source's latest value, and when it was read; `error` when the last read failed. */
export interface SourceValue {
    readonly value: unknown;
    readonly at: number;
    readonly error?: string;
}

/** Grid columns of a dashboard; its cells are square. */
export const DASHBOARD_COLUMNS = 48;
/** The tallest a tile can be, in rows. */
export const DASHBOARD_ROWS = 192;
/**
 * The columns dashboards had before: a config without `dashboardColumns` has its tiles and app
 * sizes on this grid, twice as coarse (`onFinerGrid` in config.ts).
 */
export const OLD_DASHBOARD_COLUMNS = 24;

/** What's wrong with an app's entry, in words; empty when nothing is. */
export const appProblems = (
    name: string,
    entry: AppEntry,
    known: {
        readonly apps?: ReadonlyArray<string>;
        readonly workflows?: ReadonlyArray<string>;
    } = {},
): string[] => {
    const problems: string[] = [];
    if (!APP_NAME.test(name))
        problems.push(`"${name}" isn't a name: lowercase letters, digits and dashes, up to 48.`);
    if (!entry.title.trim()) problems.push('It needs a title.');
    const ids = new Set<string>();
    for (const source of entry.sources ?? []) {
        if (!source.id.trim()) problems.push('Each source needs an id.');
        if (ids.has(source.id)) problems.push(`Two sources are called "${source.id}".`);
        ids.add(source.id);
        if (source.kind === 'mcp' && parseDuration(source.every) === undefined)
            problems.push(`${source.id}: "${source.every}" isn't how often (30s, 5m, 1h).`);
        if (source.kind === 'mcp' && source.arguments?.trim()) {
            try {
                JSON.parse(source.arguments);
            } catch {
                problems.push(`${source.id}: its arguments aren't JSON.`);
            }
        }
        if (source.kind === 'records' && known.apps && !known.apps.includes(source.app))
            problems.push(`${source.id}: there's no app called "${source.app}".`);
    }
    for (const workflow of entry.allow?.workflows ?? [])
        if (known.workflows && !known.workflows.includes(workflow))
            problems.push(`It may start "${workflow}", but there's no such workflow.`);
    for (const tool of entry.allow?.tools ?? [])
        if (!/^[^/]+\/[^/]+$/.test(tool)) problems.push(`"${tool}" isn't server/tool.`);
    problems.push(...lookProblems(entry));

    if (
        entry.size &&
        (entry.size.w < 1 ||
            entry.size.w > DASHBOARD_COLUMNS ||
            entry.size.h < 1 ||
            entry.size.h > DASHBOARD_ROWS)
    )
        problems.push(
            `A tile is 1 to ${DASHBOARD_COLUMNS} columns wide and 1 to ${DASHBOARD_ROWS} rows tall.`,
        );
    return problems;
};

/**
 * What's wrong with a page for what its entry says, so it's caught before the user is asked: a page
 * that has controls but no script does nothing when used, and one that reads sources but never
 * looks at them shows nothing. Empty when nothing is.
 */
/** What `window.sedge` has, on every app page (`apps/desktop/src/app-page.ts`). */
export const BRIDGE = [
    'app',
    'view',
    'size',
    'theme',
    'state',
    'ready',
    'records',
    'put',
    'remove',
    'source',
    'refresh',
    'emit',
    'ask',
    'run',
    'tool',
    'open',
    'confirm',
    'on',
] as const;

/** The bridge in a sentence, for refusals: enough to fix a page without the skill. */
const BRIDGE_HELP =
    "On the page, `await sedge.ready` gives { records, sources }, sedge.on('change', state => …) gives it again after every change, `sedge.put({ title, status, … }, { id })` adds or changes a record (resolving with it, id and all) and `sedge.remove(id)` deletes one; render from those.";

/** Pages that can't work: refused before the user is asked, with what to do instead. */
/** What's wrong with an app's or a dashboard's `icon` (one emoji) and `color` (`#rrggbb`). */
export const lookProblems = (entry: { readonly icon?: string; readonly color?: string }) => [
    ...(entry.icon !== undefined && !isEmoji(entry.icon)
        ? [`"${entry.icon}" isn't an icon: give one emoji (🎹, 📊, ♟️).`]
        : []),
    ...(entry.color !== undefined && !/^#[0-9a-f]{6}$/i.test(entry.color)
        ? [`"${entry.color}" isn't a colour: write #rrggbb.`]
        : []),
];

/** The absolute URLs a page loads: script and link sources, imports, fetches and workers it spells out. */
export const loadedUrls = (html: string) =>
    [
        ...html.matchAll(
            /<script[^>]+\bsrc\s*=\s*["']([^"']+)["']|<link[^>]+\bhref\s*=\s*["']([^"']+)["']|\bfrom\s*["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']|\bfetch\(\s*["']([^"']+)["']|\bnew\s+Worker\(\s*["']([^"']+)["']/gi,
        ),
    ]
        .map((m) => m.slice(1).find(Boolean) as string)
        .filter((url) => /^(https?:)?\/\//i.test(url));

export const pageProblems = (html: string, entry: AppEntry): string[] => {
    const problems: string[] = [];
    const script = /<script\b/i.test(html);
    const controls = /<(form|input|button|textarea|select|ui-[a-z-]+)\b/i.test(html);
    const reads = /sedge\.(state|on\(|ready|records\(|source\()/.test(html);
    const writes = /sedge\.(put|remove|emit|ask|run|tool)\(/.test(html);
    const unknown = [
        ...new Set(
            [...html.matchAll(/\bsedge\.([A-Za-z_$][\w$]*)/g)]
                .map((m) => m[1] as string)
                .filter((name) => !(BRIDGE as readonly string[]).includes(name)),
        ),
    ];
    if (unknown.length)
        problems.push(
            `sedge has no ${unknown.map((n) => `sedge.${n}`).join(', ')}: it has ${BRIDGE.join(', ')}. ${BRIDGE_HELP}`,
        );
    const called = [
        ...new Set(
            [...html.matchAll(/\bsedge\.(ready|state|app|view|size|theme)\s*\(/g)].map(
                (m) => m[1] as string,
            ),
        ),
    ];
    if (called.length)
        problems.push(
            `${called.map((n) => `sedge.${n}`).join(', ')} ${called.length > 1 ? 'are values' : 'is a value'}, not ${called.length > 1 ? 'functions' : 'a function'}: write \`await sedge.ready\`, \`sedge.state\`, with no ().`,
        );
    const asValue = [
        ...new Set(
            [
                ...html.matchAll(
                    /\bsedge\.(records|put|remove|source|refresh|emit|ask|run|tool|open|confirm|on)\s*(?:\.|\[)/g,
                ),
            ].map((m) => m[1] as string),
        ),
    ];
    if (asValue.length)
        problems.push(
            `${asValue.map((n) => `sedge.${n}`).join(', ')} ${asValue.length > 1 ? 'are functions' : 'is a function'}: call it (\`await sedge.records()\`), or read \`sedge.state.records\`.`,
        );
    if (/\bsedge\.put\((?:[^()]|\([^()]*\))*?,\s*['"`]/.test(html))
        problems.push(
            "sedge.put's second argument is { id } (and merge), not a name: `sedge.put({ title }, { id })`; every record is this app's.",
        );
    if (/<[a-z][^>]*\s(?:@[a-z]|v-(?:on|model|if|for|bind)\b|x-data\b|:[a-z]+=)/i.test(html))
        problems.push(
            "The page uses a framework's attributes (@submit, v-on, x-data, :value…), and there is no framework: plain HTML, ui-sdk's elements and a <script> with addEventListener.",
        );
    if (/<script[^>]*type=["']?module/i.test(html) && /<[a-z][^>]*\son[a-z]+\s*=/i.test(html))
        problems.push(
            'Handlers in attributes (onclick="…") can\'t see the functions of a <script type="module">: attach them with addEventListener in the script.',
        );
    // A model cutting a corner: "… (existing style) …" where the code it means to keep should be.
    if (
        /(\.\.\.|…)\s*\(?\s*(existing|previous|same|rest|unchanged|as before|keep)\b[^)\n]{0,40}\)?\s*(\.\.\.|…)/i.test(
            html,
        )
    )
        problems.push(
            'The page has a placeholder ("… existing …") where its code should be: it replaces the whole page, so send all of it, unchanged parts included (read them with the app tool).',
        );
    // Neither a script nor anything to read: a blank box.
    const words = html
        .replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '')
        .replace(/<[^>]+>/g, '')
        .trim();
    if (!script && !words)
        problems.push(
            `The page shows nothing: no text and no <script> to draw anything. ${BRIDGE_HELP}`,
        );
    if (controls && !script)
        problems.push(
            `The page has controls but no <script>: nothing happens when they are used. ${BRIDGE_HELP}`,
        );
    if (script && !reads && (entry.sources?.length || writes))
        problems.push(`The page never reads what it shows. ${BRIDGE_HELP}`);
    return problems;
};

/** Polls no faster than every 10 seconds. */
export const MIN_POLL = 10_000;

/** What an app is set to, for the user to read before they say yes. */
export const describeApp = (name: string, entry: AppEntry, html: string) =>
    [
        `${entry.title} (${name})${entry.description ? `: ${entry.description}` : ''}`,
        entry.sidebar === false
            ? 'Not listed in the sidebar; it lives on dashboards.'
            : 'Listed under Apps.',
        ...(entry.sources ?? []).map((s) =>
            s.kind === 'mcp'
                ? `Reads ${s.server}/${s.tool}${s.arguments ? ` ${s.arguments}` : ''} every ${s.every} while it's open.`
                : s.kind === 'signal'
                  ? `Reads the signal ${s.signal}'s latest events.`
                  : s.kind === 'records'
                    ? `Reads the records of ${s.app}.`
                    : s.kind === 'state'
                      ? `Reads named values${s.names?.length ? ` ${s.names.join(', ')}` : ''}.`
                      : s.kind === 'runs'
                        ? `Reads ${s.workflow ? `${s.workflow}'s` : 'all workflows’'} runs.`
                        : s.kind === 'inbox'
                          ? `Reads what came in${s.source ? ` from ${s.source}` : ''}.`
                          : `Reads what sedge sent ${s.thread ?? 'you'}.`,
        ),
        ...(entry.signal
            ? [
                  `Your changes are events of app:${name}${entry.signal.wake ? `, which wake ${entry.signal.agent ?? 'sedge'}` : ''}.`,
              ]
            : []),
        ...(entry.allow?.ask ? ['It may ask sedge things.'] : []),
        ...(entry.allow?.workflows?.length
            ? [`It may start ${entry.allow.workflows.join(', ')}.`]
            : []),
        ...(entry.allow?.tools?.length ? [`It may call ${entry.allow.tools.join(', ')}.`] : []),
        ...(() => {
            const hosts = [
                ...new Set(loadedUrls(html).map((url) => new URL(url, 'https://x').host)),
            ];
            return hosts.length ? [`It loads code from the web: ${hosts.join(', ')}.`] : [];
        })(),

        entry.theme === 'own' ? 'Its own look, not sedge’s.' : 'Sedge’s look, light and dark.',
        `Its page: ${Math.max(1, Math.round(html.length / 1024))} KB.`,
    ].join('\n');
