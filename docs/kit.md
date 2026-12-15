---
title: The kit
description: Write your own channel or signal with @sedge-hq/kit.
---

[`@sedge-hq/kit`](https://github.com/sedge-hq/sedge/blob/main/packages/kit) is how channels and
signals are written: plain TypeScript, `async` functions and the values you'd expect. A module's
default export is a kind, made with `defineSignal(...)` or `defineChannel(...)`.

The kit does the hard parts for you:

- it checks settings against what you declared, and keeps secrets out of files;
- it retries what fails, backing off from 2 seconds to 5 minutes with jitter, and says why in the status line;
- it stops your code cleanly, and drops anything reported twice.

Underneath it is [Effect](https://effect.website), and
[`@sedge-hq/kit/effect`](#writing-it-with-effect) is the same kit for those who want to write
Effect themselves.

## A signal

```ts
import { defineSignal, field, secret } from '@sedge-hq/kit';

interface Runs {
    readonly workflow_runs: ReadonlyArray<{ id: number; name: string; html_url: string }>;
}

export default defineSignal({
    name: 'ci', // lowercase; what `connect` calls the kind
    summary: 'GitHub Actions runs that fail on a branch',
    settings: {
        repo: field.text('owner/name'),
        branch: field.optional(field.text('Default: main')),
        token: secret('A GitHub token that can read Actions'),
    },
    every: '1 minute',
    check: async ({ repo, branch = 'main', token }, kit) => {
        const { workflow_runs } = await kit.fetchJson<Runs>(
            `https://api.github.com/repos/${repo}/actions/runs?branch=${branch}&status=failure&per_page=5`,
            { headers: { authorization: `Bearer ${token}` } },
        );
        return workflow_runs.map((run) => ({
            text: `CI failed on ${branch}: ${run.name}`,
            key: String(run.id), // reported once, however often it's seen
            details: { url: run.html_url },
        }));
    },
});
```

`check` runs now and then every `every`, and returns what it found. Each **happening** is:

| Field     | What                                                                                      |
| --------- | ----------------------------------------------------------------------------------------- |
| `text`    | What the agent reads. Short and plain: "CI failed on main: lint (run 812)".               |
| `key`     | Optional. An id for this happening; one with a key sedge has seen is dropped.             |
| `details` | Optional. The data, as JSON: shown to the agent below the text, and what conditions read. |

When events have stable IDs, use each ID as the `key`. Then `check` can return everything
that matches. sedge skips a delivery it already handled on that connection, including
after a restart. This happens before filtering, running a fixed action or starting a workflow.

When you poll a value, compare it to the last reading in `kit.memo` and omit `key` on a
change. Using the value as the ID would hide a second outage after a recovery.

Put the data in `details` as fields, with numbers as numbers: `{ room: 'kitchen', temperature:
31.5 }`, not a sentence. The user can then quiet your signal with a condition on them
(`temperature > 30 and room = kitchen`), and `match`, `ignore`, `throttle`, `batch` and `triage`
work on any signal without you writing them. See
[Filtering, throttling and triage](./channels-and-signals.md#filtering-throttling-and-triage).

For a source that pushes instead (a socket, a stream), write `watch` as an async generator and
`yield` each happening; stop when `kit.signal` aborts:

```ts
watch: async function* ({ url }, kit) {
    for await (const line of follow(url, kit.signal)) yield { text: line };
},
```

## A channel

```ts
import { defineChannel, secret } from '@sedge-hq/kit';

export default defineChannel({
    name: 'my-chat',
    summary: 'my chat app: message sedge from anywhere',
    settings: { token: secret('The bot token') },
    connect: async ({ token }, kit) => {
        const client = await login(token, kit.signal);
        return {
            listen: async () => {
                for await (const message of client.messages()) {
                    await kit.receive({
                        type: 'message',
                        from: message.chat,
                        text: message.text,
                        key: message.id,
                    });
                }
            },
            deliver: async (reply, to) => client.send(to ?? client.me, reply.text),
            invite: (code) => `https://chat.example/bot?start=${code}`,
            working: async (to) => client.typing(to),
        };
    },
});
```

`connect` logs in and returns the connection. `listen` runs until `kit.signal` aborts. If it
throws, or `connect` does, sedge connects again with the same backoff, and the status line says
why.

A channel must:

- **Pair through invites.** When someone sends a code from your `invite` link, call
  `kit.claim(code, account)`. If it returns true, that account is the user's: remember it in
  `kit.memo`. Ignore everyone else completely.
- **Deliver replies.**
    - `reply.text` is Markdown: render it, or fall back to plain text.
    - `reply.choices` are buttons; send a pick back with `kit.receive({ type: 'picked', from, value })`.
    - `reply.files` are local paths.
    - `to` is the `from` of the message being answered, or undefined for the user's usual chat.
    - Return the ids of the messages it became, each unique on your channel (a chat's id in front,
      where messages are counted per chat), if the user can reply to one.
- **Say who wrote**, on a channel that is the user's own account (WhatsApp, iMessage): a message
  from someone else the user let talk to sedge carries `contact: { name, trusted }`. sedge answers
  them in a conversation of their own, at `from`, and keeps approvals and buttons with the user;
  `trusted: false` (anyone may write) makes their words untrusted. A chat the channel only watches
  goes to `kit.happened` instead, as a signal's event would.
- **Say what they reply to**, where your platform shows replies: `repliedTo: { id, text, fromUser,
  selected }` with the message. `id` is the one `deliver` gave back, by which sedge finds what it
  sent; `text` is for a message it has no record of, `fromUser` for one of the user's own, and
  `selected` for the part they quoted.
- **Give events a `key`** (the platform's message id), so a message redelivered after a crash is
  answered once.
- **Hand over files the user sends.** Download each, keep it with `kit.save(name, bytes)`, which
  returns its path, and pass `files: [{ path, name, type }]` with the message (`text` may be empty
  then). A signal's happenings can carry `files` the same way: a camera's snapshot.

[`@sedge-hq/telegram`](https://github.com/sedge-hq/sedge/blob/main/packages/telegram/src/telegram.ts)
is the reference channel, written this way.

## Actions

A kind can also do things when the agent asks: publish to a topic, post in a channel. Declare
them in `actions`, each with a description the agent reads, its `input` fields (like settings), and
`run`, which gets the input, your settings and the kit, and says what happened:

```ts
export default defineSignal({
    name: 'lamp',
    summary: 'my desk lamp',
    settings: { token: secret('The lamp API token') },
    every: '1 minute',
    check: async () => [],
    actions: {
        color: {
            description: 'Set the lamp to a color.',
            input: { color: field.oneOf(['red', 'green', 'off'], 'The color') },
            run: async ({ color }, { token }, kit) => {
                await kit.fetchJson('https://lamp.local/api', {
                    method: 'POST',
                    headers: { authorization: `Bearer ${token}` },
                    body: JSON.stringify({ color }),
                });
                return `The lamp is ${color}.`;
            },
        },
    },
});
```

The agent calls one with its `act` tool. The input is checked against the fields first, and a
mistake goes back to the agent to fix. A call goes through the user's permissions like any tool
that changes something: unwatched runs ask first unless they allow it. Actions show in `channels`
and `signals`, and only those of running connections reach the agent.

## Accounts

A kind that needs someone's Google or Microsoft account (or any OAuth provider's) takes it with
`account(...)`: the providers it accepts, each with the scopes it needs. The user signs in once
([Accounts](./accounts.md)) and names the account in the setting; your code gets an `Account` with
the provider, the address, and `token()`, a current access token the daemon refreshes for you. You
never see a refresh token, and you only get tokens for the scopes you declared.

```ts
import { account, defineSignal } from '@sedge-hq/kit';
import { google, microsoft, SCOPES } from '@sedge-hq/oauth';

export default defineSignal({
    name: 'unread',
    summary: 'unread mail',
    settings: {
        login: account('Your Google or Microsoft account', [
            google([SCOPES.gmail]),
            microsoft([SCOPES.outlookImap]),
        ]),
    },
    every: '5 minutes',
    check: async ({ login }) => {
        const token = await login.token();
        // … call the API with `Bearer ${token}`
        return [];
    },
});
```

`@sedge-hq/oauth` has `google`, `microsoft`, `github` and `slack` (as the user: Slack gives apps on
a computer user tokens only), and `SCOPES` for what kinds commonly ask. `defineProvider` describes
any other provider: its endpoints and extra sign-in parameters, whether it takes PKCE, the redirect
host (`loopback`) and a fixed `port` if it wants one, how early to refresh (`refreshBefore`, in
seconds), how long a token lasts when it doesn't say (`lifetime`), whether a refresh asks for the
scopes again (`scopeOnRefresh`, which Microsoft needs), the sign-in parameter for scopes and what
goes between them (`scopeParam`, `scopeSeparator`: Slack's `user_scope`, with commas), where the
token sits in the token answer (`tokenPath`: Slack's `authed_user`), and, for a provider without an
ID token, an `identity` address to ask who signed in (`{ url, address: ['{login}'] }`). A token that
comes without a lifetime or a refresh token is kept as it is. Give `clientId` when
you've registered an app with the provider; otherwise users bring their own.

Two options shape the setting:

- `account(description, [], { any: true })` takes an account with any provider, the user's own
  OAuth service included; its token has the scopes the account was signed in with. The web signals
  use it to send a Bearer token.
- `account(description, providers, { instead: 'token' })` lets the account stand in for another
  setting (a pasted `token`): make both optional, and sedge wants exactly one of the two, and
  doesn't ask for the token when the account is given.

When the provider answers 401, call `account.refused()`: a token that renews is renewed next time,
and one that can't marks the account as needing signing in again, which the user sees.

## A workflow

A package can also ship [workflows](./workflows.md): what happens to an event, step by step.
`defineWorkflow` says what it asks the user (with `field.*`, as for settings) and builds the graph
from the answers:

```ts
import { defineWorkflow, field } from '@sedge-hq/kit';

export default defineWorkflow({
    name: 'ci-pager',
    summary: 'Failed CI runs: decide how bad, and page on-call for an outage',
    settings: {
        signal: field.text('The signal for your CI'),
        quiet: field.optional(field.number('Minutes between pages (default 10)')),
    },
    build: ({ signal, quiet }) => ({
        nodes: {
            start: { type: 'start', signal },
            how: {
                type: 'decide',
                question: 'An outage, or can it wait?',
                answers: ['outage', 'later'],
            },
            hush: { type: 'throttle', every: `${quiet ?? 10}m` },
            page: { type: 'notify', text: 'Outage: {{event.text}}' },
        },
        edges: [
            { from: 'start', to: 'how' },
            { from: 'how', out: 'outage', to: 'hush' },
            { from: 'hush', to: 'page' },
        ],
    }),
});
```

List the module under `"workflows"` in package.json (beside `"plugins"`). After `sedge install`,
the app's New workflow offers it, and sedge can add it (`add_workflow`); either way the user sees it
before it's saved, and can change it like any workflow. Keep secrets out: a workflow is kept in
config.json.

## The kit

| Name                                                | What                                                                       |
| --------------------------------------------------- | -------------------------------------------------------------------------- |
| `field.text`, `.number`, `.flag`, `.list`, `.oneOf` | Settings, each with a description the user sees.                           |
| `field.optional(field)`                             | A setting that may be left out; `field.optional(secret(…))` stays secret.  |
| `account(description, providers, options?)`         | An account the user signed in to; `.token()` gives a current access token. |
| `secret(description)`                               | Typed into a hidden field, kept in the keychain, given to you as a string. |
| `kit.fetchJson(url, init?)`                         | `fetch` that parses JSON and throws on anything but a 2xx.                 |
| `kit.memo.get(key)`, `.set(key, value)`             | Small values kept across restarts: a cursor, the paired accounts.          |
| `kit.status(line)`                                  | One line on how it's doing, shown in `channels` and `signals`.             |
| `kit.signal`                                        | Aborted when sedge stops it: pass it to `fetch`, check it in loops.        |
| `kit.sleep(duration)`                               | Waits (`'5 seconds'`, `'1 minute'`, or ms); ends early on stop.            |
| `kit.receive(event)`                                | Channels: hand sedge a message or a pick.                                  |
| `kit.claim(code, account)`                          | Channels: pair the account that sent this invite code.                     |
| `kit.happened(happening)`                           | Channels: an event from a chat it only watches, like a signal's.           |
| `kit.save(name, bytes)`                             | Keep a file that came in where sedge keeps them; its path, for `files`.    |
| `kit.mcp.call(server, tool, args?)`                 | Call a tool of one of the user's MCP servers, named as in `mcp.json`.      |
| `kit.mcp.read(server, uri)`, `.tools(server)`       | Read a server's resource as text; list a server's tools.                   |
| `kit.mcp.servers()`                                 | The user's MCP servers, and how each is doing.                             |

Setting descriptions are what the agent and the user see when connecting. Explain where
to find the value and what happens if it is left blank. Use `field.oneOf` to offer choices,
`field.flag` for a yes or no, `field.number` for quantities and `field.list` for a list of
strings. Keep codes and channel IDs as text so they retain all their digits.

For settings that depend on one another, add a synchronous `validate(settings)` to
`defineSignal` or `defineChannel`. Throw an `Error` with a short correction, for example
“Choose a minimum below the maximum.” The kit checks before saving and on startup.
The agent can also check before asking for secrets. Credentials are redacted and can
be placeholders. Leave credential checks and network requests to `watch` or `connect`.

For local device receivers, `@sedge-hq/kit/listener` exports `receiverFields(port)`
and `receiver(settings, port)`. Use the returned host and port, then call `accepts` on
each sender’s address. These default to loopback and require a list of allowed devices on
a private network. `deliveries(kit.signal)` lets a callback pass work to a signal iterator.
Await `offer(item)` before telling a sender its delivery succeeded. A full or stopped
queue returns false so the sender can retry. See the [SMTP example](https://github.com/sedge-hq/sedge/blob/main/packages/mail/src/smtp.ts).

## Writing it with Effect

`@sedge-hq/kit/effect` is the same kit with Effect showing: settings are Schemas, a signal's
`watch` returns a `Stream`, and a channel's `connect` is a scoped `Effect`. It hands you
`Effect`, `Stream`, `Schedule`, `Schema` and friends, so your package still depends on the kit
alone and runs on the Effect version sedge has.

```ts
import { defineSignal, Effect, field, poll } from '@sedge-hq/kit/effect';

export default defineSignal({
    name: 'heartbeat',
    summary: 'a beat every few minutes',
    settings: { label: field.text('What to call it') },
    watch: ({ label }) => poll('5 minutes', Effect.succeed([{ text: `${label}: beat` }])),
});
```

Actions work the same way, with `run(input, settings)` returning an `Effect` of what happened;
`kit.save(name, bytes)` is an `Effect` of the file's path, and `kit.mcp`'s calls are `Effect`s too.

## Publish your own

A package is an npm package whose `package.json` lists its kinds and carries the `sedge-kit`
keyword, so `find_packages` finds it:

```json
{
    "name": "sedge-rss",
    "version": "1.0.0",
    "type": "module",
    "keywords": ["sedge-kit"],
    "sedge": { "plugins": ["./src/rss.ts"], "workflows": ["./src/ci-pager.ts"] },
    "dependencies": { "@sedge-hq/kit": "^0.3.0" }
}
```

- Ship the TypeScript source. sedge bundles connectors with their dependencies on first use.
- Depend on `@sedge-hq/kit` alone.
- Try it before publishing: `sedge install ./path/to/sedge-rss` installs the folder as it would be
  published.
- Then `npm publish`, and anyone can `sedge install sedge-rss`.
