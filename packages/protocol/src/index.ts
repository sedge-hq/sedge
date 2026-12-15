import { Schema } from 'effect';
import { Rpc, RpcGroup } from 'effect/rpc';
import { ExtensionBrief, ExtensionPlan } from './extension-guide';
export { ExtensionBrief, ExtensionPlan };

export * from './local-words';
export * from './setup-words';
export * from './connector-catalog';
export * from './activity';

/**
 * The contract between `sedge` (the client) and `sedge start` (the daemon). Both ends are built
 * from the same source, but a client can still meet an older daemon after an update, so `Hello`
 * reports the daemon's version and the client restarts a daemon that doesn't match it.
 */

export class DaemonInfo extends Schema.Class<DaemonInfo>('sedge/protocol/DaemonInfo')({
    version: Schema.String,
    pid: Schema.Number,
    startedAt: Schema.Number,
    home: Schema.String,
    /** Fingerprint of the RPC set; optional so an older daemon still answers `Hello`. */
    protocol: Schema.optional(Schema.String),
    /** How it got here, which decides what updates it: `app` is the desktop app's own sedge. */
    installMethod: Schema.optional(Schema.String),
}) {}

export class DaemonStatus extends Schema.Class<DaemonStatus>('sedge/protocol/DaemonStatus')({
    info: DaemonInfo,
    /** The threads with a run going: `main`, `agent:<name>`, `cli:<dir>`, `dream`. */
    running: Schema.Array(Schema.String),
    pending: Schema.Number,
    timers: Schema.Number,
    update: Schema.NullOr(Schema.String),
}) {}

/** What a client sees while its prompt moves through the inbox and the agent run. */
export const AgentEvent = Schema.Union([
    Schema.TaggedStruct('Queued', { itemId: Schema.String, ahead: Schema.Number }),
    Schema.TaggedStruct('Started', { itemId: Schema.String }),
    Schema.TaggedStruct('TextDelta', { delta: Schema.String }),
    Schema.TaggedStruct('ThinkingDelta', { delta: Schema.String }),
    Schema.TaggedStruct('ToolStart', { toolCallId: Schema.String, name: Schema.String }),
    Schema.TaggedStruct('ToolEnd', {
        toolCallId: Schema.String,
        name: Schema.String,
        isError: Schema.Boolean,
    }),
    Schema.TaggedStruct('Finished', { itemId: Schema.String, text: Schema.String }),
]);
export type AgentEvent = typeof AgentEvent.Type;

/** A finished inbox item, whoever queued it. */
export class Completion extends Schema.Class<Completion>('sedge/protocol/Completion')({
    itemId: Schema.String,
    source: Schema.String,
    prompt: Schema.String,
    ok: Schema.Boolean,
    text: Schema.String,
}) {}

/** Where a `WatchNotices` stream is shown: the TUI, the desktop app, or anything else. */
export const NoticeSurface = Schema.Literals(['tui', 'desktop', 'other']);
export type NoticeSurface = typeof NoticeSurface.Type;

/**
 * Something the user should hear about: a message an agent sent them, a tool call held for their
 * answer, finished background work, a goal met or blocked, or a problem (a connection that ended or
 * keeps failing, an account signed out, work paused for the budget).
 */
export class Notice extends Schema.Class<Notice>('sedge/protocol/Notice')({
    id: Schema.String,
    kind: Schema.Literals(['message', 'approval', 'finished', 'goal', 'problem']),
    /** The agent it concerns (`main` for sedge itself). */
    agent: Schema.String,
    thread: Schema.String,
    /** A few words, for a notification's title. */
    title: Schema.String,
    /** A line or two, for a notification's body. */
    body: Schema.String,
    /** Strictly increasing within a daemon, so `since` never skips or repeats one. */
    createdAt: Schema.Number,
    /**
     * Whether the user's settings make it worth a notification (an alert, a pop-up): the kind is on
     * and notifications are, and a message wasn't already delivered to a channel.
     */
    alert: Schema.Boolean,
    /**
     * Who shows it as a pop-up: `system` the daemon did, as an OS notification; `app` it's left to
     * the desktop app that's listening; `none` nobody does.
     */
    popup: Schema.Literals(['system', 'app', 'none']),
    /** The whole text, when `body` is cut short: the message, or the work's answer. */
    text: Schema.optional(Schema.String),
    /** For a message: whether a channel delivered it. */
    delivered: Schema.optional(Schema.Boolean),
    /** For an approval: the request to answer with `Decide`. */
    approvalId: Schema.optional(Schema.String),
    /** For an approval: asked by a run woken by outside content. */
    untrusted: Schema.optional(Schema.Boolean),
    /** For finished work: the inbox item, where it came from (`cli`, `timer`), what it asked, and whether it worked. */
    itemId: Schema.optional(Schema.String),
    source: Schema.optional(Schema.String),
    prompt: Schema.optional(Schema.String),
    ok: Schema.optional(Schema.Boolean),
    /** For a goal: met, or blocked until the user does something. */
    verdict: Schema.optional(Schema.Literals(['met', 'blocked'])),
    /** For a problem: the connection or account it's about. */
    connection: Schema.optional(Schema.String),
    account: Schema.optional(Schema.String),
}) {}

export class AgentRunError extends Schema.TaggedError<AgentRunError>()('AgentRunError', {
    message: Schema.String,
}) {}

export class UpdateInfo extends Schema.Class<UpdateInfo>('sedge/protocol/UpdateInfo')({
    current: Schema.String,
    latest: Schema.NullOr(Schema.String),
    installMethod: Schema.String,
    applied: Schema.Boolean,
    /** Why the check failed. `latest` is null then too, which doesn't mean it's up to date. */
    problem: Schema.optional(Schema.String),
}) {}

const GoogleExchange = Schema.Literals(['shared', 'testing', 'review']);

/** Where people sign in with OAuth, and how its tokens behave (the kit's `Provider`). */
export const ProviderInfo = Schema.Struct({
    /** Offered by the daemon. Only an explicit choice in StartSignIn may use the exchange. */
    googleExchange: Schema.optional(GoogleExchange),
    name: Schema.String,
    title: Schema.String,
    authorize: Schema.String,
    token: Schema.String,
    scopes: Schema.Array(Schema.String),
    params: Schema.optional(Schema.Record(Schema.String, Schema.String)),
    loopback: Schema.optional(Schema.Literals(['127.0.0.1', 'localhost'])),
    pkce: Schema.optional(Schema.Boolean),
    scopeOnRefresh: Schema.optional(Schema.Boolean),
    refreshBefore: Schema.optional(Schema.Number),
    lifetime: Schema.optional(Schema.Number),
    clientId: Schema.optional(Schema.String),
    clientSecret: Schema.optional(Schema.String),
    help: Schema.optional(Schema.String),
    /** A fixed loopback port, for a provider that wants the registered address exactly. */
    port: Schema.optional(Schema.Number),
    /** The sign-in page's parameter for the scopes (`scope`; Slack's user scopes: `user_scope`). */
    scopeParam: Schema.optional(Schema.String),
    /** What goes between the scopes on the sign-in page (a space; Slack: a comma). */
    scopeSeparator: Schema.optional(Schema.String),
    /** Where the token fields sit in the token answer, when not at its top (Slack: `authed_user`). */
    tokenPath: Schema.optional(Schema.String),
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
export type ProviderInfo = typeof ProviderInfo.Type;

/** A setting a kind of channel or signal takes. Secrets are typed by the user, never passed. */
export class FieldInfo extends Schema.Class<FieldInfo>('sedge/protocol/FieldInfo')({
    name: Schema.String,
    description: Schema.String,
    secret: Schema.Boolean,
    optional: Schema.Boolean,
    input: Schema.optional(Schema.Literals(['number', 'flag', 'list'])),
    choices: Schema.optional(Schema.Array(Schema.String)),
    /** A sign-in setting: the name of an account with one of these providers. */
    account: Schema.optional(Schema.Array(ProviderInfo)),
    /** A sign-in setting that takes an account with any provider, the user's own included. */
    anyProvider: Schema.optional(Schema.Boolean),
    /** A sign-in setting given instead of this other setting (a token): exactly one is needed. */
    instead: Schema.optional(Schema.String),
}) {}

/** An account signed in to with OAuth, shared by the connections that name it. */
export class AccountInfo extends Schema.Class<AccountInfo>('sedge/protocol/AccountInfo')({
    googleExchange: Schema.optional(GoogleExchange),
    name: Schema.String,
    provider: Schema.String,
    title: Schema.String,
    address: Schema.optional(Schema.String),
    scopes: Schema.Array(Schema.String),
    /** The connections that use it. */
    usedBy: Schema.Array(Schema.String),
    /** The channel and signal kinds it was signed in for. */
    for: Schema.optional(Schema.Array(Schema.String)),
    /** Why it can't give tokens now (signed out by the provider), when it can't. */
    problem: Schema.optional(Schema.String),
}) {}

/** A kind of channel or signal that is installed and can be connected. */
export class KindInfo extends Schema.Class<KindInfo>('sedge/protocol/KindInfo')({
    name: Schema.String,
    type: Schema.Literals(['channel', 'signal']),
    summary: Schema.String,
    fields: Schema.Array(FieldInfo),
    /** The npm package it comes from, or `yours` for a module you registered. */
    origin: Schema.String,
    /** What it can do when the agent asks (`act`). */
    actions: Schema.optional(
        Schema.Array(
            Schema.Struct({
                name: Schema.String,
                description: Schema.String,
                fields: Schema.Array(FieldInfo),
            }),
        ),
    ),
}) {}

/** What a signal does by itself, with no model, when an event gets through (see the config's `reaction`). */
export const Reaction = Schema.Struct({
    send: Schema.optional(Schema.String),
    set: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
    run: Schema.optional(Schema.String),
    wake: Schema.optional(Schema.Boolean),
});

/** What became of one of a signal's recent events. */
export const SignalVerdict = Schema.Struct({
    at: Schema.Number,
    text: Schema.String,
    outcome: Schema.String,
    /** When it reached the agent: how that went (triage's call, the run's answer). */
    result: Schema.optional(Schema.NullOr(Schema.String)),
});

/** A connected channel or signal and how it is doing. */
export class ConnectionInfo extends Schema.Class<ConnectionInfo>('sedge/protocol/ConnectionInfo')({
    name: Schema.String,
    kind: Schema.String,
    /** The agent what it brings goes to: `main`, or one you made. */
    agent: Schema.optional(Schema.String),
    type: Schema.Literals(['channel', 'signal', 'unknown']),
    status: Schema.String,
    running: Schema.Boolean,
    instruction: Schema.NullOr(Schema.String),
    /** For a signal: only events matching this, none matching `ignore`, held `batch` long. */
    match: Schema.optional(Schema.NullOr(Schema.String)),
    ignore: Schema.optional(Schema.NullOr(Schema.String)),
    batch: Schema.optional(Schema.NullOr(Schema.String)),
    when: Schema.optional(Schema.NullOr(Schema.String)),
    throttle: Schema.optional(Schema.NullOr(Schema.String)),
    /** Waits until it's been quiet this long, then wakes once for the burst (its `keep`: last or all). */
    debounce: Schema.optional(Schema.NullOr(Schema.String)),
    keep: Schema.optional(Schema.NullOr(Schema.Literals(['last', 'all']))),
    /** The detail that splits it: throttle, debounce and changes apply per value. */
    per: Schema.optional(Schema.NullOr(Schema.String)),
    /** Only events whose value at this path differs from the last one. */
    changes: Schema.optional(Schema.NullOr(Schema.String)),
    /** A cheap model reads each event first, and only wakes the agent when it should. */
    triage: Schema.optional(Schema.Boolean),
    /** Labels triage picks one of for each event, and the ones that wake the agent. */
    labels: Schema.optional(Schema.Array(Schema.String)),
    wakeOn: Schema.optional(Schema.Array(Schema.String)),
    /** A signal that keeps its latest value as this named value instead of waking the agent. */
    remember: Schema.optional(Schema.NullOr(Schema.String)),
    /** Turns itself off after the first event that gets through. */
    once: Schema.optional(Schema.Boolean),
    /** Turns itself off at this time (ISO 8601). */
    until: Schema.optional(Schema.NullOr(Schema.String)),
    /** `own`: its events are handled in a conversation of their own. */
    thread: Schema.optional(Schema.NullOr(Schema.Literals(['own', 'each']))),
    /** What it does by itself, with no model. */
    reaction: Schema.optional(Schema.NullOr(Reaction)),
    enabled: Schema.optional(Schema.Boolean),
}) {}

const Policy = Schema.Literals(['allow', 'ask', 'deny']);

/** What an agent's unwatched runs may do without asking, key by key over sedge's `permissions`. */
export const AgentPermissions = Schema.Struct({
    mode: Schema.optional(Schema.Literals(['ask', 'auto', 'yolo'])),
    bash: Schema.optional(Policy),
    write: Schema.optional(Policy),
    mcp: Schema.optional(Policy),
    /** For its runs woken by outside content; the stricter of these and the ones above applies. */
    signals: Schema.optional(
        Schema.Struct({
            bash: Schema.optional(Policy),
            write: Schema.optional(Policy),
            mcp: Schema.optional(Policy),
        }),
    ),
});
export type AgentPermissions = typeof AgentPermissions.Type;

/**
 * An agent's own limits: `runsPerHour` and `subagents` replace sedge's for it; `dailyTokens` and
 * `dailyCost` are its own budget, on top of sedge's.
 */
export const AgentLimits = Schema.Struct({
    runsPerHour: Schema.optional(Schema.Number),
    subagents: Schema.optional(Schema.Number),
    dailyTokens: Schema.optional(Schema.Number),
    dailyCost: Schema.optional(Schema.Number),
});
export type AgentLimits = typeof AgentLimits.Type;

/** Names to allow (only these) or deny (never these). */
export const AllowDeny = Schema.Struct({
    allow: Schema.optional(Schema.Array(Schema.String)),
    deny: Schema.optional(Schema.Array(Schema.String)),
});
export type AllowDeny = typeof AllowDeny.Type;

/** How hard a model thinks, as pi names the levels. */
export const ThinkingLevel = Schema.Literals([
    'off',
    'minimal',
    'low',
    'medium',
    'high',
    'xhigh',
    'max',
]);

/**
 * An agent's own settings, as config.json has them (`agents.<name>`); each falls back to sedge's
 * when unset (null here). In `SaveAgent`, leaving one out keeps it and `null` clears it.
 */
/** What an agent's notices pop up, key by key over sedge's `notifications` (no `terminal`). */
export const AgentNotifications = Schema.Struct({
    enabled: Schema.optional(Schema.Boolean),
    system: Schema.optional(Schema.Literals(['auto', 'always', 'never'])),
    kinds: Schema.optional(
        Schema.Struct({
            message: Schema.optional(Schema.Boolean),
            approval: Schema.optional(Schema.Boolean),
            finished: Schema.optional(Schema.Boolean),
            goal: Schema.optional(Schema.Boolean),
            problem: Schema.optional(Schema.Boolean),
        }),
    ),
});

const agentSettings = {
    /** One emoji for it. */
    icon: Schema.optional(Schema.NullOr(Schema.String)),
    /** Its colour, as #rrggbb. */
    color: Schema.optional(Schema.NullOr(Schema.String)),
    /** Its model, as `provider/model`. */
    model: Schema.optional(Schema.NullOr(Schema.String)),
    /** How hard its runs think. */
    thinking: Schema.optional(Schema.NullOr(ThinkingLevel)),
    /** The model that triages its signals and judges its goals. */
    triageModel: Schema.optional(Schema.NullOr(Schema.String)),
    /** Where its runs that don't come from a terminal work: absolute, or starting with `~`. */
    workspace: Schema.optional(Schema.NullOr(Schema.String)),
    permissions: Schema.optional(Schema.NullOr(AgentPermissions)),
    limits: Schema.optional(Schema.NullOr(AgentLimits)),
    /** Tools by name; sedge's core tools (`send_message`, `tell`, `tool_search`) always stay. */
    tools: Schema.optional(Schema.NullOr(AllowDeny)),
    /** MCP servers by their names in mcp.json. */
    mcp: Schema.optional(Schema.NullOr(AllowDeny)),
    /** What its notices pop up; approvals still reach apps when it's muted. */
    notifications: Schema.optional(Schema.NullOr(AgentNotifications)),
};

/** An agent: `main` (sedge itself) or one you made, and how it is doing. */
export class AgentInfo extends Schema.Class<AgentInfo>('sedge/protocol/AgentInfo')({
    name: Schema.String,
    purpose: Schema.String,
    /** The channels and signals it handles. */
    connections: Schema.Array(Schema.String),
    /** Its memory folder. */
    memory: Schema.String,
    running: Schema.Boolean,
    pending: Schema.Number,
    ...agentSettings,
    /** The folder its runs that don't come from a terminal work in: its own workspace, or sedge's. */
    folder: Schema.optional(Schema.String),
    /** What it (with its subagents) used today, for its own budget. */
    today: Schema.optional(Schema.Struct({ tokens: Schema.Number, cost: Schema.Number })),
}) {}

/** One event in the inbox. */
/** A tool call held for your answer: what it would do, and which conversation asked. */
/** A secret a held call needs, typed by the user as they approve it; its value is never shown. */
export const SecretNeed = Schema.Struct({
    name: Schema.String,
    description: Schema.String,
    optional: Schema.Boolean,
});

export class ApprovalEntry extends Schema.Class<ApprovalEntry>('sedge/protocol/ApprovalEntry')({
    id: Schema.String,
    /** The agent whose conversation asked (`main` for the root). */
    agent: Schema.String,
    thread: Schema.String,
    tool: Schema.String,
    /** What the call would do, as the approval message on a channel says it. */
    summary: Schema.String,
    /** Asked by a run woken by outside content (a signal, a web page): read it with care. */
    untrusted: Schema.Boolean,
    createdAt: Schema.Number,
    /** The whole call, where `summary` is cut or only names it. */
    detail: Schema.optional(Schema.String),
    /** Secrets to ask the user for, and to send with `Decide`. */
    needs: Schema.optional(Schema.Array(SecretNeed)),
}) {}

export class InboxEntry extends Schema.Class<InboxEntry>('sedge/protocol/InboxEntry')({
    id: Schema.String,
    /** The conversation: `main`, `agent:<name>`, `cli:<dir>`, `dream`. */
    thread: Schema.String,
    source: Schema.String,
    prompt: Schema.String,
    status: Schema.String,
    createdAt: Schema.Number,
    finishedAt: Schema.NullOr(Schema.Number),
    error: Schema.NullOr(Schema.String),
    /** What came of it: the agent's answer, or why triage skipped it. */
    result: Schema.optional(Schema.NullOr(Schema.String)),
    /** What triage labelled it, for a signal with labels. */
    label: Schema.optional(Schema.NullOr(Schema.String)),
}) {}

/** One message in the outbox. */
export class OutboxEntry extends Schema.Class<OutboxEntry>('sedge/protocol/OutboxEntry')({
    id: Schema.String,
    thread: Schema.String,
    kind: Schema.String,
    text: Schema.String,
    status: Schema.String,
    attempts: Schema.Number,
    createdAt: Schema.Number,
    sentAt: Schema.NullOr(Schema.Number),
    error: Schema.NullOr(Schema.String),
    /** The signal or workflow that sent this alert. Local delivery has status "local". */
    alert: Schema.optional(Schema.String),
    /** Display-only event context. The delivered message is still exactly text. */
    alertSummary: Schema.optional(Schema.String),
}) {}

/** A follow-up or schedule an agent set. */
export class TimerInfo extends Schema.Class<TimerInfo>('sedge/protocol/TimerInfo')({
    id: Schema.String,
    thread: Schema.String,
    name: Schema.NullOr(Schema.String),
    kind: Schema.String,
    cron: Schema.NullOr(Schema.String),
    prompt: Schema.String,
    nextRunAt: Schema.Number,
}) {}

/** A finished run: what woke it, how long it took, how it ended, and its tool calls. */
export class RunInfo extends Schema.Class<RunInfo>('sedge/protocol/RunInfo')({
    id: Schema.String,
    thread: Schema.String,
    sources: Schema.Array(Schema.String),
    events: Schema.Number,
    startedAt: Schema.Number,
    finishedAt: Schema.Number,
    ok: Schema.Boolean,
    error: Schema.NullOr(Schema.String),
    tools: Schema.Array(
        Schema.Struct({ name: Schema.String, ms: Schema.Number, error: Schema.Boolean }),
    ),
    /** Tokens the run used, and their cost at the model's listed price (USD). */
    tokens: Schema.optional(Schema.Number),
    cost: Schema.optional(Schema.Number),
    /** Of the input, the tokens read from the provider's prompt cache, and written to it. */
    cacheRead: Schema.optional(Schema.Number),
    cacheWrite: Schema.optional(Schema.Number),
}) {}

/** One line of the daemon's log. */
export class LogEntry extends Schema.Class<LogEntry>('sedge/protocol/LogEntry')({
    t: Schema.Number,
    level: Schema.Literals(['debug', 'info', 'warn', 'error']),
    message: Schema.String,
    from: Schema.String,
}) {}

const Count = Schema.Struct({ name: Schema.String, count: Schema.Number });

/** The daemon's metrics since it started. */
export class StatsInfo extends Schema.Class<StatsInfo>('sedge/protocol/StatsInfo')({
    since: Schema.Number,
    runs: Schema.Number,
    failed: Schema.Number,
    averageSeconds: Schema.NullOr(Schema.Number),
    slowestSeconds: Schema.NullOr(Schema.Number),
    tools: Schema.Array(Count),
    events: Schema.Array(Count),
    deliveries: Schema.Array(Count),
    /** What the agents used today (local time), and the daily limits, when set. */
    today: Schema.optional(
        Schema.Struct({
            tokens: Schema.Number,
            cost: Schema.Number,
            dailyTokens: Schema.NullOr(Schema.Number),
            dailyCost: Schema.NullOr(Schema.Number),
        }),
    ),
}) {}

/** A named value: what it is, when it was set, and by whom (a signal, or `agent:<name>`). */
export class NamedValueInfo extends Schema.Class<NamedValueInfo>('sedge/protocol/NamedValueInfo')({
    name: Schema.String,
    value: Schema.Unknown,
    at: Schema.Number,
    by: Schema.String,
}) {}

/** An installed skill. */
export const SkillInfo = Schema.Struct({
    name: Schema.String,
    description: Schema.String,
    /** `owner/repo/skill` when sedge installed it; none for one put there by hand. */
    source: Schema.optional(Schema.String),
    installedAt: Schema.optional(Schema.Number),
});
export type SkillInfo = typeof SkillInfo.Type;

/** A skill a source offers, before it's installed. */
export const SkillPreview = Schema.Struct({
    name: Schema.String,
    description: Schema.String,
    folder: Schema.String,
    files: Schema.Array(Schema.String),
    /** Its SKILL.md: what the agent will read. */
    text: Schema.String,
    /** Installed already, from anywhere. */
    installed: Schema.Boolean,
});
export type SkillPreview = typeof SkillPreview.Type;

/** A workflow, what's wrong with it, and its runs at a glance. */
export const WorkflowInfo = Schema.Struct({
    name: Schema.String,
    /** The graph, as config.json has it. */
    workflow: Schema.Unknown,
    problems: Schema.Array(Schema.String),
    /** Runs not yet finished, and those waiting for you. */
    running: Schema.Number,
    waitingForYou: Schema.Number,
    lastRun: Schema.optional(
        Schema.Struct({
            at: Schema.Number,
            status: Schema.String,
            error: Schema.optional(Schema.String),
        }),
    ),
});
export type WorkflowInfo = typeof WorkflowInfo.Type;

/** One run of a workflow and its steps. */
export const WorkflowRunInfo = Schema.Struct({
    id: Schema.String,
    status: Schema.String,
    event: Schema.Struct({ text: Schema.String, source: Schema.String }),
    at: Schema.Number,
    finishedAt: Schema.optional(Schema.Number),
    error: Schema.optional(Schema.String),
    /** When it waits for your yes or no: the question. */
    question: Schema.optional(Schema.String),
    steps: Schema.Array(
        Schema.Struct({
            node: Schema.String,
            outcome: Schema.String,
            output: Schema.optional(Schema.String),
            at: Schema.Number,
        }),
    ),
});
export type WorkflowRunInfo = typeof WorkflowRunInfo.Type;

/** An app (see core's apps.ts): its entry as config.json has it, and what's wrong with it. */
export const AppInfo = Schema.Struct({
    name: Schema.String,
    entry: Schema.Unknown,
    records: Schema.Number,
    problems: Schema.Array(Schema.String),
});
export type AppInfo = typeof AppInfo.Type;

/** A record of an app: its id and data. */
export const AppRecordInfo = Schema.Struct({
    id: Schema.String,
    data: Schema.Unknown,
    createdAt: Schema.Number,
    updatedAt: Schema.Number,
});

/** What an app's page shows: its records, and what each of its sources reads now. */
export const AppSnapshotInfo = Schema.Struct({
    records: Schema.Array(AppRecordInfo),
    sources: Schema.Record(
        Schema.String,
        Schema.Struct({
            value: Schema.Unknown,
            at: Schema.Number,
            error: Schema.optional(Schema.String),
        }),
    ),
    /** When its page was last saved: an open page reads it again when this changes. */
    page: Schema.optional(Schema.Number),
});
export type AppSnapshotInfo = typeof AppSnapshotInfo.Type;

/** Sedge asking an open app's page something, through ui-sdk's agent bridge. */
export const PageRequestInfo = Schema.Struct({
    id: Schema.String,
    app: Schema.String,
    op: Schema.Literals(['snapshot', 'query', 'act', 'check']),
    input: Schema.Unknown,
});

export class AgentError extends Schema.TaggedError<AgentError>()('AgentError', {
    message: Schema.String,
}) {}

export class ConnectionError extends Schema.TaggedError<ConnectionError>()('ConnectionError', {
    message: Schema.String,
}) {}

const Options = Schema.Record(Schema.String, Schema.Unknown);

/**
 * A file posted with a message: an image the model sees, or a PDF whose text it reads (and whose
 * pages without text, such as scans, it sees). Its bytes as base64, its type, a name to keep it as.
 */
export const PostFile = Schema.Struct({
    type: Schema.Literals([
        'image/png',
        'image/jpeg',
        'image/gif',
        'image/webp',
        'application/pdf',
    ]),
    data: Schema.String,
    name: Schema.optional(Schema.String),
});
export type PostFile = typeof PostFile.Type;

/** One way to sign in to a model provider: an account or subscription (OAuth), or an API key. */
export const SignInMethod = Schema.Struct({
    type: Schema.Literals(['oauth', 'api_key']),
    /** pi's name for it: "Anthropic (Claude Pro/Max)", "Anthropic API key". */
    name: Schema.String,
    /** What a button for it says, when the provider gives one. */
    label: Schema.optional(Schema.String),
    /** It uses a subscription you pay for rather than per-request billing. */
    subscription: Schema.optional(Schema.Boolean),
});

/** A model provider pi knows, how you can sign in to it, and whether you are. */
/** What new chats start on: `provider/model` and a thinking level, each null when pi has none. */
export const ChatDefaultInfo = Schema.Struct({
    model: Schema.NullOr(Schema.String),
    thinking: Schema.NullOr(Schema.String),
});

export const ModelProvider = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    /** Empty when it takes keys only from the environment. */
    methods: Schema.Array(SignInMethod),
    /** How you're signed in, when you are; `source` says where a key came from (an env var). */
    signedIn: Schema.optional(
        Schema.Struct({
            type: Schema.Literals(['oauth', 'api_key']),
            source: Schema.optional(Schema.String),
        }),
    ),
    models: Schema.Number,
});
export type ModelProvider = typeof ModelProvider.Type;

/** Something a sign-in tells you: news, a page to open, a code to enter elsewhere, progress. */
export const SignInNotice = Schema.Union([
    Schema.Struct({
        type: Schema.Literal('info'),
        message: Schema.String,
        links: Schema.optional(
            Schema.Array(
                Schema.Struct({ url: Schema.String, label: Schema.optional(Schema.String) }),
            ),
        ),
    }),
    Schema.Struct({
        type: Schema.Literal('auth_url'),
        url: Schema.String,
        instructions: Schema.optional(Schema.String),
    }),
    Schema.Struct({
        type: Schema.Literal('device_code'),
        userCode: Schema.String,
        verificationUri: Schema.String,
        openBrowserOnConfirm: Schema.optional(Schema.Boolean),
        copyCodeOnConfirm: Schema.optional(Schema.Boolean),
        intervalSeconds: Schema.optional(Schema.Number),
        expiresInSeconds: Schema.optional(Schema.Number),
    }),
    Schema.Struct({ type: Schema.Literal('progress'), message: Schema.String }),
]);

/** A question a sign-in asks: text, a secret (a key: hide what's typed), a pasted code, a choice. */
export const SignInQuestion = Schema.Union([
    Schema.Struct({
        type: Schema.Literals(['text', 'secret', 'manual_code']),
        message: Schema.String,
        placeholder: Schema.optional(Schema.String),
    }),
    Schema.Struct({
        type: Schema.Literal('select'),
        message: Schema.String,
        options: Schema.Array(
            Schema.Struct({
                id: Schema.String,
                label: Schema.String,
                description: Schema.optional(Schema.String),
            }),
        ),
    }),
]);

/**
 * A step of a model sign-in, as `StartModelSignIn` streams them: something to show, a question to
 * answer with `AnswerModelSignIn` by its id, a question to stop showing (the flow settled it
 * itself, as when the browser came back before a pasted code), and last, signed in.
 */
export const ModelSignInStep = Schema.Union([
    Schema.TaggedStruct('Notice', { notice: SignInNotice }),
    Schema.TaggedStruct('Question', { id: Schema.String, question: SignInQuestion }),
    Schema.TaggedStruct('Withdrawn', { id: Schema.String }),
    Schema.TaggedStruct('SignedIn', {
        type: Schema.Literals(['oauth', 'api_key']),
        source: Schema.optional(Schema.String),
    }),
]);
export type ModelSignInStep = typeof ModelSignInStep.Type;

/**
 * How a model will run on this computer: `good` with room to spare, `tight` when little else fits
 * beside it, `slow` when it has to use the processor or is slower than reading, `no` when it doesn't
 * fit.
 */
export const ModelFit = Schema.Literals(['good', 'tight', 'slow', 'no']);
export type ModelFit = typeof ModelFit.Type;

/** A model sedge downloaded and runs on this computer, as `sedge-local/<id>`. */
export const LocalModelInfo = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    repo: Schema.String,
    quant: Schema.String,
    /** Bytes on disk. */
    size: Schema.Number,
    /** Tokens of context it's run with. */
    context: Schema.Number,
    tools: Schema.Boolean,
    thinking: Schema.Boolean,
    vision: Schema.Boolean,
    /** Tokens a second, measured once after the download. */
    speed: Schema.optional(Schema.Number),
});
export type LocalModelInfo = typeof LocalModelInfo.Type;

export const LocalDownload = Schema.Struct({
    repo: Schema.String,
    quant: Schema.String,
    id: Schema.String,
    name: Schema.String,
    /** `checking`: it's here, and being tried once. `paused` also after sedge restarted. */
    state: Schema.Literals(['downloading', 'checking', 'paused', 'failed']),
    received: Schema.Number,
    total: Schema.Number,
    problem: Schema.optional(Schema.String),
});
export type LocalDownload = typeof LocalDownload.Type;

/** This computer, the models on it and the ones on their way. Sizes are in bytes. */
export const LocalModelsInfo = Schema.Struct({
    machine: Schema.Struct({
        name: Schema.String,
        memory: Schema.Number,
        /** What a model can use at full speed: the graphics card's, or its share of a Mac's. */
        fast: Schema.Number,
        graphics: Schema.Boolean,
        mlx: Schema.optional(Schema.Boolean),
    }),
    /** Free on the disk the models go to. */
    free: Schema.Number,
    /** What the first download brings besides the model: llama.cpp, which runs them. */
    extra: Schema.Number,
    models: Schema.Array(LocalModelInfo),
    downloads: Schema.Array(LocalDownload),
});
export type LocalModelsInfo = typeof LocalModelsInfo.Type;

/** A model on Hugging Face that can be downloaded, and how it would do here. */
export const LocalModelHit = Schema.Struct({
    format: Schema.optional(Schema.Literals(['gguf', 'mlx'])),
    repo: Schema.String,
    name: Schema.String,
    /** Who put it up. */
    by: Schema.String,
    /** Billions of parameters. */
    params: Schema.Number,
    context: Schema.Number,
    downloads: Schema.Number,
    /** Without them it can talk, but not do anything. */
    tools: Schema.Boolean,
    thinking: Schema.Boolean,
    vision: Schema.Boolean,
    /** It comes in several sizes; smaller ones know a little less. `size` is the whole download. */
    choices: Schema.Array(
        Schema.Struct({
            quant: Schema.String,
            size: Schema.Number,
            fit: ModelFit,
            /** Tokens a second, estimated from this computer's memory. */
            speed: Schema.Number,
        }),
    ),
    /** The size to take unless you know better. */
    best: Schema.String,
});
export type LocalModelHit = typeof LocalModelHit.Type;

/** A server that speaks OpenAI's API, which you added: a provider of its own, by `id`. */
export const EndpointInfo = Schema.Struct({
    id: Schema.String,
    name: Schema.String,
    url: Schema.String,
    /** Whether it was added with a key (which is never told). */
    key: Schema.Boolean,
    /** Azure, with your Microsoft account (the Azure CLI's) instead of a key. */
    microsoft: Schema.optional(Schema.Boolean),
    models: Schema.Array(Schema.String),
});
export type EndpointInfo = typeof EndpointInfo.Type;

export class SedgeRpcs extends RpcGroup.make(
    Rpc.make('Hello', { success: DaemonInfo }),
    Rpc.make('Status', { success: DaemonStatus }),
    Rpc.make('Prompt', {
        /** `agent` hands the task to that agent's conversation instead of the folder's own. */
        payload: { text: Schema.String, cwd: Schema.String, agent: Schema.optional(Schema.String) },
        success: AgentEvent,
        error: AgentRunError,
        stream: true,
    }),
    Rpc.make('Abort'),
    /** Every background run as it finishes, for the TUI's notifications. */
    Rpc.make('Watch', { success: Completion, stream: true }),
    /**
     * Notices as they happen, after the recent ones it kept (since `since`, a `createdAt`, or from
     * the last 10 minutes), so a reconnect loses none. While a `desktop` stream is open, the daemon
     * leaves pop-ups to it (with `notifications.system` on `auto`).
     */
    Rpc.make('WatchNotices', {
        payload: { surface: NoticeSurface, since: Schema.optional(Schema.Number) },
        success: Notice,
        stream: true,
    }),
    Rpc.make('Agents', { success: Schema.Array(AgentInfo) }),
    /**
     * Creates or changes an agent; `connections` are given to it. Its own settings: a value sets
     * one, `null` clears it (sedge's applies), leaving it out keeps what's set. Models must be ones
     * you're logged in to.
     */
    Rpc.make('SaveAgent', {
        payload: {
            name: Schema.String,
            purpose: Schema.String,
            connections: Schema.NullOr(Schema.Array(Schema.String)),
            ...agentSettings,
        },
        success: AgentInfo,
        error: AgentError,
    }),
    Rpc.make('RemoveAgent', { payload: { name: Schema.String }, error: AgentError }),
    /**
     * An agent's memory files (`main`, or another agent's by name), paths relative to its folder,
     * `MEMORY.md` first. The others are for reading and editing them; a path can't leave the folder.
     */
    Rpc.make('MemoryFiles', {
        payload: { agent: Schema.String },
        success: Schema.Array(
            Schema.Struct({ path: Schema.String, size: Schema.Number, modified: Schema.Number }),
        ),
        error: AgentError,
    }),
    Rpc.make('ReadMemory', {
        payload: { agent: Schema.String, path: Schema.String },
        success: Schema.String,
        error: AgentError,
    }),
    /** Creates or replaces a memory file; a new one gets a link in `MEMORY.md`. */
    Rpc.make('WriteMemory', {
        payload: { agent: Schema.String, path: Schema.String, content: Schema.String },
        success: Schema.Struct({ created: Schema.Boolean }),
        error: AgentError,
    }),
    /** Renames (or moves) a memory file, and its links in `MEMORY.md`. */
    Rpc.make('RenameMemory', {
        payload: { agent: Schema.String, from: Schema.String, to: Schema.String },
        error: AgentError,
    }),
    /** Deletes a memory file, and the lines of `MEMORY.md` that link to it. */
    Rpc.make('DeleteMemory', {
        payload: { agent: Schema.String, path: Schema.String },
        error: AgentError,
    }),
    /** Tool calls waiting for your answer, oldest first. */
    Rpc.make('Approvals', { success: Schema.Array(ApprovalEntry) }),
    /**
     * The tool calls waiting for your answer, at once and again whenever one is held or answered,
     * for as long as the stream is open. While an app has it open, the daemon holds risky calls
     * for the app to answer even when no channel is connected.
     */
    Rpc.make('WatchApprovals', { success: Schema.Array(ApprovalEntry), stream: true }),
    /**
     * Answers a held tool call, as a channel's Approve and Deny buttons do: approved, the agent
     * makes exactly that call again and it goes through once; denied, it finds another way.
     * Fails when the request was already answered or doesn't exist.
     */
    Rpc.make('Decide', {
        payload: {
            id: Schema.String,
            approve: Schema.Boolean,
            /** The secrets the request `needs`, by name, as the user typed them. */
            secrets: Schema.optional(Schema.Record(Schema.String, Schema.String)),
        },
        error: AgentError,
    }),
    /** The latest events, newest first: one agent's (by name), or all. */
    Rpc.make('Inbox', {
        payload: { agent: Schema.NullOr(Schema.String), limit: Schema.Number },
        success: Schema.Array(InboxEntry),
    }),
    Rpc.make('Outbox', {
        payload: { agent: Schema.NullOr(Schema.String), limit: Schema.Number },
        success: Schema.Array(OutboxEntry),
    }),
    Rpc.make('Timers', {
        payload: { agent: Schema.NullOr(Schema.String) },
        success: Schema.Array(TimerInfo),
    }),
    /** Finished runs, newest first: one agent's (by name), or all. */
    Rpc.make('Runs', {
        payload: { agent: Schema.NullOr(Schema.String), limit: Schema.Number },
        success: Schema.Array(RunInfo),
    }),
    /** The daemon's log, newest first, at `level` and above. */
    Rpc.make('Logs', {
        payload: {
            level: Schema.NullOr(Schema.Literals(['debug', 'info', 'warn', 'error'])),
            limit: Schema.Number,
        },
        success: Schema.Array(LogEntry),
    }),
    Rpc.make('Stats', { success: StatsInfo }),
    /** The models you're logged in to, and which the daemon, each agent and each connection use. */
    Rpc.make('Models', {
        success: Schema.Struct({
            available: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
            daemon: Schema.NullOr(Schema.String),
            agents: Schema.Record(Schema.String, Schema.String),
            connections: Schema.Record(Schema.String, Schema.String),
            /** Decision models: they judge tool calls (auto mode) and triage, never chat. */
            decision: Schema.optional(
                Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
            ),
            /** The model that judges in auto mode, as set (`judgeModel`). */
            judge: Schema.optional(Schema.NullOr(Schema.String)),
        }),
        error: AgentError,
    }),
    /**
     * Auto mode, for a chat you're in: may this call run? `allow`, `deny` (with why), or `ask` the user.
     * The judge is `judgeModel`, a chat or a decision model; what it costs counts against the limits.
     */
    Rpc.make('JudgeCall', {
        payload: {
            tool: Schema.String,
            call: Schema.String,
            task: Schema.optional(Schema.String),
            cwd: Schema.optional(Schema.String),
        },
        success: Schema.Struct({
            verdict: Schema.Literals(['allow', 'deny', 'ask']),
            reason: Schema.String,
            model: Schema.optional(Schema.String),
        }),
        error: AgentError,
    }),
    /**
     * What new chats start on (the desktop app's and the terminal's): pi's default model, as
     * `provider/model`, and thinking level. Apart from sedge's default model, which is the daemon's.
     */
    Rpc.make('ChatDefault', { success: ChatDefaultInfo, error: AgentError }),
    /** Changes what new chats start on: the model, the thinking level or both. */
    Rpc.make('SetChatDefault', {
        payload: {
            model: Schema.optional(Schema.String),
            thinking: Schema.optional(Schema.String),
        },
        success: ChatDefaultInfo,
        error: AgentError,
    }),
    /**
     * Sets the model (`provider/model`, or null for the default) for the daemon, one agent or one
     * connection. It applies from the next run.
     */
    Rpc.make('SetModel', {
        payload: {
            agent: Schema.NullOr(Schema.String),
            connection: Schema.NullOr(Schema.String),
            model: Schema.NullOr(Schema.String),
        },
        error: AgentError,
    }),
    /** Named values (`mode = away`) that signals' conditions read as `state.<name>`. */
    Rpc.make('State', { success: Schema.Array(NamedValueInfo) }),
    /** Sets a named value, as you (`by: you`); `null` forgets it. Signals' conditions read it at once. */
    Rpc.make('SetNamedValue', {
        payload: { name: Schema.String, value: Schema.Unknown },
        error: AgentError,
    }),
    Rpc.make('Connections', { success: Schema.Array(ConnectionInfo) }),
    Rpc.make('Kinds', { success: Schema.Array(KindInfo) }),
    /**
     * The MCP servers the daemon connected from mcp.json, by name, and how each is doing: for the
     * `mcp` signal and kinds that use `kit.mcp`.
     */
    Rpc.make('McpServers', {
        success: Schema.Array(Schema.Struct({ name: Schema.String, status: Schema.String })),
        error: AgentError,
    }),
    /**
     * Your workflows: each one's graph (as config.json has it; see core's workflow-graph.ts), what's
     * wrong with it, and how its runs are going.
     */
    Rpc.make('Workflows', { success: Schema.Array(WorkflowInfo), error: AgentError }),
    /** Creates or replaces a workflow; refused, with why, when its graph has problems. */
    Rpc.make('SaveWorkflow', {
        payload: { name: Schema.String, workflow: Schema.Unknown },
        success: WorkflowInfo,
        error: AgentError,
    }),
    /** The workflows installed packages offer (`defineWorkflow`): what each asks for. */
    Rpc.make('WorkflowTemplates', {
        success: Schema.Array(
            Schema.Struct({
                name: Schema.String,
                summary: Schema.String,
                origin: Schema.String,
                fields: Schema.Array(FieldInfo),
            }),
        ),
        error: AgentError,
    }),
    /**
     * A package's workflow built from your settings, checked but not saved: its graph and what's
     * wrong with it. SaveWorkflow saves it.
     */
    Rpc.make('BuildWorkflow', {
        payload: { template: Schema.String, settings: Options },
        success: Schema.Struct({ workflow: Schema.Unknown, problems: Schema.Array(Schema.String) }),
        error: AgentError,
    }),
    /** Removes a workflow and stops its unfinished runs. */
    Rpc.make('RemoveWorkflow', { payload: { name: Schema.String }, error: AgentError }),
    /** Starts runs by hand, at each of its starts, with `text` as the event. */
    Rpc.make('RunWorkflow', {
        payload: {
            name: Schema.String,
            text: Schema.optional(Schema.String),
            /** The event's fields, for a test run (what a signal's event would carry). */
            details: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
        },
        success: Schema.Array(Schema.String),
        error: AgentError,
    }),
    /**
     * An event to test a workflow with, written by a model from its outline, its signal and the
     * events that signal sent lately: the text, and the fields it carries.
     */
    Rpc.make('SampleWorkflowEvent', {
        payload: { name: Schema.String },
        success: Schema.Struct({
            text: Schema.String,
            details: Schema.Record(Schema.String, Schema.Unknown),
            model: Schema.String,
        }),
        error: AgentError,
    }),
    /** A workflow's latest runs, newest first, with what each step did. */
    Rpc.make('WorkflowRuns', {
        payload: { name: Schema.String, limit: Schema.optional(Schema.Number) },
        success: Schema.Array(WorkflowRunInfo),
        error: AgentError,
    }),
    /** Your yes or no to a run's Ask me; false when it isn't waiting for one. */
    Rpc.make('AnswerWorkflow', {
        payload: { run: Schema.String, yes: Schema.Boolean },
        success: Schema.Boolean,
        error: AgentError,
    }),
    /** Your apps: each one's entry, how many records it keeps, what's wrong with it. */
    Rpc.make('Apps', { success: Schema.Array(AppInfo), error: AgentError }),
    /** An app's entry and its page. */
    Rpc.make('App', {
        payload: { name: Schema.String },
        success: Schema.Struct({
            entry: Schema.Unknown,
            html: Schema.String,
            /** An app made of files (React and the app SDK): its files, by path in its src. */
            files: Schema.optional(Schema.Record(Schema.String, Schema.String)),
        }),
        error: AgentError,
    }),
    /**
     * Creates or replaces an app: its entry and its page, or its files (React and the app SDK),
     * which are built into its page; refused, with why, when wrong or when they don't build.
     */
    Rpc.make('SaveApp', {
        payload: {
            name: Schema.String,
            entry: Schema.Unknown,
            html: Schema.String,
            files: Schema.optional(Schema.Record(Schema.String, Schema.String)),
        },
        success: AppInfo,
        error: AgentError,
    }),
    /** An app's versions, newest first: when, by whom, and what changed, for its History. */
    Rpc.make('AppVersions', {
        payload: { name: Schema.String },
        success: Schema.Array(
            Schema.Struct({
                at: Schema.Number,
                by: Schema.String,
                note: Schema.String,
                title: Schema.String,
                kind: Schema.Literals(['files', 'page']),
            }),
        ),
        error: AgentError,
    }),
    /** Goes back to one of an app's versions: saved again as its newest, by you. */
    Rpc.make('RevertApp', {
        payload: { name: Schema.String, at: Schema.Number },
        success: AppInfo,
        error: AgentError,
    }),
    /** Builds an app's files without keeping anything: what fails, so it's fixed before anyone is asked. */
    Rpc.make('BuildApp', {
        payload: { files: Schema.Record(Schema.String, Schema.String) },
        success: Schema.Struct({ errors: Schema.Array(Schema.String) }),
        error: AgentError,
    }),
    /** Removes an app with its page and records, and takes it off every dashboard. */
    Rpc.make('RemoveApp', { payload: { name: Schema.String }, error: AgentError }),
    /** An app's records and what its sources read: now, and on every change while it's open. */
    Rpc.make('WatchApp', {
        payload: { name: Schema.String },
        success: AppSnapshotInfo,
        error: AgentError,
        stream: true,
    }),
    /** An app's page asking through the bridge (`sedge.*`), checked against what it may do. */
    Rpc.make('AppCall', {
        payload: { app: Schema.String, method: Schema.String, args: Schema.Unknown },
        success: Schema.Unknown,
        error: AgentError,
    }),
    /** Sedge's requests to open apps' pages (the desktop app answers them with AnswerPage). */
    Rpc.make('WatchPages', { success: PageRequestInfo, stream: true }),
    Rpc.make('AnswerPage', {
        payload: {
            id: Schema.String,
            value: Schema.optional(Schema.Unknown),
            error: Schema.optional(Schema.String),
            /** This viewer doesn't have the app open: another viewer may answer. */
            missing: Schema.optional(Schema.Boolean),
        },
        success: Schema.Boolean,
    }),
    /** Writes a record into an app as sedge: through the outbox, so it isn't an event of the app. */
    Rpc.make('WriteApp', {
        payload: {
            app: Schema.String,
            id: Schema.optional(Schema.String),
            data: Schema.Record(Schema.String, Schema.Unknown),
            merge: Schema.optional(Schema.Boolean),
        },
        error: AgentError,
    }),
    /** Asks an open app's page through ui-sdk's agent bridge (the desktop app passes it on). */
    Rpc.make('AskPage', {
        payload: {
            app: Schema.String,
            op: Schema.Literals(['snapshot', 'query', 'act', 'check']),
            input: Schema.Unknown,
        },
        success: Schema.Unknown,
        error: AgentError,
    }),
    /** The MCP servers in pi's mcp.json, as written. */
    Rpc.make('McpConfig', {
        success: Schema.Struct({
            file: Schema.String,
            servers: Schema.Record(Schema.String, Schema.Unknown),
        }),
        error: AgentError,
    }),
    /**
     * Adds an MCP server to mcp.json, its secrets to the keychain, and connects the daemon's
     * servers again; how the server is doing. The client asked the user first.
     */
    Rpc.make('AddMcpServer', {
        payload: {
            name: Schema.String,
            server: Schema.Unknown,
            secrets: Schema.Record(Schema.String, Schema.String),
        },
        success: Schema.String,
        error: AgentError,
    }),
    Rpc.make('RemoveMcpServer', { payload: { name: Schema.String }, error: AgentError }),
    /**
     * Replaces a server's entry in mcp.json as the user edited it (a `url` or a `command`), and
     * connects the daemon's servers again; how the server is doing.
     */
    Rpc.make('SaveMcpServer', {
        payload: { name: Schema.String, server: Schema.Unknown },
        success: Schema.String,
        error: AgentError,
    }),
    /**
     * Gets a remote server ready to sign in to (`pi mcp login`, which the client runs): one whose
     * authorization server takes only Client ID Metadata Documents is set to use one. True when
     * its entry changed.
     */
    Rpc.make('PrepareMcpSignIn', {
        payload: { name: Schema.String },
        success: Schema.Boolean,
        error: AgentError,
    }),
    /**
     * One agent-browser command in sedge's browser session (`open example.com`, `snapshot -i`,
     * `click @e2`): what it said. The first one fetches what the browser needs.
     */
    Rpc.make('Browser', {
        payload: { args: Schema.Array(Schema.String) },
        success: Schema.Struct({ ok: Schema.Boolean, output: Schema.String }),
        error: AgentError,
    }),
    /** Whether sedge's browser is there and up, and the port its screen streams on (the Browser pane). */
    Rpc.make('BrowserStatus', {
        success: Schema.Struct({
            installed: Schema.Boolean,
            connected: Schema.Boolean,
            port: Schema.optional(Schema.Number),
        }),
    }),
    /** Dashboards by name: their apps on a grid. */
    Rpc.make('Dashboards', {
        success: Schema.Record(Schema.String, Schema.Unknown),
        error: AgentError,
    }),
    Rpc.make('SaveDashboard', {
        payload: { name: Schema.String, dashboard: Schema.Unknown },
        error: AgentError,
    }),
    Rpc.make('RemoveDashboard', { payload: { name: Schema.String }, error: AgentError }),
    /** The skills installed (pi's skills folder): name, what it's for, where it came from. */
    Rpc.make('Skills', { success: Schema.Array(SkillInfo), error: AgentError }),
    /** Skills on skills.sh for some words, as it ranks them. */
    Rpc.make('SearchSkills', {
        payload: { query: Schema.String },
        success: Schema.Array(
            Schema.Struct({
                id: Schema.String,
                source: Schema.String,
                skill: Schema.String,
                name: Schema.String,
                installs: Schema.Number,
            }),
        ),
        error: AgentError,
    }),
    /**
     * What a source would install, fetched but not installed: each skill's name, description,
     * files and SKILL.md, to read before saying yes.
     */
    Rpc.make('PreviewSkills', {
        payload: { source: Schema.String },
        success: Schema.Array(SkillPreview),
        error: AgentError,
    }),
    /** Installs a source's skills (`skills` names some of them); the names installed. */
    Rpc.make('InstallSkills', {
        payload: { source: Schema.String, skills: Schema.optional(Schema.Array(Schema.String)) },
        success: Schema.Array(Schema.String),
        error: AgentError,
    }),
    /** Removes an installed skill. */
    Rpc.make('RemoveSkill', { payload: { name: Schema.String }, error: AgentError }),
    /** Installs skills again from where they came from, when it changed: the names updated. */
    Rpc.make('UpdateSkills', {
        payload: { name: Schema.optional(Schema.String) },
        success: Schema.Array(Schema.String),
        error: AgentError,
    }),
    /** The tools an MCP server offers. */
    Rpc.make('McpTools', {
        payload: { server: Schema.String },
        success: Schema.Array(Schema.Struct({ name: Schema.String, description: Schema.String })),
        error: AgentError,
    }),
    /** Checks settings against a kind without connecting anything: a problem, or null. */
    Rpc.make('CheckSettings', {
        payload: { kind: Schema.String, settings: Options },
        success: Schema.NullOr(Schema.String),
        error: ConnectionError,
    }),
    /**
     * Connects a channel or signal. Secrets go to the OS keychain; the config only names them. A
     * channel answers with an invite link that pairs whoever opens it.
     */
    Rpc.make('Connect', {
        payload: {
            name: Schema.String,
            kind: Schema.String,
            settings: Options,
            secrets: Schema.Record(Schema.String, Schema.String),
            instruction: Schema.NullOr(Schema.String),
            match: Schema.optional(Schema.String),
            ignore: Schema.optional(Schema.String),
            batch: Schema.optional(Schema.String),
            when: Schema.optional(Schema.String),
            throttle: Schema.optional(Schema.String),
            debounce: Schema.optional(Schema.String),
            keep: Schema.optional(Schema.Literals(['last', 'all'])),
            per: Schema.optional(Schema.String),
            changes: Schema.optional(Schema.String),
            triage: Schema.optional(Schema.Boolean),
            labels: Schema.optional(Schema.Array(Schema.String)),
            wakeOn: Schema.optional(Schema.Array(Schema.String)),
            remember: Schema.optional(Schema.String),
            once: Schema.optional(Schema.Boolean),
            until: Schema.optional(Schema.String),
            thread: Schema.optional(Schema.Literals(['own', 'each'])),
            reaction: Schema.optional(Reaction),
            /** The agent what it brings goes to; `main` when left out. */
            agent: Schema.optional(Schema.String),
        },
        success: Schema.Struct({ invite: Schema.NullOr(Schema.String) }),
        error: ConnectionError,
    }),
    /**
     * Changes what a signal does when it fires: its instruction, `match`, `ignore` and `when`
     * filters, `throttle` and `batch` windows, and `triage`. A field left out stays as it is; `null` clears it.
     */
    Rpc.make('UpdateSignal', {
        payload: {
            name: Schema.String,
            instruction: Schema.optional(Schema.NullOr(Schema.String)),
            match: Schema.optional(Schema.NullOr(Schema.String)),
            ignore: Schema.optional(Schema.NullOr(Schema.String)),
            batch: Schema.optional(Schema.NullOr(Schema.String)),
            when: Schema.optional(Schema.NullOr(Schema.String)),
            throttle: Schema.optional(Schema.NullOr(Schema.String)),
            debounce: Schema.optional(Schema.NullOr(Schema.String)),
            keep: Schema.optional(Schema.NullOr(Schema.Literals(['last', 'all']))),
            per: Schema.optional(Schema.NullOr(Schema.String)),
            changes: Schema.optional(Schema.NullOr(Schema.String)),
            triage: Schema.optional(Schema.NullOr(Schema.Boolean)),
            labels: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
            wakeOn: Schema.optional(Schema.NullOr(Schema.Array(Schema.String))),
            remember: Schema.optional(Schema.NullOr(Schema.String)),
            once: Schema.optional(Schema.NullOr(Schema.Boolean)),
            until: Schema.optional(Schema.NullOr(Schema.String)),
            thread: Schema.optional(Schema.NullOr(Schema.Literals(['own', 'each']))),
            reaction: Schema.optional(Schema.NullOr(Reaction)),
            enabled: Schema.optional(Schema.NullOr(Schema.Boolean)),
            /** Gives it to another agent; `null` (or `main`) gives it back to main. */
            agent: Schema.optional(Schema.NullOr(Schema.String)),
        },
        error: ConnectionError,
    }),
    /** What became of a signal's last events, newest first: why it woke, or didn't. */
    Rpc.make('SignalEvents', {
        payload: { name: Schema.String },
        success: Schema.Array(SignalVerdict),
        error: ConnectionError,
    }),
    /** What a signal would do with an event, step by step, without doing it. */
    Rpc.make('TestSignal', {
        payload: {
            name: Schema.String,
            text: Schema.String,
            details: Schema.optional(Schema.Unknown),
        },
        success: Schema.Array(Schema.String),
        error: ConnectionError,
    }),
    /** Hands a signal an event as if it had reported it; its filters and windows apply. */
    Rpc.make('Emit', {
        payload: {
            name: Schema.String,
            text: Schema.String,
            details: Schema.optional(Schema.Unknown),
        },
        error: ConnectionError,
    }),
    Rpc.make('Disconnect', { payload: { name: Schema.String }, error: ConnectionError }),
    /** A fresh one-time invite link for a channel (to pair another account, or re-pair). */
    Rpc.make('Invite', {
        payload: { name: Schema.String },
        success: Schema.String,
        error: ConnectionError,
    }),
    /** Registers a channel or signal module (bundled code), after the user reviewed it. */
    Rpc.make('AddKind', {
        payload: { name: Schema.String, code: Schema.String },
        success: KindInfo,
        error: ConnectionError,
    }),
    /** Picks up packages installed since the daemon started (`sedge install`). */
    Rpc.make('ReloadKinds'),
    /**
     * Whether a round of work reached a goal (the TUI's `/goal`): one cheap model call, the same
     * judge the daemon's goals use.
     */
    Rpc.make('JudgeGoal', {
        payload: { goal: Schema.String, answer: Schema.String },
        success: Schema.Struct({
            verdict: Schema.Literals(['met', 'blocked', 'continue']),
            reason: Schema.String,
        }),
    }),
    /**
     * The config (`~/.sedge/config.json`; it names secrets but never holds them), the settings an
     * app may change with `UpdateConfig`, and the ones that apply only after a restart.
     */
    Rpc.make('ReadConfig', {
        success: Schema.Struct({
            config: Schema.Unknown,
            editable: Schema.Array(Schema.String),
            onRestart: Schema.Array(Schema.String),
        }),
        error: AgentError,
    }),
    /**
     * Changes settings, as a JSON Merge Patch (objects merge, `null` removes a setting). The result
     * must fit the config, models must be ones you're logged in to, and connections, agents and
     * accounts go through their own requests. Says which changes apply after a restart.
     */
    Rpc.make('UpdateConfig', {
        payload: { changes: Schema.Record(Schema.String, Schema.Unknown) },
        success: Schema.Struct({ restart: Schema.Array(Schema.String) }),
        error: AgentError,
    }),
    /** Write a guide for an installed extension. null keeps the local guide. */
    Rpc.make('PlanExtensionSetup', {
        payload: ExtensionBrief,
        success: Schema.NullOr(ExtensionPlan),
    }),
    /** A few-word title for a chat that starts with `text`, from the small `titleModel`. */
    Rpc.make('ChatTitle', {
        payload: { text: Schema.String },
        success: Schema.Struct({ title: Schema.String }),
    }),
    /**
     * Posts the user's message into any of the daemon's conversations: an agent's, a signal's own,
     * a subagent's. It goes through the inbox like a message from a channel, and the reply goes
     * where that conversation's replies go. Files (up to 20: PNG, JPEG, GIF or WebP images of up
     * to 20 MB, PDFs of up to 50 MB) are kept in the workspace's `received` folder: the model sees
     * the images, resized to fit, and reads a PDF's text with the message.
     */
    Rpc.make('Post', {
        payload: {
            thread: Schema.String,
            text: Schema.String,
            files: Schema.optional(Schema.Array(PostFile)),
        },
        success: Schema.Struct({ id: Schema.String }),
        error: AgentError,
    }),
    /** The model providers pi knows (as its `/login` lists them), how to sign in, and whether you are. */
    Rpc.make('ModelProviders', { success: Schema.Array(ModelProvider), error: AgentError }),
    /**
     * Signs in to a model provider through pi, as the TUI's `/login` does, so both share one set of
     * logins. Streams the steps to show and ends with `SignedIn`, or fails with why. Closing the
     * stream cancels the sign-in.
     */
    Rpc.make('StartModelSignIn', {
        payload: { provider: Schema.String, method: Schema.Literals(['oauth', 'api_key']) },
        success: ModelSignInStep,
        error: AgentError,
        stream: true,
    }),
    /** Answers a sign-in's question by its id, or declines it (which ends that sign-in). */
    Rpc.make('AnswerModelSignIn', {
        payload: {
            id: Schema.String,
            value: Schema.optional(Schema.String),
            cancel: Schema.optional(Schema.Boolean),
        },
        error: AgentError,
    }),
    /** Forgets your stored login or key for a provider; one from the environment stays. */
    Rpc.make('SignOutModel', { payload: { provider: Schema.String }, error: AgentError }),
    /** The models on this computer and the downloads under way; ask again to follow those. */
    Rpc.make('LocalModels', { success: LocalModelsInfo, error: AgentError }),
    /** Models to download: found by name or address, or suggested for this computer without one. */
    Rpc.make('SearchLocalModels', {
        payload: { query: Schema.optional(Schema.String) },
        success: Schema.Array(LocalModelHit),
        error: AgentError,
    }),
    /** Browse further, including results outside the first-run recommendations. */
    Rpc.make('BrowseLocalModels', {
        payload: {
            query: Schema.String,
            format: Schema.Literals(['gguf', 'mlx']),
            cursor: Schema.optional(Schema.String),
        },
        success: Schema.Struct({
            hits: Schema.Array(LocalModelHit),
            next: Schema.optional(Schema.String),
        }),
        error: AgentError,
    }),
    /** Starts downloading a model; it's used from `LocalModels` once it's there and runs. */
    Rpc.make('DownloadLocalModel', {
        payload: { repo: Schema.String, quant: Schema.String },
        success: Schema.Struct({ id: Schema.String }),
        error: AgentError,
    }),
    /** Pauses a download, or goes on with one that was paused or failed. */
    Rpc.make('PauseLocalModel', {
        payload: { id: Schema.String, resume: Schema.optional(Schema.Boolean) },
        error: AgentError,
    }),
    /** Deletes a model from the disk, or cancels its download. */
    Rpc.make('RemoveLocalModel', { payload: { id: Schema.String }, error: AgentError }),
    /** The OpenAI-compatible servers you added. */
    Rpc.make('Endpoints', { success: Schema.Array(EndpointInfo) }),
    /** Model servers running on this computer that aren't added: Ollama, LM Studio, llama.cpp and such. */
    Rpc.make('FindServers', {
        success: Schema.Array(
            Schema.Struct({
                name: Schema.String,
                url: Schema.String,
                models: Schema.Number,
                /** It answers only with a key. */
                locked: Schema.Boolean,
            }),
        ),
    }),
    /**
     * Adds one, or changes the one of that name: asks it for its models with the key, and keeps the key
     * where your other model keys are. Azure without a key uses your Microsoft account, through the Azure
     * CLI. `models` names the ones to use, when it lists none or too many.
     */
    Rpc.make('AddEndpoint', {
        payload: {
            name: Schema.String,
            url: Schema.String,
            key: Schema.optional(Schema.String),
            models: Schema.optional(Schema.Array(Schema.String)),
        },
        success: EndpointInfo,
        error: AgentError,
    }),
    /** Removes one, and its key. */
    Rpc.make('RemoveEndpoint', { payload: { id: Schema.String }, error: AgentError }),
    /** The accounts signed in to, and what uses each. */
    /** The same registered service accounts are available before a connector is installed. */
    Rpc.make('AccountProviders', { success: Schema.Array(ProviderInfo) }),
    Rpc.make('Accounts', { success: Schema.Array(AccountInfo), error: ConnectionError }),
    /**
     * Starts signing in to an account in the browser. GitHub's device flow also gives the
     * user a short code to type there. The private device credential stays with the daemon.
     */
    Rpc.make('StartSignIn', {
        payload: {
            name: Schema.String,
            provider: ProviderInfo,
            useGoogleExchange: Schema.optional(GoogleExchange),
            clientId: Schema.optional(Schema.String),
            clientSecret: Schema.optional(Schema.String),
            /** The kinds it's for, kept with the account to say what it's for. */
            for: Schema.optional(Schema.Array(Schema.String)),
        },
        success: Schema.Struct({
            id: Schema.String,
            url: Schema.String,
            userCode: Schema.optional(Schema.String),
        }),
        error: ConnectionError,
    }),
    Rpc.make('CancelSignIn', { payload: { id: Schema.String } }),
    /** Waits until the browser comes back from a sign-in, and keeps the account. */
    Rpc.make('FinishSignIn', {
        payload: { id: Schema.String },
        success: AccountInfo,
        error: ConnectionError,
    }),
    /** Forgets an account and its tokens. Refused while a connection uses it. */
    Rpc.make('SignOut', { payload: { name: Schema.String }, error: ConnectionError }),
    Rpc.make('CheckUpdate', { payload: { apply: Schema.Boolean }, success: UpdateInfo }),
    /** Stops the daemon once the current run finishes; `restart` re-launches the current binary. */
    Rpc.make('Shutdown', { payload: { restart: Schema.Boolean } }),
) {}

/**
 * The method list detects added and removed RPCs. Bump the revision for incompatible schema
 * changes, including new enum values older decoders reject (v2 adds shared Google sign-in).
 * Dev builds all report version `0.0.0-dev`, so the
 * client also compares this to catch a daemon left running from older source.
 */
export const PROTOCOL = '2:' + [...SedgeRpcs.requests.keys()].sort().join(',');
