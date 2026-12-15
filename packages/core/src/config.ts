import { Schema } from 'effect';
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { THINKING_LEVELS } from './model';
import type { SedgePaths } from './paths';
import { WorkflowSchema } from './workflow';
import {
    AppEntry,
    DASHBOARD_COLUMNS,
    DashboardEntry,
    OLD_DASHBOARD_COLUMNS,
    type DashboardTile,
} from './apps';

const Policy = Schema.Literals(['allow', 'ask', 'deny']);
export type Policy = typeof Policy.Type;

/**
 * What runs nobody is watching may do without asking: the daemon's (`permissions`), or one
 * agent's over it (`agents.<name>.permissions`, key by key).
 */
/**
 * How sedge decides what `ask` covers: `ask` asks you, `auto` has a judge model decide first and asks
 * you only when it isn't sure, `yolo` asks nothing.
 */
const Mode = Schema.Literals(['ask', 'auto', 'yolo']);
export type Mode = typeof Mode.Type;

const Permissions = Schema.Struct({
    /** What `ask` means below: you (`ask`), a judge first (`auto`), or nobody (`yolo`). */
    mode: Schema.optional(Mode),
    bash: Schema.optional(Policy),
    write: Schema.optional(Policy),
    mcp: Schema.optional(Policy),
    /**
     * For runs woken by outside content: a signal's events, or what a run woken by one
     * passed on. The stricter of these and the ones above applies. Each defaults to `ask`.
     */
    signals: Schema.optional(
        Schema.Struct({
            bash: Schema.optional(Policy),
            write: Schema.optional(Policy),
            mcp: Schema.optional(Policy),
        }),
    ),
});
export type Permissions = typeof Permissions.Type;

/** Whether a chat you're in runs tools freely or asks you before each one that does something. */
const ChatPolicy = Schema.Literals(['allow', 'ask', 'auto']);
export type ChatPolicy = typeof ChatPolicy.Type;

/** Names to allow, or to deny: tools by name, MCP servers by the name in mcp.json. */
const AllowDeny = Schema.Struct({
    /** Only these. */
    allow: Schema.optional(Schema.Array(Schema.String)),
    /** Never these. */
    deny: Schema.optional(Schema.Array(Schema.String)),
});
export type AllowDeny = typeof AllowDeny.Type;

/**
 * What a signal does by itself when an event gets through, with no model: fixed, so nothing in the
 * event can change it.
 */
const Reaction = Schema.Struct({
    /** A message to the user, as written. */
    send: Schema.optional(Schema.String),
    /** Named values to set, as written (`{ "door": "open" }`). */
    set: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
    /**
     * A shell command, as written, run in the workspace (in the sandbox when it's on). The event
     * reaches it only as data, in the environment: `SEDGE_EVENT` and `SEDGE_EVENT_DETAILS`.
     */
    run: Schema.optional(Schema.String),
    /** Also wake the agent. Without it, a signal with a reaction wakes nobody. */
    wake: Schema.optional(Schema.Boolean),
});
export type Reaction = typeof Reaction.Type;

const Connection = Schema.Struct({
    kind: Schema.String,
    settings: Schema.Record(Schema.String, Schema.Unknown),
    /** The settings kept in the keychain. */
    secrets: Schema.optional(Schema.Array(Schema.String)),
    /** For a signal: what the user wants done when it fires, in their words. */
    instruction: Schema.optional(Schema.String),
    /** The agent that handles what it brings; `main` when unset. */
    agent: Schema.optional(Schema.String),
    enabled: Schema.optional(Schema.Boolean),
    /** For a signal: only events whose text matches this regular expression (any case). */
    match: Schema.optional(Schema.String),
    /** For a signal: no events whose text matches this regular expression (any case). */
    ignore: Schema.optional(Schema.String),
    /** For a signal: only events that meet this condition, like `temperature > 30 and room = kitchen`. */
    when: Schema.optional(Schema.String),
    /** For a signal: after an event gets through, drop the next ones for this long (`1h`). */
    throttle: Schema.optional(Schema.String),
    /** For a signal: a cheap model reads each event first, and only wakes the agent when it should. */
    triage: Schema.optional(Schema.Boolean),
    /** For a signal: triage also picks one of these labels for each event (turns triage on). */
    labels: Schema.optional(Schema.Array(Schema.String)),
    /** For a signal with labels: wake the agent only for events labelled one of these. */
    wakeOn: Schema.optional(Schema.Array(Schema.String)),
    /**
     * For a signal: keep its latest value as this named value (`state.<name>` in conditions)
     * instead of waking the agent.
     */
    remember: Schema.optional(Schema.String),
    /**
     * The model for runs this channel or signal wakes on its own, as `provider/model`: a strong one
     * for your messages, a cheap one for a chatty signal. Runs shared with other events use the
     * agent's.
     */
    model: Schema.optional(Schema.String),
    /** For a signal: hold events this long (`30s`, `5m`) after the first, then hand them over together. */
    batch: Schema.optional(Schema.String),
    /** For a signal: wait until it's been quiet this long (`20s`), then wake once for the burst. */
    debounce: Schema.optional(Schema.String),
    /** With `debounce`: hand over the burst's `last` event (the default) or `all` of them. */
    keep: Schema.optional(Schema.Literals(['last', 'all'])),
    /** For a signal: a path into the details; throttle, debounce and changes apply per value of it. */
    per: Schema.optional(Schema.String),
    /** For a signal: only events whose value at this path (or `text`) differs from the last one. */
    changes: Schema.optional(Schema.String),
    /** For a signal: turn itself off after the first event that gets through. */
    once: Schema.optional(Schema.Boolean),
    /** For a signal: turn itself off at this time (ISO 8601). */
    until: Schema.optional(Schema.String),
    /**
     * For a signal: `own` handles its events in a conversation of their own, apart from its agent's,
     * so a busy signal doesn't crowd it. The agent's memory is shared.
     */
    thread: Schema.optional(Schema.Literals(['own', 'each'])),
    /** For a signal: what it does by itself, without the model, when an event gets through. */
    reaction: Schema.optional(Reaction),
});
export type ConnectionEntry = typeof Connection.Type;

/** What pops up: for everything (`notifications`), or one agent's notices (its `notifications`). */
const NotifyFields = {
    /** Any notifications at all. Default: on. */
    enabled: Schema.optional(Schema.Boolean),
    /** OS pop-ups from the daemon: `auto` only while no desktop app is listening. Default: `auto`. */
    system: Schema.optional(Schema.Literals(['auto', 'always', 'never'])),
    /** Each kind on or off; all on by default (a message only when no channel delivered it). */
    kinds: Schema.optional(
        Schema.Struct({
            message: Schema.optional(Schema.Boolean),
            approval: Schema.optional(Schema.Boolean),
            finished: Schema.optional(Schema.Boolean),
            goal: Schema.optional(Schema.Boolean),
            problem: Schema.optional(Schema.Boolean),
        }),
    ),
};
const Notifications = Schema.Struct({
    ...NotifyFields,
    /** Terminal notifications from the TUI (OSC 9), for what nothing else pops up. Default: on. */
    terminal: Schema.optional(Schema.Boolean),
});
export type NotificationSettings = typeof Notifications.Type;
/** An agent's own: the global settings it overrides, key by key (no `terminal`). */
const AgentNotifications = Schema.Struct(NotifyFields);

export const AgentEntry = Schema.Struct({
    /** What the agent is for, in the user's words; it reads this at the start of every run. */
    purpose: Schema.String,
    /** One emoji for it, as apps have (the desktop app's Agents page and sidebar). */
    icon: Schema.optional(Schema.String),
    /** Its colour, as #rrggbb. */
    color: Schema.optional(Schema.String),
    /** Its model, as `provider/model`; sedge's `model` (or pi's default) when unset. */
    model: Schema.optional(Schema.String),
    /** What its notices pop up, over the global `notifications` key by key. */
    notifications: Schema.optional(AgentNotifications),
    /** How hard its runs think; a level written on the run's model wins, pi's default otherwise. */
    thinking: Schema.optional(Schema.Literals(THINKING_LEVELS)),
    /** The model that triages its signals and judges its goals; sedge's `triageModel` when unset. */
    triageModel: Schema.optional(Schema.String),
    /**
     * Where its runs that don't come from a terminal work (its events, timers, posted messages):
     * absolute or starting with `~`, made when missing. sedge's `workspace` when unset.
     */
    workspace: Schema.optional(Schema.String),
    /** Its permissions, key by key over sedge's `permissions`. */
    permissions: Schema.optional(Permissions),
    /**
     * Its own limits. `runsPerHour` and `subagents` replace sedge's for it; `dailyTokens` and
     * `dailyCost` are its own budget, on top of sedge's, which still caps the total.
     */
    limits: Schema.optional(
        Schema.Struct({
            runsPerHour: Schema.optional(Schema.Number),
            subagents: Schema.optional(Schema.Number),
            dailyTokens: Schema.optional(Schema.Number),
            dailyCost: Schema.optional(Schema.Number),
        }),
    ),
    /**
     * The tools it may use, by name: `allow` only these, `deny` never these. sedge's core tools
     * (`send_message`, `tell`, `tool_search`) are always there. MCP tools go by `mcp`, though
     * `deny` can still name one.
     */
    tools: Schema.optional(AllowDeny),
    /** The MCP servers whose tools it may use, by their names in mcp.json. */
    mcp: Schema.optional(AllowDeny),
});
export type AgentEntry = typeof AgentEntry.Type;

/**
 * An account signed in to with OAuth: who it's with and what it may do. Its refresh token (or, for
 * a provider whose tokens don't expire, its access token) and a client secret, if the provider
 * wants one, are in the keychain, as `account.<name>`.
 */
const AccountEntry = Schema.Struct({
    /** Visible route only. The keychain entry must agree before forwarding a token. */
    googleExchange: Schema.optional(Schema.Literals(['shared', 'testing', 'review'])),
    provider: Schema.String,
    title: Schema.String,
    address: Schema.optional(Schema.String),
    scopes: Schema.Array(Schema.String),
    authorize: Schema.String,
    token: Schema.String,
    clientId: Schema.String,
    params: Schema.optional(Schema.Record(Schema.String, Schema.String)),
    loopback: Schema.optional(Schema.Literals(['127.0.0.1', 'localhost'])),
    pkce: Schema.optional(Schema.Boolean),
    scopeOnRefresh: Schema.optional(Schema.Boolean),
    refreshBefore: Schema.optional(Schema.Number),
    lifetime: Schema.optional(Schema.Number),
    /** A fixed loopback port, for a provider that wants the registered address exactly. */
    port: Schema.optional(Schema.Number),
    /** The sign-in page's parameter for the scopes (`scope`; Slack's user scopes: `user_scope`). */
    scopeParam: Schema.optional(Schema.String),
    /** What goes between the scopes on the sign-in page (a space; Slack: a comma). */
    scopeSeparator: Schema.optional(Schema.String),
    /** Where the token fields sit in the token answer, when not at its top (Slack: `authed_user`). */
    tokenPath: Schema.optional(Schema.String),
    /** The channel and signal kinds it was signed in for, to say on its card what it's for. */
    for: Schema.optional(Schema.Array(Schema.String)),
    /** Who signed in, for a provider without an ID token: asked with the new token. */
    identity: Schema.optional(
        Schema.Struct({
            url: Schema.String,
            method: Schema.optional(Schema.Literals(['GET', 'POST'])),
            /** Templates over the answer (`{login}`); the first whose fields are all there. */
            address: Schema.Array(Schema.String),
        }),
    ),
});
export type AccountEntry = typeof AccountEntry.Type;

export const SedgeConfig = Schema.Struct({
    /**
     * The model for the daemon's runs, as `provider/model` (`main`'s, and any agent's without its
     * own). pi's default model when unset. Read again when it changes: no restart.
     */
    model: Schema.optional(Schema.String),
    /** Working directory for runs that don't come from a terminal. */
    workspace: Schema.optional(Schema.String),
    /**
     * Channels and signals by name: their kind and settings. Secret settings are only named here;
     * their values are in the OS keychain.
     */
    connections: Schema.optional(Schema.Record(Schema.String, Connection)),
    /**
     * Workflows by name: graphs of what happens to an event (see workflow.ts). A signal a workflow
     * starts from hands it its events instead of waking its agent.
     */
    workflows: Schema.optional(Schema.Record(Schema.String, WorkflowSchema)),
    /**
     * Apps by name (see apps.ts): what each is, reads and may do. Their pages are in the apps
     * folder of sedge's home; their records in the database.
     */
    apps: Schema.optional(Schema.Record(Schema.String, AppEntry)),
    /** Dashboards by name: apps laid out on a grid, each a tile. */
    dashboards: Schema.optional(Schema.Record(Schema.String, DashboardEntry)),
    /**
     * The columns of the grid the dashboards' tiles and apps' sizes are on. Set by sedge (48);
     * missing, they're on the 24 columns dashboards had before, and sedge converts them.
     */
    dashboardColumns: Schema.optional(Schema.Number),
    /**
     * Accounts signed in to with OAuth (Google, Microsoft), by name. Connections name the account
     * they use in a sign-in setting, so one sign-in serves several. Added by signing in.
     */
    accounts: Schema.optional(Schema.Record(Schema.String, AccountEntry)),
    /**
     * Agents besides `main`, by name: each has its own conversation and memory, handles the
     * channels and signals given to it, and talks to the others through the inbox.
     */
    agents: Schema.optional(Schema.Record(Schema.String, AgentEntry)),
    /** sedge's own emoji and colour (the agent `main`), as the others' are in their entries. */
    look: Schema.optional(
        Schema.Struct({
            icon: Schema.optional(Schema.String),
            color: Schema.optional(Schema.String),
        }),
    ),
    /**
     * The model that triages signals with `triage` on, as `provider/model`. The cheapest model of
     * the provider you use when unset.
     */
    triageModel: Schema.optional(Schema.String),
    /**
     * The small model that names chats from their first message, as `provider/model`. The triage
     * model when unset.
     */
    titleModel: Schema.optional(Schema.String),
    /**
     * The model that judges tool calls in auto mode, as `provider/model`: a chat model, or a decision
     * model (Jev, Microsoft Decision, Gemini Decision…). The triage model when unset.
     */
    judgeModel: Schema.optional(Schema.String),
    /**
     * Limits on what the agents may use. Each is off unless set. When one is reached, events from
     * signals, timers and agents wait in the inbox; your own messages still get answers.
     */
    limits: Schema.optional(
        Schema.Struct({
            /** Runs per hour, for each agent with its subagents. */
            runsPerHour: Schema.optional(Schema.Number),
            /** Tokens per day, across all agents. */
            dailyTokens: Schema.optional(Schema.Number),
            /** Money per day across all agents, in the currency of the models' prices (USD). */
            dailyCost: Schema.optional(Schema.Number),
            /** Subagents one agent can have working at once. */
            subagents: Schema.optional(Schema.Number),
        }),
    ),
    /**
     * Run the daemon's commands in the OS sandbox (Seatbelt on macOS, bubblewrap on Linux) and keep
     * its file tools to the same rules. Off unless `enabled`.
     */
    sandbox: Schema.optional(
        Schema.Struct({
            enabled: Schema.optional(Schema.Boolean),
            /** Whether commands may reach the network. Default: yes. */
            network: Schema.optional(Schema.Boolean),
            /** More folders it may write to, besides the run's folder, the workspace and temp. */
            writable: Schema.optional(Schema.Array(Schema.String)),
            /** More files and folders nothing in it may read. */
            hidden: Schema.optional(Schema.Array(Schema.String)),
        }),
    ),
    /**
     * pi extensions to load in the daemon's runs, by name (`foo` for foo.ts or foo/index.ts) or by
     * the package they came in (`npm:pi-foo`). None load unless listed; the TUI loads them all.
     */
    piExtensions: Schema.optional(Schema.Array(Schema.String)),
    /**
     * An emoji for a connector, shown on its card in the desktop app: by `kind:<name>` (a channel or
     * signal kind), `mcp:<server>`, `account:<name>` or `extension:<package>`. sedge sets them with
     * `set_icon`; one it has none for shows its brand mark or a plain one.
     */
    icons: Schema.optional(Schema.Record(Schema.String, Schema.String)),
    /** Nightly dreaming, when the agent reviews its conversations and tidies its memory. On by default. */
    dreaming: Schema.optional(Schema.Boolean),
    /**
     * What sedge notifies you of, and where: OS pop-ups from the daemon (left to the desktop app
     * while it's open) and terminal notifications from the TUI. Read again when it changes.
     */
    notifications: Schema.optional(Notifications),
    /**
     * What runs nobody is watching (Telegram, timers) may do without asking. `ask` defers the call:
     * the user gets an approve/deny message and the agent retries after an approval. `chat` is for
     * the chats you're in (the TUI's, the desktop app's), unless one says otherwise: `allow`
     * unless set.
     */
    permissions: Schema.optional(
        Schema.Struct({ ...Permissions.fields, chat: Schema.optional(ChatPolicy) }),
    ),
});
export type SedgeConfig = typeof SedgeConfig.Type;

/**
 * The config with its dashboards and app sizes on today's grid: from the 24 columns they had before,
 * every tile's place and size and every app's size doubled, so each looks as it did. The same config
 * when they're there already.
 */
export const onFinerGrid = (config: SedgeConfig): SedgeConfig => {
    if (config.dashboardColumns === DASHBOARD_COLUMNS) return config;
    const by = DASHBOARD_COLUMNS / OLD_DASHBOARD_COLUMNS;
    const tile = (t: DashboardTile) => ({
        ...t,
        x: t.x * by,
        y: t.y * by,
        w: t.w * by,
        h: t.h * by,
    });
    return {
        ...config,
        dashboardColumns: DASHBOARD_COLUMNS,
        ...(config.apps && {
            apps: Object.fromEntries(
                Object.entries(config.apps).map(([name, app]) => [
                    name,
                    app.size ? { ...app, size: { w: app.size.w * by, h: app.size.h * by } } : app,
                ]),
            ),
        }),
        ...(config.dashboards && {
            dashboards: Object.fromEntries(
                Object.entries(config.dashboards).map(([name, board]) => [
                    name,
                    { ...board, tiles: board.tiles.map(tile) },
                ]),
            ),
        }),
    };
};

export const loadConfig = async (paths: SedgePaths): Promise<SedgeConfig> => {
    const text = await readFile(paths.config, 'utf8').catch(() => '{}');
    return Schema.decodeUnknownSync(SedgeConfig)(JSON.parse(text));
};

const queues = new Map<string, Promise<unknown>>();
/** Serialize the whole read, change and write operation per path in this process.
 * Concurrent saves would otherwise start from the same data and lose an update. */
export const withFileUpdate = <A>(file: string, work: () => Promise<A>): Promise<A> => {
    const run = (queues.get(file) ?? Promise.resolve()).then(work, work);
    queues.set(
        file,
        run.catch(() => undefined),
    );
    return run;
};
let writes = 0;

const write = async (paths: SedgePaths, config: SedgeConfig): Promise<void> => {
    await mkdir(dirname(paths.config), { recursive: true });
    const temp = `${paths.config}.${process.pid}.${++writes}.tmp`;
    await writeFile(temp, `${JSON.stringify(config, null, 4)}\n`, { mode: 0o600 });
    await chmod(temp, 0o600);
    await rename(temp, paths.config);
};

/**
 * Written atomically and owner-only, after any change already on its way. To change part of the
 * config, use `updateConfig`: reading it first and saving later can lose what changed between.
 */
export const saveConfig = (paths: SedgePaths, config: SedgeConfig): Promise<void> =>
    withFileUpdate(paths.config, () => write(paths, config));

/**
 * Reads the config, changes it with `change` and writes it, with no other change in between; the
 * config as written. `change` mustn't save the config itself (it would wait on itself).
 */
export const updateConfig = (
    paths: SedgePaths,
    change: (config: SedgeConfig) => SedgeConfig | Promise<SedgeConfig>,
): Promise<SedgeConfig> =>
    withFileUpdate(paths.config, async () => {
        const next = await change(await loadConfig(paths));
        await write(paths, next);
        return next;
    });
