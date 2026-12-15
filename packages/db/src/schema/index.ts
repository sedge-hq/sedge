import { sql } from 'drizzle-orm';
import {
    index,
    integer,
    sqliteTable,
    text,
    uniqueIndex,
    primaryKey,
} from 'drizzle-orm/sqlite-core';

const createdAt = integer('created_at', { mode: 'number' })
    .notNull()
    .default(sql`(unixepoch('subsec') * 1000)`);

/**
 * The event inbox. Every source (the CLI, timers, Telegram, approval answers) appends a row here
 * instead of calling the agent, and one worker drains it. A crash loses nothing: unfinished rows go
 * back to `pending` on start.
 *
 * `thread` is the conversation an event belongs to (`telegram:<chat>`, `cli:<cwd>`). Events for one
 * thread resume that thread's session and are batched into a single run. `externalId` is the
 * source's own id (a Telegram update id), unique per source, so a redelivered event is dropped.
 */
export const inbox = sqliteTable(
    'inbox',
    {
        id: text('id').primaryKey(),
        source: text('source').notNull(),
        externalId: text('external_id'),
        thread: text('thread').notNull(),
        prompt: text('prompt').notNull(),
        cwd: text('cwd').notNull(),
        status: text('status', { enum: ['pending', 'running', 'done', 'failed'] })
            .notNull()
            .default('pending'),
        result: text('result'),
        error: text('error'),
        createdAt,
        startedAt: integer('started_at', { mode: 'number' }),
        finishedAt: integer('finished_at', { mode: 'number' }),
        /** Not handed to the agent before this time, so events of a batching signal go together. */
        holdUntil: integer('hold_until', { mode: 'number' }),
        /** From outside: a signal's event, or something a run woken by one passed on. */
        untrusted: integer('untrusted', { mode: 'boolean' }).notNull().default(false),
        /** What triage labelled it, for a signal with `labels`. */
        label: text('label'),
        /** Images that came with it (kept on disk), which the agent sees alongside the prompt. */
        images: text('images', { mode: 'json' }).$type<
            ReadonlyArray<{ readonly path: string; readonly type: string }>
        >(),
    },
    (table) => [
        index('inbox_status_created_idx').on(table.status, table.createdAt),
        uniqueIndex('inbox_source_external_idx').on(table.source, table.externalId),
    ],
);

/**
 * Timers wake the agent without anyone asking. A `followup` is a one-off deadline the agent sets
 * for itself and is `done` once it fires; a `schedule` recurs on its `cron` and only moves its
 * `nextRunAt` forward. Firing a timer appends an event to the inbox for its thread.
 */
export const timers = sqliteTable(
    'timers',
    {
        id: text('id').primaryKey(),
        /** `startup` fires each time the daemon starts; its `nextRunAt` isn't used. */
        kind: text('kind', { enum: ['followup', 'schedule', 'startup'] }).notNull(),
        thread: text('thread').notNull(),
        name: text('name'),
        cron: text('cron'),
        prompt: text('prompt').notNull(),
        cwd: text('cwd').notNull(),
        /** Set by a run woken by outside content: its firing is outside content too. */
        untrusted: integer('untrusted', { mode: 'boolean' }).notNull().default(false),
        status: text('status', { enum: ['active', 'done', 'cancelled'] })
            .notNull()
            .default('active'),
        nextRunAt: integer('next_run_at', { mode: 'number' }).notNull(),
        lastRunAt: integer('last_run_at', { mode: 'number' }),
        /** A schedule's end: it fires no more after this time, and is then done. */
        until: integer('until', { mode: 'number' }),
        createdAt,
    },
    (table) => [index('timers_due_idx').on(table.status, table.nextRunAt)],
);

/**
 * What the agent decided to tell the user, waiting for the dispatcher. Delivery is retried with
 * backoff, and the agent's recent messages per thread are what it reads back to avoid repeating
 * itself. `kind: 'approval'` rows carry an approval id and are sent with approve/deny buttons.
 */
/** What a message carries beside its text. */
export interface OutboxExtra {
    /** A fixed signal alert or a workflow update. Keep its destination across restarts. */
    readonly alert?: {
        readonly source: string;
        readonly local: boolean;
        /** A plain event preview for Inbox only. Never forward it to a paired channel or notification. */
        readonly summary?: string;
    };
    /** The channel to send it on (a workflow's Tell me that names one), when that channel runs. */
    readonly channel?: string;
    readonly choices?: ReadonlyArray<{ readonly label: string; readonly value: string }>;
    readonly files?: ReadonlyArray<{ readonly path: string; readonly caption?: string }>;
    /** Not a notice of its own: sedge's answer to a channel command, or told by another notice. */
    readonly quiet?: boolean;
    /** Written by a run woken by outside content: what it says may be someone else's words. */
    readonly untrusted?: boolean;
    /** The messages it became, as `<channel>\n<the channel's id>`: how a reply to one finds it. */
    readonly sentAs?: ReadonlyArray<string>;
    /**
     * Sent to an app (thread `app:<name>`): the record to add, or to change when `id` is one it has
     * (`merge` keeps the fields not given). Without it, the text becomes a record of its own.
     */
    readonly record?: {
        readonly id?: string;
        readonly data: Readonly<Record<string, unknown>>;
        readonly merge?: boolean;
        /** Who wrote it, for the change event it raises (workflows start the same either way). */
        readonly by?: ChangedBy;
    };
}

/**
 * Who changed an app's record: on its page (`page`: you, or sedge using the page), sedge in a
 * conversation (`sedge`: which agent, and what woke it, such as `telegram`), or a workflow's step.
 */
export interface ChangedBy {
    readonly kind: 'page' | 'sedge' | 'workflow';
    readonly agent?: string;
    readonly from?: ReadonlyArray<string>;
    readonly workflow?: string;
    readonly run?: string;
}

export const outbox = sqliteTable(
    'outbox',
    {
        id: text('id').primaryKey(),
        thread: text('thread').notNull(),
        kind: text('kind', { enum: ['message', 'approval'] })
            .notNull()
            .default('message'),
        text: text('text').notNull(),
        approvalId: text('approval_id'),
        /** Buttons and files to send along: { choices?, files? }. */
        extra: text('extra', { mode: 'json' }).$type<OutboxExtra>(),
        status: text('status', { enum: ['pending', 'sent', 'failed'] })
            .notNull()
            .default('pending'),
        attempts: integer('attempts').notNull().default(0),
        nextAttemptAt: integer('next_attempt_at', { mode: 'number' }).notNull(),
        error: text('error'),
        createdAt,
        sentAt: integer('sent_at', { mode: 'number' }),
    },
    (table) => [
        index('outbox_due_idx').on(table.status, table.nextAttemptAt),
        index('outbox_thread_idx').on(table.thread, table.createdAt),
    ],
);

/**
 * Deferred tool calls. A call that needs the user's say-so is blocked and recorded here; the
 * answer comes back through the inbox. A setup call keeps its input and sedge makes it once it's
 * approved; any other approval lets that exact call (same tool, same input) through once.
 */
/** A secret a held call needs: which, and what to tell the user about it. */
export interface SecretNeed {
    readonly name: string;
    readonly description: string;
    readonly optional: boolean;
}

export const approvals = sqliteTable(
    'approvals',
    {
        id: text('id').primaryKey(),
        thread: text('thread').notNull(),
        toolName: text('tool_name').notNull(),
        inputHash: text('input_hash').notNull(),
        summary: text('summary').notNull(),
        status: text('status', { enum: ['pending', 'approved', 'denied', 'used'] })
            .notNull()
            .default('pending'),
        createdAt,
        decidedAt: integer('decided_at', { mode: 'number' }),
        /** Asked by a run woken by outside content: the run its answer wakes is one too. */
        untrusted: integer('untrusted', { mode: 'boolean' }).notNull().default(false),
        /** The whole call, where `summary` is cut or only names it. */
        detail: text('detail'),
        /** Secrets the call needs, which the user types as they approve it: never the values. */
        needs: text('needs', { mode: 'json' }).$type<ReadonlyArray<SecretNeed>>(),
        /**
         * The call's input, for one sedge makes itself once it's approved (setting sedge up), so
         * the agent isn't asked to send it all again. Never secrets: those are typed apart.
         */
        input: text('input', { mode: 'json' }).$type<Record<string, unknown>>(),
        /** What making it said, kept so an answer handled twice doesn't make it twice. */
        result: text('result'),
    },
    (table) => [index('approvals_lookup_idx').on(table.thread, table.inputHash, table.status)],
);

/** What started a workflow's run: an event's text and details, and where it came from. */
export interface WorkflowEvent {
    readonly text: string;
    readonly details?: unknown;
    /** The signal, `schedule` or `manual`. */
    readonly source: string;
}

/**
 * What a waiting run waits for, at `node`: an agent's answer (its inbox item) or yours. A run
 * waiting for a time has none, only `waitUntil`.
 */
export type WorkflowWait =
    | {
          readonly kind: 'agent';
          readonly node: string;
          readonly source: string;
          readonly externalId: string;
      }
    | { readonly kind: 'answer'; readonly node: string; readonly question: string }
    | {
          /** Records the step put in an app, waiting until each is done (or failed). */
          readonly kind: 'app';
          readonly node: string;
          readonly app: string;
          readonly records: ReadonlyArray<string>;
          /** The agent working each record, through the inbox; you, when unset. */
          readonly agent?: string;
          readonly source?: string;
      };

/**
 * A workflow's runs: an event goes through its graph node by node. `frontier` is the nodes still to
 * run, in order; `outputs` what each node that ran gave. A run waiting for a time, an agent or the
 * user is `waiting`; a crash loses nothing, since the run picks up at its frontier.
 */
export const workflowRuns = sqliteTable(
    'workflow_runs',
    {
        id: text('id').primaryKey(),
        workflow: text('workflow').notNull(),
        status: text('status', { enum: ['running', 'waiting', 'done', 'stopped', 'failed'] })
            .notNull()
            .default('running'),
        event: text('event', { mode: 'json' }).$type<WorkflowEvent>().notNull(),
        frontier: text('frontier', { mode: 'json' }).$type<ReadonlyArray<string>>().notNull(),
        outputs: text('outputs', { mode: 'json' })
            .$type<Readonly<Record<string, string>>>()
            .notNull(),
        /** Set while `waiting`: until when, and for what. */
        waitUntil: integer('wait_until', { mode: 'number' }),
        waitingFor: text('waiting_for', { mode: 'json' }).$type<WorkflowWait>(),
        /** The event came from outside (a signal): agent steps treat it as untrusted. */
        untrusted: integer('untrusted', { mode: 'boolean' }).notNull().default(false),
        error: text('error'),
        createdAt,
        finishedAt: integer('finished_at', { mode: 'number' }),
    },
    (table) => [
        index('workflow_runs_status_idx').on(table.status, table.waitUntil),
        index('workflow_runs_workflow_idx').on(table.workflow, table.createdAt),
    ],
);

/** What each node of a run did, in order: for the run's history and "why didn't it…". */
export const workflowSteps = sqliteTable(
    'workflow_steps',
    {
        id: text('id').primaryKey(),
        runId: text('run_id').notNull(),
        node: text('node').notNull(),
        /** In a few words: `passed`, `stopped by match`, `urgent`, `waiting 5m`. */
        outcome: text('outcome').notNull(),
        output: text('output'),
        createdAt,
    },
    (table) => [index('workflow_steps_run_idx').on(table.runId, table.createdAt)],
);

/**
 * The records of apps and widgets (config `apps`): what their pages keep, sedge writes into them
 * (through the outbox) and workflows wait on. `data` is the page's own shape; a record with
 * `status: "done"` is done for a workflow waiting on it.
 */
export const appRecords = sqliteTable(
    'app_records',
    {
        // An id is the app's own (a page's "plant-1"): two apps may each have one.
        id: text('id').notNull(),
        app: text('app').notNull(),
        data: text('data', { mode: 'json' }).$type<Readonly<Record<string, unknown>>>().notNull(),
        createdAt,
        updatedAt: integer('updated_at', { mode: 'number' }).notNull(),
    },
    (table) => [
        primaryKey({ columns: [table.app, table.id] }),
        index('app_records_app_idx').on(table.app, table.createdAt),
    ],
);

/** Small bits of daemon state that must survive restarts, such as Telegram's update offset. */
export const kv = sqliteTable('kv', {
    key: text('key').primaryKey(),
    value: text('value').notNull(),
});

export type InboxItem = typeof inbox.$inferSelect;
export type Timer = typeof timers.$inferSelect;
export type OutboxMessage = typeof outbox.$inferSelect;
export type Approval = typeof approvals.$inferSelect;
export type WorkflowRun = typeof workflowRuns.$inferSelect;
export type WorkflowStep = typeof workflowSteps.$inferSelect;
export type AppRecordRow = typeof appRecords.$inferSelect;
