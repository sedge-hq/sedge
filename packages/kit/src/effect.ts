import { Cause, Effect, Exit, Fiber, Option, Schedule, Schema, SchemaAST, Stream } from 'effect';
import type { Duration, Scope } from 'effect';

/**
 * @sedge-hq/kit/effect: channels and signals written with Effect. Most kinds want the plain API in
 * `@sedge-hq/kit` instead, which is built on this one.
 *
 * Build what connects sedge to the world.
 *
 * - A **signal** is something that happens: CI failed, a price moved, a page changed. It wakes the
 *   agent with the instruction the user gave for it. `watch` returns a Stream of what happened.
 * - A **channel** is a conversation with the user: Telegram, Slack, email. Their messages reach the
 *   agent; its replies, and its questions with choices, go back.
 *
 * Everything a kind needs comes from this one import: the kit, and the parts of Effect it uses
 * (`Effect`, `Stream`, `Schedule`, `Schema`, `Option`, `Redacted`, `Duration`), so a package needs
 * no `effect` dependency of its own and always matches the version sedge runs. Settings are
 * `field.*` (Effect Schemas underneath); `secret(...)` is typed by the user into a hidden field,
 * kept in the OS keychain, and given to you as a `Redacted`.
 *
 * ```ts
 * import { defineSignal, Effect, fetchJson, field, poll, Redacted, secret } from '@sedge-hq/kit';
 *
 * export default defineSignal({
 *     name: 'ci',
 *     summary: 'GitHub Actions runs that fail',
 *     settings: { repo: field.text('owner/name'), token: secret('A token that can read Actions') },
 *     watch: ({ repo, token }, kit) =>
 *         poll('1 minute', failedRuns(repo, Redacted.value(token), kit)),
 * });
 * ```
 */

export const SECRET = Symbol.for('sedge.kit.secret');

/** A secret setting: typed by the user in a hidden field, kept in the OS keychain. */
export const secret = (description: string) =>
    Object.assign(Schema.RedactedFromValue(Schema.String).annotate({ description }), {
        [SECRET]: true as const,
    });

export const ACCOUNT = Symbol.for('sedge.kit.account');

/**
 * Where people sign in with OAuth, and how its tokens behave. `@sedge-hq/oauth` has Google's and
 * Microsoft's, and `defineProvider` for any other.
 */
export interface Provider {
    /** Short and lowercase: `google`, `microsoft`. Accounts are of one provider. */
    readonly name: string;
    /** As people know it: `Google`. */
    readonly title: string;
    /** The authorization endpoint. */
    readonly authorize: string;
    /** The token endpoint. */
    readonly token: string;
    /** The scopes this kind needs, with the provider's own (sign-in, offline access). */
    readonly scopes: ReadonlyArray<string>;
    /** More query parameters for the sign-in page (Google's `access_type=offline`). */
    readonly params?: Readonly<Record<string, string>>;
    /** The host of the address the browser comes back to: `127.0.0.1` unless the provider wants `localhost`. */
    readonly loopback?: '127.0.0.1' | 'localhost';
    /** PKCE (RFC 7636). On unless the provider can't take it. */
    readonly pkce?: boolean;
    /** Ask for the scopes again on each refresh (Microsoft issues a token per API that way). */
    readonly scopeOnRefresh?: boolean;
    /** Refresh this many seconds before a token expires. Default: 300. */
    readonly refreshBefore?: number;
    /** How long a token lasts, in seconds, when the provider doesn't say. Default: 3600. */
    readonly lifetime?: number;
    /** sedge's own registration with the provider, when it has one; otherwise people bring theirs. */
    readonly clientId?: string;
    /** For providers that want a secret even from apps on a computer (Google's “desktop app” clients). */
    readonly clientSecret?: string;
    /** How to make a client ID of your own, for when sedge has none. */
    readonly help?: string;
    /**
     * The loopback port the browser comes back to, for a provider that wants the registered
     * address exactly. Default: any free port (RFC 8252), which most providers allow.
     */
    readonly port?: number;
    /** The sign-in page's parameter for the scopes. Default: `scope`; Slack's user scopes: `user_scope`. */
    readonly scopeParam?: string;
    /** What goes between the scopes on the sign-in page. Default: a space; Slack wants a comma. */
    readonly scopeSeparator?: string;
    /**
     * Where the token fields sit in the token endpoint's answer, when not at its top: Slack's
     * user token is under `authed_user`. Fields missing there are read from the top.
     */
    readonly tokenPath?: string;
    /**
     * For a provider without an ID token: an address that tells who signed in, asked with the new
     * token (`Authorization: Bearer`). `address` is a list of templates over the JSON answer
     * (`{login}`, `{user} ({team})`, dotted paths too); the first whose fields are all there wins.
     */
    readonly identity?: {
        readonly url: string;
        /** Default: GET. */
        readonly method?: 'GET' | 'POST';
        readonly address: ReadonlyArray<string>;
    };
}

/** An account someone signed in to, as a kind sees it: never its tokens, only a way to get one. */
export interface Account {
    /** The account's name in sedge: `google`, `work-microsoft`. */
    readonly name: string;
    /** Which provider it's with. */
    readonly provider: string;
    /** Who it signed in as, when the provider said: an email address, or a login. */
    readonly address?: string;
    /** A current access token for what this kind asked for, refreshed when it's due. */
    readonly token: () => Promise<string>;
    /**
     * Tell sedge the provider refused the token (it answered 401). A token that can be refreshed
     * is, next time; one that can't marks the account as needing signing in again.
     */
    readonly refused: () => void;
}

export const ACCOUNT_OPTIONS = Symbol.for('sedge.kit.account.options');

/** How a sign-in setting may be filled, besides the providers it lists. */
export interface AccountOptions {
    /**
     * An account with any provider will do, the user's own OAuth 2 service included. Its token
     * has the scopes the account was signed in with.
     */
    readonly any?: boolean;
    /**
     * The name of another setting (a pasted token) this account can be given instead of: exactly
     * one of the two is needed. Make both optional.
     */
    readonly instead?: string;
}

/**
 * A sign-in setting: the name of an account the user signed in to with one of `providers`, each
 * carrying the scopes this kind needs. One account can serve several connections; sedge keeps its
 * refresh token in the keychain and hands the kind current access tokens.
 */
export const account = (
    description: string,
    providers: ReadonlyArray<Provider>,
    options: AccountOptions = {},
) =>
    Object.assign(
        Schema.declare(
            (u: unknown): u is Account =>
                typeof u === 'string' || (typeof u === 'object' && u !== null && 'name' in u),
        ).annotate({ description }),
        { [ACCOUNT]: providers, [ACCOUNT_OPTIONS]: options },
    );

type Fields = Schema.Struct.Fields;
export type Settings<F extends Fields> = Schema.Struct<F>['Type'];

/** A file that came in, saved on this machine (see `save`): the agent can read it. */
export interface ReceivedFile {
    readonly path: string;
    /** Its name, as the sender gave it. */
    readonly name: string;
    /** Its MIME type, when known: image/jpeg, audio/ogg, application/pdf. */
    readonly type?: string;
}

/** Something that happened. `text` is what the agent reads; `key` drops repeats. */
export interface Happening {
    readonly text: string;
    readonly key?: string;
    readonly details?: unknown;
    /** Files that came with it (a camera's snapshot), saved with `save`. */
    readonly files?: ReadonlyArray<ReceivedFile>;
}

/** The message the user replied to, where the channel shows replies as such. */
export interface RepliedTo {
    /** Its id, as `deliver` gave it for one of sedge's: how sedge finds what it sent, and who wrote it. */
    readonly id: string;
    /** Its text, when the channel says it: for a message sedge has no record of, or the user's own. */
    readonly text?: string;
    /** The user wrote it themselves; otherwise it's taken for one of sedge's. */
    readonly fromUser?: boolean;
    /** The part of it they picked out, when they quoted only some. */
    readonly selected?: string;
}

/**
 * Someone other than the user, writing on a channel that is the user's own account (WhatsApp or
 * iMessage as you): a person the user let talk to sedge.
 */
export interface Contact {
    /** How the agent should name them: their name, else their number or address. */
    readonly name: string;
    /**
     * On the user's own list. Anyone else (a channel open to everyone) is untrusted: their words
     * can't run risky tools without the user's approval.
     */
    readonly trusted?: boolean;
}

/** A message from the user on a channel. `from` is who wrote, `key` drops repeats. */
export interface Message {
    readonly _tag: 'Message';
    readonly from: string;
    readonly text: string;
    readonly key?: string;
    /** Photos, documents, voice notes they sent, saved with `save`. */
    readonly files?: ReadonlyArray<ReceivedFile>;
    /** The message they wrote it as a reply to. */
    readonly repliedTo?: RepliedTo;
    /**
     * Written by a contact, not the user. sedge answers them in a conversation of their own and
     * sends that answer back to `from`; the user's own chat, approvals and buttons stay the user's.
     */
    readonly contact?: Contact;
}

/** The user picked one of the choices a reply offered (approve/deny, for example). */
export interface Picked {
    readonly _tag: 'Picked';
    readonly from: string;
    readonly value: string;
    readonly key?: string;
}

/**
 * What the agent sends. `text` is Markdown; render what the channel can and fall back to plain
 * text. `choices` are buttons (or a numbered list where there are none): the one the user picks
 * comes back as `Picked`. `files` are local paths to send along, if the channel can.
 */
export interface Reply {
    readonly text: string;
    readonly choices?: ReadonlyArray<{ readonly label: string; readonly value: string }>;
    readonly files?: ReadonlyArray<{ readonly path: string; readonly caption?: string }>;
}

/** Small values that survive restarts: an offset, the accounts a channel is paired with. */
export interface Memo {
    readonly get: (key: string) => Effect.Effect<Option.Option<string>>;
    readonly set: (key: string, value: string) => Effect.Effect<void>;
}

export interface Kit {
    readonly memo: Memo;
    /** One line on how it is doing, shown wherever connections are listed. */
    readonly status: (line: string) => Effect.Effect<void>;
    /** Keeps a file that came in where sedge keeps them, and gives its path for `files`. */
    readonly save: (name: string, data: Uint8Array) => Effect.Effect<string>;
    /** The user's MCP servers, by name (see `McpServers`). */
    readonly mcp: {
        readonly servers: Effect.Effect<
            ReadonlyArray<{ readonly name: string; readonly status: string }>,
            Error
        >;
        readonly tools: (
            server: string,
        ) => Effect.Effect<
            ReadonlyArray<{ readonly name: string; readonly description: string }>,
            Error
        >;
        readonly call: (
            server: string,
            tool: string,
            args?: Record<string, unknown>,
        ) => Effect.Effect<McpAnswer, Error>;
        readonly read: (server: string, uri: string) => Effect.Effect<string, Error>;
    };
}

export interface ChannelKit extends Kit {
    /**
     * Someone sent a pairing code (from the link `invite` made). True when it is the code sedge is
     * waiting for: that account is the user's from now on. Codes are one-time and expire.
     */
    readonly claim: (code: string, account: string) => Effect.Effect<boolean>;
    /**
     * Something happened that isn't anyone talking to sedge (a message in a chat it only watches):
     * it wakes the agent the way a signal's event does, with the channel's instruction and filters.
     */
    readonly happened: (happening: Happening) => Effect.Effect<void>;
}

/** The ids of the messages a reply became, each unique on its channel; or nothing. */
export type Delivered = void | ReadonlyArray<string>;

export interface Connection {
    /** The user's messages and picks. Only paired accounts: the channel itself checks. */
    readonly incoming: Stream.Stream<Message | Picked, unknown>;
    /**
     * Send a reply to `to`, or to the user's usual conversation. Refuse anyone unpaired. Give back
     * the ids of the messages it became, if the user can reply to one (see `RepliedTo`).
     */
    readonly deliver: (reply: Reply, to?: string) => Effect.Effect<Delivered, unknown>;
    /** A link that pairs whoever opens it, carrying `code` (e.g. t.me/bot?start=code). */
    readonly invite: (code: string) => string;
    /**
     * Show that sedge is working on an answer (Telegram's "typing…"). Called every few seconds
     * while a run lasts; leave it out if the channel has nothing like it.
     */
    readonly working?: (to?: string) => Effect.Effect<void, unknown>;
}

interface Common<F extends Fields> {
    /** The kind's name, lowercase: `telegram`, `github-ci`. */
    readonly name: string;
    /** One line: what it is for. The agent chooses kinds by it. */
    readonly summary: string;
    readonly settings: F;
    /** Check public settings before saving and again at startup. Secrets may be placeholders. */
    readonly validate?: Validate<F>;
}

/** A kind's actions by name; each one's input is typed from its fields. */
export type Actions<F extends Fields, I extends Record<string, Fields>> = {
    readonly [K in keyof I]: ActionSpec<I[K], Settings<F>>;
};

export interface SignalSpec<
    F extends Fields,
    I extends Record<string, Fields> = {},
> extends Common<F> {
    readonly watch: (settings: Settings<F>, kit: Kit) => Stream.Stream<Happening, unknown>;
    /** What it can do when the agent asks. */
    readonly actions?: Actions<F, I>;
}

export interface ChannelSpec<
    F extends Fields,
    I extends Record<string, Fields> = {},
> extends Common<F> {
    readonly connect: (
        settings: Settings<F>,
        kit: ChannelKit,
    ) => Effect.Effect<Connection, unknown, Scope.Scope>;
    /** What it can do when the agent asks, besides talking with the user. */
    readonly actions?: Actions<F, I>;
}

// ── What sedge sees ────────────────────────────────────────────────────────────────────────────
// A plugin brings its own copy of Effect, so the daemon talks to it through plain functions only.

export interface Field {
    /** Omitted for text. Lets a form preserve IDs, flags, numbers and lists without guessing. */
    readonly input?: 'number' | 'flag' | 'list';
    readonly choices?: ReadonlyArray<string>;
    readonly name: string;
    readonly description: string;
    readonly secret: boolean;
    readonly optional: boolean;
    /** For a sign-in setting: the providers it can be, with the scopes each needs. */
    readonly account?: ReadonlyArray<Provider>;
    /** For a sign-in setting: an account with any provider will do, with its own scopes. */
    readonly anyProvider?: boolean;
    /** For a sign-in setting: the other setting it can be given instead of; exactly one is needed. */
    readonly instead?: string;
}

export interface Host {
    readonly status: (line: string) => void;
    readonly memoGet: (key: string) => Promise<string | undefined>;
    readonly memoSet: (key: string, value: string) => Promise<void>;
    readonly happened: (happening: Happening) => Promise<void>;
    readonly received: (event: Message | Picked) => Promise<void>;
    readonly claim: (code: string, account: string) => Promise<boolean>;
    /** Keeps a file that came in; its path. (Older daemons don't have it: see `saveFile`.) */
    readonly save?: (name: string, data: Uint8Array) => Promise<string>;
    /** A current access token for a signed-in account, with these scopes. (Newer daemons only.) */
    readonly accessToken?: (account: string, scopes: ReadonlyArray<string>) => Promise<string>;
    /** The provider refused an account's token (a 401). (Newer daemons only.) */
    readonly tokenRefused?: (account: string) => void;
    /** The user's MCP servers, by name. (Newer daemons only: see `mcpOf`.) */
    readonly mcp?: McpServers;
}

/** What a tool of an MCP server answered. */
export interface McpAnswer {
    /** Its text; a structured answer as JSON when it gave no text. */
    readonly text: string;
    /** The tool said it failed. */
    readonly isError: boolean;
    /** Its structured answer, when it gave one. */
    readonly structured?: unknown;
}

/**
 * The MCP servers in the user's mcp.json (`~/.pi/agent/mcp.json`), by name: the same connections
 * and sign-ins the agent's runs use. A server that isn't connected fails the call with why.
 */
export interface McpServers {
    /** Each server, and how it's doing: `ready (n tools)`, why it isn't, or `off`. */
    readonly servers: () => Promise<
        ReadonlyArray<{ readonly name: string; readonly status: string }>
    >;
    /** The tools a server offers. */
    readonly tools: (
        server: string,
    ) => Promise<ReadonlyArray<{ readonly name: string; readonly description: string }>>;
    /** Calls a tool. Its answer, also when the tool says it failed (`isError`). */
    readonly call: (
        server: string,
        tool: string,
        args?: Record<string, unknown>,
    ) => Promise<McpAnswer>;
    /** Reads a resource, as text. */
    readonly read: (server: string, uri: string) => Promise<string>;
}

const toError = (error: unknown) => (error instanceof Error ? error : new Error(String(error)));

const tooOld = () =>
    Promise.reject(
        new Error(
            'This sedge is too old to use MCP servers from a kind: update it (sedge update).',
        ),
    );

/** The host's MCP servers, or, with a daemon from before kinds could use them, ones that say so. */
export const mcpOf = (host: Host): McpServers =>
    host.mcp ?? { servers: tooOld, tools: tooOld, call: tooOld, read: tooOld };

/**
 * Sign-in settings as the kind gets them. The daemon passes each as the account's name, with its
 * provider and address when it knows them; the kind gets an `Account` whose `token()` asks the
 * daemon. `named` is the settings with plain names, for decoding; `apply` puts the accounts in.
 */
export const withAccounts = (
    raw: Record<string, unknown>,
    fields: ReadonlyArray<Field>,
    host: Host,
) => {
    const named: Record<string, unknown> = { ...raw };
    const accounts: Record<string, Account> = {};
    for (const field of fields) {
        const value = raw[field.name];
        if (!field.account || value === undefined || value === null) continue;
        const ref =
            typeof value === 'string'
                ? { account: value }
                : (value as { account: string; provider?: string; address?: string });
        const provider =
            field.account.find((p) => p.name === ref.provider) ??
            (!field.anyProvider && field.account.length === 1 ? field.account[0] : undefined);
        // An account with a provider the kind doesn't list (`any`): the scopes it was given.
        const scopes = provider?.scopes ?? [];
        accounts[field.name] = {
            name: ref.account,
            provider: ref.provider ?? provider?.name ?? '',
            ...(ref.address ? { address: ref.address } : {}),
            token: () =>
                host.accessToken
                    ? host.accessToken(ref.account, scopes)
                    : Promise.reject(
                          new Error(
                              'This sedge is too old to sign in to accounts: update it (sedge update).',
                          ),
                      ),
            refused: () => host.tokenRefused?.(ref.account),
        };
        named[field.name] = ref.account;
    }
    return { named, apply: <S>(settings: S): S => ({ ...settings, ...accounts }) };
};

const given = (value: unknown) => value !== undefined && value !== null && value !== '';

/**
 * A sign-in setting and the setting it can be given instead of: why they can't be used as they
 * are, when they can't. `secretsLater` is for a check made before secrets are typed: a missing
 * secret may still come.
 */
export const insteadProblem = (
    fields: ReadonlyArray<Field>,
    raw: Readonly<Record<string, unknown>>,
    { secretsLater = false }: { readonly secretsLater?: boolean } = {},
) => {
    for (const field of fields) {
        if (!field.instead) continue;
        const other = fields.find((f) => f.name === field.instead);
        const hasAccount = given(raw[field.name]);
        const hasOther = given(raw[field.instead]);
        if (hasAccount && hasOther)
            return `Give either ${field.name} (an account) or ${field.instead}, not both.`;
        if (!hasAccount && !hasOther && !(secretsLater && other?.secret))
            return `${field.instead} or ${field.name} (an account to sign in with) is needed.`;
    }
    return undefined;
};

/**
 * Keeps a file that came in: where the daemon keeps them, or, with a daemon from before it could,
 * in a temporary folder.
 */
export const saveFile = async (host: Host, name: string, data: Uint8Array): Promise<string> => {
    if (host.save) return host.save(name, data);
    const { mkdtemp, writeFile } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join, basename } = await import('node:path');
    const path = join(await mkdtemp(join(tmpdir(), 'sedge-received-')), basename(name) || 'file');
    await writeFile(path, data);
    return path;
};

/** Something a kind can do when the agent asks, and the inputs it takes. */
export interface ActionInfo {
    readonly name: string;
    readonly description: string;
    readonly fields: ReadonlyArray<Field>;
}

export interface Running {
    readonly stop: () => Promise<void>;
    /** Does one of the kind's actions: what happened, in a line for the agent. */
    readonly act?: (action: string, input: Record<string, unknown>) => Promise<string>;
    readonly deliver?: (reply: Reply, to?: string) => Promise<Delivered>;
    readonly invite?: (code: string) => Promise<string>;
    readonly working?: (to?: string) => Promise<void>;
}

export interface Plugin {
    readonly sedge: 1;
    readonly kind: 'signal' | 'channel';
    readonly name: string;
    readonly summary: string;
    readonly fields: ReadonlyArray<Field>;
    /** What it can do when the agent asks (publish a message, post to a channel). */
    readonly actions?: ReadonlyArray<ActionInfo>;
    /** Checks settings (secrets may be left out); an error message, or undefined when fine. */
    readonly check: (settings: Record<string, unknown>) => string | undefined;
    readonly start: (settings: Record<string, unknown>, host: Host) => Running;
}

function inputFor(ast: SchemaAST.AST): Pick<Field, 'input' | 'choices'> {
    if (SchemaAST.isBoolean(ast)) return { input: 'flag' };
    if (SchemaAST.isNumber(ast)) return { input: 'number' };
    if (
        SchemaAST.isArrays(ast) &&
        !ast.elements.length &&
        ast.rest.length === 1 &&
        SchemaAST.isString(ast.rest[0]!)
    )
        return { input: 'list' };
    if (SchemaAST.isLiteral(ast) && typeof ast.literal === 'string')
        return { choices: [ast.literal] };
    if (SchemaAST.isUnion(ast)) {
        const types = ast.types.filter((t) => !SchemaAST.isUndefined(t));
        if (types.length === 1) return inputFor(types[0]!);
        const choices = types.flatMap((t) =>
            SchemaAST.isLiteral(t) && typeof t.literal === 'string' ? [t.literal] : [],
        );
        if (choices.length && choices.length === types.length) return { choices };
    }
    return {};
}

export const fieldsOf = (settings: Fields): Array<Field> =>
    Object.entries(settings).map(([name, schema]) => ({
        name,
        description: SchemaAST.resolveDescription(schema.ast) ?? '',
        secret: SECRET in schema,
        optional: SchemaAST.isOptional(schema.ast),
        ...(SECRET in schema || ACCOUNT in schema ? {} : inputFor(schema.ast)),
        ...(ACCOUNT in schema
            ? { account: (schema as unknown as { [ACCOUNT]: ReadonlyArray<Provider> })[ACCOUNT] }
            : {}),
        ...(ACCOUNT_OPTIONS in schema
            ? optionsOf(
                  (schema as unknown as { [ACCOUNT_OPTIONS]: AccountOptions })[ACCOUNT_OPTIONS],
              )
            : {}),
    }));

const optionsOf = (options: AccountOptions) => ({
    ...(options.any ? { anyProvider: true } : {}),
    ...(options.instead ? { instead: options.instead } : {}),
});

/** The settings struct as a plain decoder: settings schemas need no services to decode. */
export const struct = (settings: Fields) =>
    Schema.Struct(settings) as unknown as Schema.Codec<Record<string, unknown>, unknown>;

export type Validate<F extends Fields> = (settings: Schema.Struct<F>['Type']) => void;

export const checker = <F extends Fields>(
    settings: F,
    fields: ReadonlyArray<Field>,
    validate?: Validate<F>,
) => {
    const decode = Schema.decodeUnknownExit(struct(settings));
    return (raw: Record<string, unknown>) => {
        // Secrets are typed by the user later; a stand-in lets the rest be checked now.
        const filled = { ...raw };
        for (const field of fields)
            if (field.secret && !(field.name in filled)) filled[field.name] = '•';
        const exit = decode(filled);
        if (Exit.isFailure(exit)) return Cause.pretty(exit.cause).split('\n')[0];
        // Secrets left out may be typed later; a sign-in setting given with its other half is not.
        const problem = insteadProblem(fields, raw, { secretsLater: true });
        if (problem) return problem;
        try {
            validate?.(exit.value as Schema.Struct<F>['Type']);
        } catch (error) {
            return error instanceof Error && error.message
                ? error.message
                : 'Check these settings.';
        }
        return undefined;
    };
};

/** The settings `start` gets, once a sign-in setting and its other half are checked. */
export const started = (raw: Record<string, unknown>, fields: ReadonlyArray<Field>) => {
    const problem = insteadProblem(fields, raw);
    if (problem) throw new Error(problem);
    return raw;
};

/**
 * An action, as a kind declares it: what it does (the agent reads this), the inputs it takes
 * (`field.*`, like settings), and `run`, which does it and says what happened.
 */
export interface ActionSpec<I extends Fields, A> {
    readonly description: string;
    readonly input: I;
    readonly run: (input: Settings<I>, settings: A) => Effect.Effect<string | void, unknown>;
}

/** The actions' descriptions, for sedge to show the agent. */
export const actionInfos = (
    actions?: Readonly<Record<string, { description: string; input: Fields }>>,
) =>
    actions
        ? Object.entries(actions).map(([name, action]) => ({
              name,
              description: action.description,
              fields: fieldsOf(action.input),
          }))
        : undefined;

/**
 * `act` for a running kind: checks the input against the action's fields, then runs it. A
 * mistake comes back as a message the agent can fix its call by.
 */
export const actor =
    <A>(actions: Readonly<Record<string, ActionSpec<Fields, A>>> | undefined, settings: A) =>
    async (name: string, input: Record<string, unknown>): Promise<string> => {
        const action = actions?.[name];
        if (!action) {
            throw new Error(
                `There is no action "${name}"; there are: ${Object.keys(actions ?? {}).join(', ') || 'none'}.`,
            );
        }
        const decoded = Schema.decodeUnknownExit(struct(action.input))(input);
        if (Exit.isFailure(decoded)) {
            throw new Error(`The input doesn't fit: ${Cause.pretty(decoded.cause).split('\n')[0]}`);
        }
        const exit = await Effect.runPromiseExit(
            action.run(decoded.value as Settings<Fields>, settings),
        );
        if (Exit.isFailure(exit)) {
            const reason = Cause.squash(exit.cause);
            throw reason instanceof Error ? reason : new Error(String(reason));
        }
        return exit.value || 'Done.';
    };

export const kitFor = (host: Host): Kit => ({
    memo: {
        get: (key) =>
            Effect.promise(() => host.memoGet(key)).pipe(Effect.map(Option.fromNullishOr)),
        set: (key, value) => Effect.promise(() => host.memoSet(key, value)),
    },
    status: (line) => Effect.sync(() => host.status(line)),
    save: (name, data) => Effect.promise(() => saveFile(host, name, data)),
    mcp: {
        servers: Effect.tryPromise({ try: () => mcpOf(host).servers(), catch: toError }),
        tools: (server) =>
            Effect.tryPromise({ try: () => mcpOf(host).tools(server), catch: toError }),
        call: (server, tool, args) =>
            Effect.tryPromise({ try: () => mcpOf(host).call(server, tool, args), catch: toError }),
        read: (server, uri) =>
            Effect.tryPromise({ try: () => mcpOf(host).read(server, uri), catch: toError }),
    },
});

/**
 * Runs `effect` again whenever it fails: after 2 s, then 4, 8 … up to 5 minutes, each with ±20%
 * jitter so many connections don't retry in step. A run that lasted a minute before failing
 * starts the count over. The status line says why, and when it tries again. Interruption (sedge
 * stopping the connection) ends it.
 */
export const resilient = <E>(host: Host, effect: Effect.Effect<void, E>) =>
    Effect.gen(function* () {
        let failures = 0;
        while (true) {
            const started = Date.now();
            const exit = yield* Effect.exit(effect);
            if (Exit.isSuccess(exit)) return;
            if (Cause.hasInterruptsOnly(exit.cause)) return yield* Effect.interrupt;
            failures = Date.now() - started > 60_000 ? 1 : failures + 1;
            const delay =
                Math.min(2_000 * 2 ** (failures - 1), 300_000) * (0.8 + Math.random() * 0.4);
            const reason = Cause.squash(exit.cause);
            host.status(
                `failed, retrying in ${Math.round(delay / 1000)}s: ${reason instanceof Error ? reason.message : String(reason)}`,
            );
            yield* Effect.sleep(delay);
        }
    });

export const defineSignal = <F extends Fields, I extends Record<string, Fields> = {}>(
    spec: SignalSpec<F, I>,
): Plugin => {
    const fields = fieldsOf(spec.settings);
    const decode = Schema.decodeUnknownSync(struct(spec.settings));
    const actions = spec.actions as
        | Readonly<Record<string, ActionSpec<Fields, Settings<F>>>>
        | undefined;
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
            const decoded = decode(named) as Settings<F>;
            spec.validate?.(decoded);
            const settings = apply(decoded);
            const fiber = Effect.runFork(
                resilient(
                    host,
                    Stream.runForEach(spec.watch(settings, kitFor(host)), (h) =>
                        Effect.promise(() => host.happened(h)),
                    ),
                ),
            );
            return {
                stop: () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => undefined),
                ...(actions ? { act: actor(actions, settings) } : {}),
            };
        },
    };
};

export const defineChannel = <F extends Fields, I extends Record<string, Fields> = {}>(
    spec: ChannelSpec<F, I>,
): Plugin => {
    const fields = fieldsOf(spec.settings);
    const decode = Schema.decodeUnknownSync(struct(spec.settings));
    const actions = spec.actions as
        | Readonly<Record<string, ActionSpec<Fields, Settings<F>>>>
        | undefined;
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
            const decoded = decode(named) as Settings<F>;
            spec.validate?.(decoded);
            const settings = apply(decoded);
            const kit: ChannelKit = {
                ...kitFor(host),
                claim: (code, account) => Effect.promise(() => host.claim(code, account)),
                happened: (happening) => Effect.promise(() => host.happened(happening)),
            };
            let current: Connection | undefined;
            const waiters: Array<(c: Connection) => void> = [];
            const ready = () =>
                current
                    ? Promise.resolve(current)
                    : new Promise<Connection>((resolve) => waiters.push(resolve));

            const fiber = Effect.runFork(
                resilient(
                    host,
                    Effect.scoped(
                        Effect.gen(function* () {
                            const connection = yield* spec.connect(settings, kit);
                            current = connection;
                            for (const wake of waiters.splice(0)) wake(connection);
                            yield* Stream.runForEach(connection.incoming, (event) =>
                                Effect.promise(() => host.received(event)),
                            );
                        }).pipe(Effect.ensuring(Effect.sync(() => (current = undefined)))),
                    ),
                ),
            );
            return {
                stop: () => Effect.runPromise(Fiber.interrupt(fiber)).then(() => undefined),
                ...(actions ? { act: actor(actions, settings) } : {}),
                deliver: async (reply, to) => Effect.runPromise((await ready()).deliver(reply, to)),
                invite: async (code) => (await ready()).invite(code),
                working: async (to) => {
                    const connection = current;
                    if (connection?.working)
                        await Effect.runPromise(Effect.ignore(connection.working(to)));
                },
            };
        },
    };
};

export const isPlugin = (value: unknown): value is Plugin =>
    typeof value === 'object' && value !== null && (value as { sedge?: unknown }).sedge === 1;

// ── Effect, through the kit ────────────────────────────────────────────────────────────────────

export { Duration, Effect, Option, Redacted, Schedule, Schema, Stream } from 'effect';
export type { Scope } from 'effect';

// ── Settings ───────────────────────────────────────────────────────────────────────────────────

/**
 * Settings fields. The description is what the user and the agent see when connecting, so write
 * it for a person. Wrap a field in `field.optional(...)` when it may be left out.
 */
export const field = {
    text: (description: string) => Schema.String.annotate({ description }),
    number: (description: string) => Schema.Number.annotate({ description }),
    flag: (description: string) => Schema.Boolean.annotate({ description }),
    list: (description: string) => Schema.Array(Schema.String).annotate({ description }),
    oneOf: <const V extends ReadonlyArray<string>>(values: V, description: string) =>
        Schema.Literals(values).annotate({ description }),
    /** Works on a `secret(...)` too: it stays secret, kept in the keychain when it's given. */
    optional: <S extends Schema.Top>(schema: S) => {
        const optional = Schema.optional(schema).annotate({
            description: SchemaAST.resolveDescription(schema.ast) ?? '',
        });
        if (ACCOUNT in schema)
            return Object.assign(optional, {
                [ACCOUNT]: (schema as unknown as { [ACCOUNT]: ReadonlyArray<Provider> })[ACCOUNT],
                [ACCOUNT_OPTIONS]:
                    (schema as unknown as { [ACCOUNT_OPTIONS]?: AccountOptions })[
                        ACCOUNT_OPTIONS
                    ] ?? {},
            });
        return SECRET in schema ? Object.assign(optional, { [SECRET]: true as const }) : optional;
    },
};

// ── Helpers for watching ───────────────────────────────────────────────────────────────────────

/**
 * Runs `check` now and then every `every`, and reports what each check found: the usual shape of
 * a signal. Give each happening a `key` so one seen before isn't reported again.
 */
export const poll = <E>(
    every: Duration.Input,
    check: Effect.Effect<Iterable<Happening>, E>,
): Stream.Stream<Happening, E> =>
    Stream.fromEffectSchedule(check, Schedule.spaced(every)).pipe(
        Stream.flatMap((found) => Stream.fromIterable(found)),
    );

/** GETs (or sends `init`) and parses the JSON answer; anything but a 2xx fails with its status. */
export const fetchJson = <A = unknown>(
    url: string | URL,
    init?: RequestInit,
): Effect.Effect<A, Error> =>
    Effect.tryPromise({
        try: async () => {
            const response = await fetch(url, init);
            if (!response.ok) {
                const body = await response.text().catch(() => '');
                throw new Error(
                    `${response.status} ${response.statusText}${body ? `: ${body.slice(0, 200)}` : ''}`,
                );
            }
            return (await response.json()) as A;
        },
        catch: (error) => (error instanceof Error ? error : new Error(String(error))),
    });
