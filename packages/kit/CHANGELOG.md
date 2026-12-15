# @sedge-hq/kit

## 0.9.0

### Minor Changes

- [#118](https://github.com/sedge-hq/sedge/pull/118) [`f09e809`](https://github.com/sedge-hq/sedge/commit/f09e8097f9c3af425d08ae5e0eb1728b5eadffa4) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Describe switches, choices, numbers and lists to the setup form. Share a bounded receiver for local network events and release timers cleanly when a signal stops.

## 0.8.0

### Minor Changes

- [#89](https://github.com/sedge-hq/sedge/pull/89) [`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - A channel on the user's own account can hand sedge a message from someone else with `contact: { name, trusted }`: sedge answers them in a conversation of their own and keeps approvals with the user. `kit.happened` lets a channel report what it only watches, as a signal would. Kinds that bundle a dependency which reads files beside its code (WASM, say) now load.

## 0.7.0

### Minor Changes

- [#51](https://github.com/sedge-hq/sedge/pull/51) [`c0e8708`](https://github.com/sedge-hq/sedge/commit/c0e870800ce40c01052a326f821824b0b1959d90) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Reply to a message on Telegram, or in its thread on Slack, and sedge gets that message with yours,
  so "what was this about?" says what "this" is: the whole message as it was sent, which agent sent
  it, its files, and on Telegram the part you selected. A reply to a message written by a run woken by
  outside content (an email, say) keeps that run's stricter approval rules.
  
  If you use Telegram or Slack, install the new version of its package too: `sedge install telegram`
  or `sedge install slack`. Channels made with the kit can do the same: return the ids of the messages
  `deliver` sent, and pass `repliedTo` with a message.

## 0.6.0

### Minor Changes

- [`b043cd3`](https://github.com/sedge-hq/sedge/commit/b043cd342f4388912fbd5bd499daeb6e23c673ea) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Sign in to GitHub and Slack, and to any OAuth 2 service of your own, the way you sign in to Google
  and Microsoft.
  
  - `@sedge-hq/oauth` has `github` and `slack` providers. GitHub's tokens don't expire and come
    without a refresh token, so sedge keeps the token itself in the keychain. Slack's account is
    **you, not a bot**: Slack gives apps that sign in on a computer user tokens only. Providers can
    now name the sign-in parameter for scopes and their separator, where the token sits in the
    answer, a fixed loopback port, and an address to ask who signed in when there's no ID token.
  - The `github` and `github-ci` signals take a GitHub `account` instead of a pasted `token`.
  - The `slack` channel takes an `account` instead of the bot token: sedge then reads and posts as
    you, in your DM with yourself. Socket Mode still needs the app-level token.
  - The web signals take an `account` with any provider, your own included, and send its token as
    `Authorization: Bearer`.
  - `sign_in` takes `custom`: any OAuth 2 service's endpoints and scopes, with your own client ID.
  - The kit's `account(description, providers, { any, instead })` takes any provider's account, or
    stands in for a pasted token (exactly one of the two); `account.refused()` tells sedge the
    provider answered 401, and the account asks to be signed in to again when it can't be renewed.
  
  Existing connections with tokens keep working as they are.

## 0.5.0

### Minor Changes

- [`e7db0f8`](https://github.com/sedge-hq/sedge/commit/e7db0f89b74df463c184aac64b20edc6c30b2f24) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `account(description, providers)` is a sign-in setting: the user signs in once to an account with
  one of the providers, and the kind gets an `Account` whose `token()` is a current access token for
  the scopes it declared, refreshed by sedge. Kinds never see refresh tokens.

## 0.4.0

### Minor Changes

- [`c274579`](https://github.com/sedge-hq/sedge/commit/c2745791e05a41344f26bfa319c8035f907eaaad) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Kinds can declare `actions` the agent calls (each with a description, typed `input` fields and a
  `run`), and hand over files that came in: `kit.save(name, bytes)` keeps one and gives its path,
  for a message's or happening's `files`.

### Patch Changes

- [`cc74df4`](https://github.com/sedge-hq/sedge/commit/cc74df4cba14c54693edc9194a6abb89275bf2d9) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Updated dependencies: pi 1.7.0 (and pi-durable with it), Effect 4.1.7, and mqtt 5.17.0.

## 0.3.3

### Patch Changes

- [`ddceba7`](https://github.com/sedge-hq/sedge/commit/ddceba756e262824740f5827d20e84fceb62ecf4) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Updated READMEs: each package's settings, the details its events carry for sedge's `when`
  conditions, and in the kit, optional secrets and putting a happening's data in `details`.

## 0.3.2

### Patch Changes

- [`6578312`](https://github.com/sedge-hq/sedge/commit/65783129c655d5296ae08b5c99c3dae0b027dcb1) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `field.optional(secret(...))` stays a secret: it's typed into a hidden field and kept in the
  keychain, and your code gets it as a plain string. Before, wrapping a secret made it an ordinary
  setting.

## 0.3.1

### Patch Changes

- [`0e1ad34`](https://github.com/sedge-hq/sedge/commit/0e1ad34725d723fa8941b241e2f52ddb01997772) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - New official packages: `@sedge-hq/slack`, a second channel over Socket Mode (DMs, buttons, files, pairing by code); `@sedge-hq/github`, with `github-ci` for failing Actions runs and `github` for reviews asked of you, assignments and mentions; and `@sedge-hq/web`, with `web-page` for pages whose text changes and `feed` for new posts on RSS and Atom feeds. MCP servers that sign in with OAuth now work in the daemon too, using the sign-in you did in the TUI. A signal's `every` can depend on its settings.

## 0.3.0

### Minor Changes

- [`710b528`](https://github.com/sedge-hq/sedge/commit/710b528aaa90b6de0c39797b3964a7d02eb6c35c) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `@sedge-hq/kit` is plain TypeScript now: a signal is `every` plus an `async check` (or an async generator for sources that push), a channel is an `async connect` returning plain functions, and secrets arrive as strings. Effect still runs everything underneath (settings decoding, retries, clean stops), and failures now retry with exponential, jittered backoff from 2 seconds to 5 minutes, saying when in the status line. The Effect API moves to `@sedge-hq/kit/effect`. Telegram is rewritten on the plain API, as the example to copy.

## 0.2.0

### Minor Changes

- [`7911183`](https://github.com/sedge-hq/sedge/commit/79111832712f12ecc90e6b76da4797eb749f7722) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Channels and signals import everything from `@sedge-hq/kit`: it hands you Effect's `Effect`, `Stream`, `Schedule`, `Schema`, `Option`, `Redacted` and `Duration`, plus `field.*` settings, `poll(every, check)` and `fetchJson`, so a package needs no `effect` dependency of its own. Community packages: anything tagged `sedge-kit` on npm shows up when you ask sedge to look (`find_packages`), and installing one says plainly that sedge didn't review it. The docs explain how to publish your own.

## 0.1.1

### Patch Changes

- [`1e6f7ca`](https://github.com/sedge-hq/sedge/commit/1e6f7ca8cf86ca52efb50a7c16d497cc19b4a5c7) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The npm pages show the logo, the diagram and working links, point at sedge.sh, and the kit and Telegram packages have READMEs of their own.

## 0.1.0

### Minor Changes

- [`101562a`](https://github.com/sedge-hq/sedge/commit/101562a30377f2f53d2dde2cd8f1c2851be417fd) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Channels and signals. A channel is how sedge and you talk (Telegram first); a signal wakes it when something happens elsewhere, with your instruction for what to do then. Ask in the TUI ("set up telegram", "tell me when my CI fails"): sedge installs the package, asks for secrets in a hidden field and keeps them in your OS keychain, and pairs your account with a one-time invite link. Channels show "typing…" while sedge works, and its messages can carry buttons and files. Write your own with `defineSignal` and `defineChannel` from `@sedge-hq/kit`.
  
  The daemon's agent now runs on pi-durable: every conversation lives in SQLite, a run cut short by a crash or restart resumes where it stopped, and an event that arrives twice is answered once. Under it all are the always-on pieces: an inbox that answers queued events together, timers the agent sets itself, memory files, an outbox with retries, and approvals for risky tool calls that you answer from your phone.
