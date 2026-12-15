import { Effect, Fiber, Redacted, Schedule, Schema, Stream } from 'effect';
import {
    type Validate,
    type ActionSpec,
    actionInfos,
    actor,
    checker,
    type Field,
    fieldsOf,
    type Host,
    type Delivered,
    mcpOf,
    type McpServers,
    type Plugin,
    type RepliedTo,
    type Contact,
    type ReceivedFile,
    resilient,
    saveFile,
    started,
    struct,
    withAccounts,
} from './effect';

/**
 * @sedge-hq/kit: write what connects sedge to the world, in plain TypeScript.
 *
 * - A **signal** is something that happens elsewhere: CI failed, a feed changed, a price moved.
 *   It wakes sedge with the instruction the user gave for it.
 * - A **channel** is a conversation with the user: Telegram, Slack, email. Their messages reach
 *   sedge; its replies, and its questions with choices, go back.
 *
 * Write async functions; the kit does the rest: it decodes and checks settings, keeps secrets out
 * of files, retries what fails, stops cleanly, and drops repeats. (It's built on Effect inside;
 * `@sedge-hq/kit/effect` is the same kit for those who want to write Effect themselves.)
 *
 * ```ts
 * import { defineSignal, field, secret } from '@sedge-hq/kit';
 *
 * export default defineSignal({
 *     name: 'ci',
 *     summary: 'GitHub Actions runs that fail',
 *     settings: { repo: field.text('owner/name'), token: secret('A token that can read Actions') },
 *     every: '1 minute',
 *     check: async ({ repo, token }, kit) => {
 *         const { workflow_runs } = await kit.fetchJson<Runs>(`https://api.github.com/repos/${repo}/actions/runs?status=failure`, {
 *             headers: { authorization: `Bearer ${token}` },
 *         });
 *         return workflow_runs.map((run) => ({ text: `CI failed: ${run.name}`, key: String(run.id) }));
 *     },
 * });
 * ```
 */

export { account, field, secret } from './effect';
export type {
    Account,
    Contact,
    AccountOptions,
    Delivered,
    Field,
    McpAnswer,
    McpServers,
    Plugin,
    Provider,
    ReceivedFile,
    RepliedTo,
} from './effect';
export { isPlugin } from './effect';

// ── What flows through ─────────────────────────────────────────────────────────────────────────

/** Something that happened. `text` is what the agent reads; `key` drops repeats. */
export interface Happening {
    readonly text: string;
    readonly key?: string;
    readonly details?: unknown;
    /** Files that came with it (a camera's snapshot), kept with `kit.save`. */
    readonly files?: ReadonlyArray<ReceivedFile>;
}

/** A message from the user on a channel. `from` is who wrote (their chat), `key` drops repeats. */
export interface Message {
    readonly type: 'message';
    readonly from: string;
    /** What they wrote; empty when they only sent files. */
    readonly text: string;
    readonly key?: string;
    /** Photos, documents, voice notes they sent, kept with `kit.save`. */
    readonly files?: ReadonlyArray<ReceivedFile>;
    /** The message they wrote it as a reply to, where your channel shows replies as such. */
    readonly repliedTo?: RepliedTo;
    /**
     * Written by a contact, not the user: someone the user let talk to sedge on a channel that is
     * their own account (WhatsApp or iMessage as you). sedge answers them in a conversation of their
     * own and delivers that answer to `from`; the user's chat, approvals and buttons stay theirs.
     */
    readonly contact?: Contact;
}

/** The user picked one of the choices a reply offered (approve/deny, for example). */
export interface Picked {
    readonly type: 'picked';
    readonly from: string;
    readonly value: string;
    readonly key?: string;
}

/**
 * What sedge sends. `text` is Markdown: render what the channel can, plain text otherwise.
 * `choices` are buttons (or a numbered list); the one picked comes back as `Picked`. `files` are
 * local paths to send along, if the channel can.
 */
export interface Reply {
    readonly text: string;
    readonly choices?: ReadonlyArray<{ readonly label: string; readonly value: string }>;
    readonly files?: ReadonlyArray<{ readonly path: string; readonly caption?: string }>;
}

// ── The kit your code gets ─────────────────────────────────────────────────────────────────────

export interface Kit {
    /** An offset or paired account survives a restart or pause. Disconnecting deletes it. */
    readonly memo: {
        readonly get: (key: string) => Promise<string | undefined>;
        readonly set: (key: string, value: string) => Promise<void>;
    };
    /** One line on how it's doing, shown wherever connections are listed. */
    readonly status: (line: string) => void;
    /** `fetch` that parses the JSON answer, and throws on anything but a 2xx, with the status. */
    readonly fetchJson: <A = unknown>(url: string | URL, init?: RequestInit) => Promise<A>;
    /** Aborted when sedge stops this connection: pass it to `fetch`, check it in loops. */
    readonly signal: AbortSignal;
    /** Waits, or stops waiting when the connection stops. `'5 seconds'`, `'1 minute'`, or ms. */
    readonly sleep: (duration: Duration) => Promise<void>;
    /**
     * Keeps a file that came in (a photo the user sent) where sedge keeps them, and gives its path,
     * for a message's or happening's `files`.
     */
    readonly save: (name: string, data: Uint8Array) => Promise<string>;
    /**
     * The MCP servers in the user's mcp.json, by name, over the connections and sign-ins the
     * agent uses: `await kit.mcp.call('github', 'list_issues', { repo: 'owner/name' })`.
     */
    readonly mcp: McpServers;
}

export interface ChannelKit extends Kit {
    /** Hand sedge something the user did: a message, or a pick. Only from paired accounts. */
    readonly receive: (event: Message | Picked) => Promise<void>;
    /**
     * Someone sent a pairing code (from your `invite` link). True when it's the code sedge is
     * waiting for: that account is the user's from now on; remember it with `memo`.
     */
    readonly claim: (code: string, account: string) => Promise<boolean>;
    /**
     * Something happened that isn't anyone talking to sedge (a message in a chat it only watches):
     * it wakes the agent the way a signal's event does, with the channel's instruction and filters.
     */
    readonly happened: (happening: Happening) => Promise<void>;
}

/** `'30 seconds'`, `'1 minute'`, `'2 hours'`, or milliseconds. */
export type Duration =
    | number
    | `${number} ${'millis' | 'second' | 'seconds' | 'minute' | 'minutes' | 'hour' | 'hours'}`;

const UNITS: Record<string, number> = {
    millis: 1,
    second: 1000,
    seconds: 1000,
    minute: 60_000,
    minutes: 60_000,
    hour: 3_600_000,
    hours: 3_600_000,
};
const millis = (duration: Duration) => {
    if (typeof duration === 'number') return duration;
    const [n, unit] = duration.split(' ');
    return Number(n) * (UNITS[unit ?? ''] ?? 1);
};

const fetchJson = async <A>(url: string | URL, init?: RequestInit): Promise<A> => {
    const response = await fetch(url, init);
    if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(
            `${response.status} ${response.statusText}${body ? `: ${body.slice(0, 200)}` : ''}`,
        );
    }
    return (await response.json()) as A;
};

const sleep = (signal: AbortSignal) => (duration: Duration) =>
    new Promise<void>((resolve) => {
        if (signal.aborted) return resolve();
        // Long-running connections sleep thousands of times on the same signal.
        const finish = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', finish);
            resolve();
        };
        const timer = setTimeout(finish, millis(duration));
        signal.addEventListener('abort', finish, { once: true });
    });

const kitFor = (host: Host, signal: AbortSignal): Kit => ({
    memo: { get: host.memoGet, set: host.memoSet },
    status: host.status,
    fetchJson,
    signal,
    sleep: sleep(signal),
    save: (name, data) => saveFile(host, name, data),
    mcp: mcpOf(host),
});

// ── Settings as your code sees them ────────────────────────────────────────────────────────────

type Fields = Schema.Struct.Fields;
/** A secret's value as plain text; spreads over a union, so an optional secret is too. */
type Plain<T> = T extends Redacted.Redacted<infer A> ? A : T;
/** Your settings, decoded: secrets as plain strings. */
export type Settings<F extends Fields> = {
    readonly [K in keyof Schema.Struct<F>['Type']]: Plain<Schema.Struct<F>['Type'][K]>;
};

const decoder = <F extends Fields>(settings: F, validate?: Validate<F>) => {
    const decode = Schema.decodeUnknownSync(struct(settings));
    return (raw: Record<string, unknown>) => {
        const decoded = decode(raw);
        validate?.(decoded as Schema.Struct<F>['Type']);
        return Object.fromEntries(
            Object.entries(decoded).map(([key, value]) => [
                key,
                Redacted.isRedacted(value) ? Redacted.value(value) : value,
            ]),
        ) as Settings<F>;
    };
};

const toError = (error: unknown) => (error instanceof Error ? error : new Error(String(error)));

// ── Actions ────────────────────────────────────────────────────────────────────────────────────

/**
 * Something your kind does when the agent asks: publish a message, post to a channel. The agent
 * reads `description` and fills in `input` (`field.*`, like settings); `run` does it with your
 * settings and says what happened, in a line. Calls go through the user's permissions, like any
 * tool that changes something: unwatched runs ask first unless they allow it.
 */
export interface Action<I extends Fields, F extends Fields> {
    readonly description: string;
    readonly input: I;
    readonly run: (
        input: Settings<I>,
        settings: Settings<F>,
        kit: Kit,
    ) => Promise<string | void> | string | void;
}

/** A kind's actions by name; each one's input is typed from its fields. */
export type Actions<F extends Fields, I extends Record<string, Fields>> = {
    readonly [K in keyof I]: Action<I[K], F>;
};

/** The plain actions as the kit runs them. */
const runnable = <F extends Fields>(
    actions: Readonly<Record<string, Action<Fields, F>>>,
    kit: Kit,
): Record<string, ActionSpec<Fields, Settings<F>>> =>
    Object.fromEntries(
        Object.entries(actions).map(([name, action]) => [
            name,
            {
                description: action.description,
                input: action.input,
                run: (input, settings) =>
                    Effect.tryPromise({
                        try: async () =>
                            action.run(
                                Object.fromEntries(
                                    Object.entries(input).map(([key, value]) => [
                                        key,
                                        Redacted.isRedacted(value) ? Redacted.value(value) : value,
                                    ]),
                                ) as Settings<Fields>,
                                settings,
                                kit,
                            ),
                        catch: toError,
                    }),
            },
        ]),
    );

// ── Signals ────────────────────────────────────────────────────────────────────────────────────

interface Common<F extends Fields, I extends Record<string, Fields>> {
    /** The kind's name, lowercase: `telegram`, `github-ci`. */
    readonly name: string;
    /** One line: what it's for. The agent chooses kinds by it. */
    readonly summary: string;
    readonly settings: F;
    /** Check public settings before saving and on start. Throw a helpful Error. Secrets are
     * redacted and may be placeholders, so do not test them here or include them in errors. */
    readonly validate?: Validate<F>;
    /** What it can do when the agent asks (see `Action`). */
    readonly actions?: Actions<F, I>;
}

export type SignalSpec<F extends Fields, I extends Record<string, Fields> = {}> = Common<F, I> &
    (
        | {
              /** How often to check: a duration, or one worked out from the settings. */
              readonly every: Duration | ((settings: Settings<F>) => Duration);
              /** Look, and return what happened. A happening with a key seen before is dropped. */
              readonly check: (
                  settings: Settings<F>,
                  kit: Kit,
              ) => Promise<Iterable<Happening>> | Iterable<Happening>;
          }
        | {
              /** For sources that push: yield each happening as it comes, until `kit.signal` aborts. */
              readonly watch: (settings: Settings<F>, kit: Kit) => AsyncIterable<Happening>;
          }
    );

export const defineSignal = <F extends Fields, I extends Record<string, Fields> = {}>(
    spec: SignalSpec<F, I>,
): Plugin => {
    const fields: ReadonlyArray<Field> = fieldsOf(spec.settings);
    const decode = decoder(spec.settings, spec.validate);
    const actions = spec.actions as Readonly<Record<string, Action<Fields, F>>> | undefined;
    return {
        sedge: 1,
        kind: 'signal',
        name: spec.name,
        summary: spec.summary,
        fields,
        ...(actions ? { actions: actionInfos(actions) } : {}),
        check: checker(spec.settings, fields, spec.validate),
        start: (raw, host) => {
            const { named, apply } = withAccounts(started(raw, fields), fields, host);
            const settings = apply(decode(named));
            const controller = new AbortController();
            const kit = kitFor(host, controller.signal);
            const happenings: Stream.Stream<Happening, Error> =
                'check' in spec
                    ? Stream.fromEffectSchedule(
                          Effect.tryPromise({
                              try: async () => [...(await spec.check(settings, kit))],
                              catch: toError,
                          }),
                          Schedule.spaced(
                              millis(
                                  typeof spec.every === 'function'
                                      ? spec.every(settings)
                                      : spec.every,
                              ),
                          ),
                      ).pipe(Stream.flatMap((found) => Stream.fromIterable(found)))
                    : Stream.suspend(() =>
                          Stream.fromAsyncIterable(spec.watch(settings, kit), toError),
                      );
            const fiber = Effect.runFork(
                resilient(
                    host,
                    Stream.runForEach(happenings, (h) => Effect.promise(() => host.happened(h))),
                ),
            );
            return {
                stop: async () => {
                    controller.abort();
                    await Effect.runPromise(Fiber.interrupt(fiber));
                },
                ...(actions ? { act: actor(runnable(actions, kit), settings) } : {}),
            };
        },
    };
};

// ── Channels ───────────────────────────────────────────────────────────────────────────────────

export interface Connection {
    /**
     * Listen for the user, handing each message or pick to `kit.receive`, until `kit.signal`
     * aborts. If it throws, sedge connects again ten seconds later. Leave it out if your channel
     * gets messages some other way (a webhook you start in `connect`).
     */
    readonly listen?: () => Promise<void>;
    /**
     * Send a reply to `to` (a `from` you received), or to the user's usual chat. Return the ids of
     * the messages it became, each unique on your channel, and a message's `repliedTo.id` tells
     * sedge which of its own the user answered.
     */
    readonly deliver: (reply: Reply, to?: string) => Promise<Delivered>;
    /** A link that pairs whoever opens it, carrying `code` (for example t.me/bot?start=code). */
    readonly invite: (code: string) => string;
    /** Show that sedge is working on an answer ("typing…"). Called every few seconds. */
    readonly working?: (to?: string) => Promise<void>;
    /** Close what `connect` opened. */
    readonly close?: () => Promise<void>;
}

export interface ChannelSpec<
    F extends Fields,
    I extends Record<string, Fields> = {},
> extends Common<F, I> {
    /** Log in, restore what `memo` kept, and return the connection. */
    readonly connect: (settings: Settings<F>, kit: ChannelKit) => Promise<Connection>;
}

export const defineChannel = <F extends Fields, I extends Record<string, Fields> = {}>(
    spec: ChannelSpec<F, I>,
): Plugin => {
    const fields: ReadonlyArray<Field> = fieldsOf(spec.settings);
    const decode = decoder(spec.settings, spec.validate);
    const actions = spec.actions as Readonly<Record<string, Action<Fields, F>>> | undefined;
    return {
        sedge: 1,
        kind: 'channel',
        name: spec.name,
        summary: spec.summary,
        fields,
        ...(actions ? { actions: actionInfos(actions) } : {}),
        check: checker(spec.settings, fields, spec.validate),
        start: (raw, host) => {
            const { named, apply } = withAccounts(started(raw, fields), fields, host);
            const settings = apply(decode(named));
            const controller = new AbortController();
            const kit: ChannelKit = {
                ...kitFor(host, controller.signal),
                receive: (event) =>
                    host.received(
                        event.type === 'message'
                            ? {
                                  _tag: 'Message',
                                  from: event.from,
                                  text: event.text,
                                  ...(event.key ? { key: event.key } : {}),
                                  ...(event.files?.length ? { files: event.files } : {}),
                                  ...(event.repliedTo ? { repliedTo: event.repliedTo } : {}),
                                  ...(event.contact ? { contact: event.contact } : {}),
                              }
                            : {
                                  _tag: 'Picked',
                                  from: event.from,
                                  value: event.value,
                                  ...(event.key ? { key: event.key } : {}),
                              },
                    ),
                claim: host.claim,
                happened: host.happened,
            };
            let current: Connection | undefined;
            const waiters: Array<(c: Connection) => void> = [];
            const ready = () =>
                current
                    ? Promise.resolve(current)
                    : new Promise<Connection>((resolve) => waiters.push(resolve));

            // Connect, listen, and on failure close and connect again: the Effect way, inside.
            const session = Effect.acquireRelease(
                Effect.tryPromise({ try: () => spec.connect(settings, kit), catch: toError }),
                (connection) =>
                    Effect.sync(() => {
                        if (current === connection) current = undefined;
                    }).pipe(
                        Effect.andThen(
                            Effect.promise(() => connection.close?.() ?? Promise.resolve()),
                        ),
                    ),
            ).pipe(
                Effect.tap((connection) =>
                    Effect.sync(() => {
                        current = connection;
                        for (const wake of waiters.splice(0)) wake(connection);
                    }),
                ),
                Effect.flatMap((connection) =>
                    connection.listen
                        ? Effect.tryPromise({
                              try: () => connection.listen!(),
                              catch: toError,
                          }).pipe(
                              Effect.andThen(
                                  controller.signal.aborted
                                      ? Effect.void
                                      : Effect.fail(new Error('stopped listening')),
                              ),
                          )
                        : Effect.never,
                ),
                Effect.scoped,
            );
            const fiber = Effect.runFork(resilient(host, session));
            return {
                stop: async () => {
                    controller.abort();
                    await Effect.runPromise(Fiber.interrupt(fiber));
                },
                ...(actions ? { act: actor(runnable(actions, kit), settings) } : {}),
                deliver: async (reply, to) => (await ready()).deliver(reply, to),
                invite: async (code) => (await ready()).invite(code),
                working: async (to) => {
                    await current?.working?.(to).catch(() => undefined);
                },
            };
        },
    };
};

// ── Workflows ──────────────────────────────────────────────────────────────────────────────────

/**
 * A workflow's graph, as sedge's config has it (see docs/workflows.md): steps by id, each with its
 * `type` (`start`, `filter`, `decide`, `if`, `agent`, `tool`, `approve`, `notify`, `wait`,
 * `throttle`, `remember`) and its settings, and wires from a step's output to the next step.
 */
export interface WorkflowGraph {
    readonly description?: string;
    /** A model answers every Ask me (unsure, it asks the user after all). */
    readonly automatic?: boolean;
    readonly nodes: Readonly<
        Record<string, { readonly type: string; readonly [setting: string]: unknown }>
    >;
    readonly edges: ReadonlyArray<{
        readonly from: string;
        readonly out?: string;
        readonly to: string;
    }>;
}

/** A workflow a package offers: what it asks for, and how it's built from the answers. */
export interface WorkflowTemplate {
    readonly sedge: 'workflow';
    readonly name: string;
    readonly summary: string;
    readonly fields: ReadonlyArray<Field>;
    /** The graph for these settings; it's checked like any workflow before it's saved. */
    readonly build: (settings: Record<string, unknown>) => WorkflowGraph;
}

/**
 * A workflow to ship in a package: `settings` are what the user is asked (a signal's name, a
 * channel, a threshold), with `field.*` as for channels and signals; `build` makes the graph from
 * them. List the module under `"sedge": { "workflows": [...] }` in package.json; after
 * `sedge install`, it's offered in the app's New workflow and to sedge's `add_workflow`. Secrets
 * don't belong in a workflow: it's kept in config.json.
 *
 * ```ts
 * export default defineWorkflow({
 *     name: 'ci-pager',
 *     summary: 'Failed CI runs on main: decide how bad, page on-call when it is an outage',
 *     settings: { signal: field.text('The CI signal') },
 *     build: ({ signal }) => ({
 *         nodes: {
 *             start: { type: 'start', signal },
 *             how: { type: 'decide', question: 'Outage or not?', answers: ['outage', 'later'] },
 *             page: { type: 'notify', text: 'Outage: {{event.text}}' },
 *         },
 *         edges: [{ from: 'start', to: 'how' }, { from: 'how', out: 'outage', to: 'page' }],
 *     }),
 * });
 * ```
 */
export const defineWorkflow = <F extends Fields>(spec: {
    readonly name: string;
    readonly summary: string;
    readonly settings: F;
    readonly build: (settings: Settings<F>) => WorkflowGraph;
}): WorkflowTemplate => {
    const decode = decoder(spec.settings);
    return {
        sedge: 'workflow',
        name: spec.name,
        summary: spec.summary,
        fields: fieldsOf(spec.settings),
        build: (raw) => spec.build(decode(raw)),
    };
};

export const isWorkflowTemplate = (value: unknown): value is WorkflowTemplate =>
    typeof value === 'object' &&
    value !== null &&
    (value as { sedge?: unknown }).sedge === 'workflow' &&
    typeof (value as { build?: unknown }).build === 'function';
