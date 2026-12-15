# @sedge-hq/slack

## 0.5.0

### Minor Changes

- [#118](https://github.com/sedge-hq/sedge/pull/118) [`f09e809`](https://github.com/sedge-hq/sedge/commit/f09e8097f9c3af425d08ae5e0eb1728b5eadffa4) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Watch one Slack channel for messages, thread replies, edits, reactions, pins, membership and channel changes, or an opt-in slash command. Share one Socket Mode connection with the paired bot.

- [#132](https://github.com/sedge-hq/sedge/pull/132) [`898a098`](https://github.com/sedge-hq/sedge/commit/898a098d6be32c687fd60599cdcb68f82d9c2204) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Turn on **Include replies** for a Slack channel to follow replies to the 15 most recent posts. Sedge catches up on those threads after a restart. To keep following a single conversation, paste its message link instead.

### Patch Changes

- [#123](https://github.com/sedge-hq/sedge/pull/123) [`834bafa`](https://github.com/sedge-hq/sedge/commit/834bafa68ce9499d3ba828d302984313b4ef4cf3) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Paste a Slack or Discord link to follow a conversation. Catch up on replies in one Slack thread after a restart. Compare up to 32 readings with different formats and thresholds on one meter. Inbox shows what changed first, even in a narrow window.

- [#120](https://github.com/sedge-hq/sedge/pull/120) [`caf5100`](https://github.com/sedge-hq/sedge/commit/caf5100dc543aba5f865e287b48654314935240e) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Search for “site down” to get an alert when a website goes offline or recovers. Searching for “low battery” or “Slack mentions” preselects that event when you set up a new watch. Choose a different event under **Events** or keep the suggestion.
- Updated dependencies [[`f09e809`](https://github.com/sedge-hq/sedge/commit/f09e8097f9c3af425d08ae5e0eb1728b5eadffa4), [`d123fc7`](https://github.com/sedge-hq/sedge/commit/d123fc7514065748fece87bdcbce6fb991747aa0)]:
  - @sedge-hq/kit@0.9.0
  - @sedge-hq/oauth@0.4.0

## 0.4.2

### Patch Changes

- Updated dependencies [[`2191b9b`](https://github.com/sedge-hq/sedge/commit/2191b9bf583cb035b6a7d8edf0f4090ccedcfb7c)]:
  - @sedge-hq/oauth@0.3.0

## 0.4.1

### Patch Changes

- Updated dependencies [[`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010)]:
  - @sedge-hq/kit@0.8.0
  - @sedge-hq/oauth@0.2.2

## 0.4.0

### Minor Changes

- [#51](https://github.com/sedge-hq/sedge/pull/51) [`c0e8708`](https://github.com/sedge-hq/sedge/commit/c0e870800ce40c01052a326f821824b0b1959d90) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Reply to a message on Telegram, or in its thread on Slack, and sedge gets that message with yours,
  so "what was this about?" says what "this" is: the whole message as it was sent, which agent sent
  it, its files, and on Telegram the part you selected. A reply to a message written by a run woken by
  outside content (an email, say) keeps that run's stricter approval rules.
  
  If you use Telegram or Slack, install the new version of its package too: `sedge install telegram`
  or `sedge install slack`. Channels made with the kit can do the same: return the ids of the messages
  `deliver` sent, and pass `repliedTo` with a message.

### Patch Changes

- Updated dependencies [[`c0e8708`](https://github.com/sedge-hq/sedge/commit/c0e870800ce40c01052a326f821824b0b1959d90)]:
  - @sedge-hq/kit@0.7.0
  - @sedge-hq/oauth@0.2.1

## 0.3.0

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

### Patch Changes

- Updated dependencies [[`b043cd3`](https://github.com/sedge-hq/sedge/commit/b043cd342f4388912fbd5bd499daeb6e23c673ea)]:
  - @sedge-hq/kit@0.6.0
  - @sedge-hq/oauth@0.2.0

## 0.2.1

### Patch Changes

- Updated dependencies [[`e7db0f8`](https://github.com/sedge-hq/sedge/commit/e7db0f89b74df463c184aac64b20edc6c30b2f24)]:
  - @sedge-hq/kit@0.5.0

## 0.2.0

### Minor Changes

- [`c274579`](https://github.com/sedge-hq/sedge/commit/c2745791e05a41344f26bfa319c8035f907eaaad) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Files you send the bot in a DM are saved for the agent (add the `files:read` scope), and a `post`
  action lets the agent post in channels the bot is in, behind your permissions.

### Patch Changes

- Updated dependencies [[`c274579`](https://github.com/sedge-hq/sedge/commit/c2745791e05a41344f26bfa319c8035f907eaaad), [`cc74df4`](https://github.com/sedge-hq/sedge/commit/cc74df4cba14c54693edc9194a6abb89275bf2d9)]:
  - @sedge-hq/kit@0.4.0

## 0.1.2

### Patch Changes

- Updated dependencies [[`ddceba7`](https://github.com/sedge-hq/sedge/commit/ddceba756e262824740f5827d20e84fceb62ecf4)]:
  - @sedge-hq/kit@0.3.3

## 0.1.1

### Patch Changes

- Updated dependencies [[`6578312`](https://github.com/sedge-hq/sedge/commit/65783129c655d5296ae08b5c99c3dae0b027dcb1)]:
  - @sedge-hq/kit@0.3.2

## 0.1.0

### Minor Changes

- [`0e1ad34`](https://github.com/sedge-hq/sedge/commit/0e1ad34725d723fa8941b241e2f52ddb01997772) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - New official packages: `@sedge-hq/slack`, a second channel over Socket Mode (DMs, buttons, files, pairing by code); `@sedge-hq/github`, with `github-ci` for failing Actions runs and `github` for reviews asked of you, assignments and mentions; and `@sedge-hq/web`, with `web-page` for pages whose text changes and `feed` for new posts on RSS and Atom feeds. MCP servers that sign in with OAuth now work in the daemon too, using the sign-in you did in the TUI. A signal's `every` can depend on its settings.

### Patch Changes

- Updated dependencies [[`0e1ad34`](https://github.com/sedge-hq/sedge/commit/0e1ad34725d723fa8941b241e2f52ddb01997772)]:
  - @sedge-hq/kit@0.3.1
