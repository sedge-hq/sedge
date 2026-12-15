# @sedge-hq/web

## 0.4.0

### Minor Changes

- [#118](https://github.com/sedge-hq/sedge/pull/118) [`f09e809`](https://github.com/sedge-hq/sedge/commit/f09e8097f9c3af425d08ae5e0eb1728b5eadffa4) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Add private chat and room watchers for Matrix, Mattermost, Rocket.Chat and Zulip. Follow weather forecasts, service incidents, Bluesky posts, npm releases and Home Assistant devices. Find feeds from blog links and read JSON Feed. Report stream interruptions and resume server-sent events from the last delivered message.

### Patch Changes

- [#124](https://github.com/sedge-hq/sedge/pull/124) [`23f14ef`](https://github.com/sedge-hq/sedge/commit/23f14efdd3d8d5b791d0df6c2709375ae000055d) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Start a new Matrix room watch without replaying earlier messages, even if you just removed and added the same room. Restarting an existing watch still catches up on missed posts.

- [#137](https://github.com/sedge-hq/sedge/pull/137) [`b4dfdd7`](https://github.com/sedge-hq/sedge/commit/b4dfdd7f0901de949bd34d459c5c70d37e96bcb2) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Skip redelivered events before sending a fixed alert, starting a workflow or replacing a pending wake. Page, folder, command and MCP watches can report a change again when the same condition returns.

- [#120](https://github.com/sedge-hq/sedge/pull/120) [`caf5100`](https://github.com/sedge-hq/sedge/commit/caf5100dc543aba5f865e287b48654314935240e) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Search for “site down” to get an alert when a website goes offline or recovers. Searching for “low battery” or “Slack mentions” preselects that event when you set up a new watch. Choose a different event under **Events** or keep the suggestion.
- Updated dependencies [[`f09e809`](https://github.com/sedge-hq/sedge/commit/f09e8097f9c3af425d08ae5e0eb1728b5eadffa4)]:
  - @sedge-hq/kit@0.9.0

## 0.3.2

### Patch Changes

- Updated dependencies [[`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010)]:
  - @sedge-hq/kit@0.8.0

## 0.3.1

### Patch Changes

- Updated dependencies [[`c0e8708`](https://github.com/sedge-hq/sedge/commit/c0e870800ce40c01052a326f821824b0b1959d90)]:
  - @sedge-hq/kit@0.7.0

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

## 0.2.0

### Minor Changes

- [`cb605d3`](https://github.com/sedge-hq/sedge/commit/cb605d3eaf4d0d4bb36ea8dae939bad76244b787) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Two new signals. `web-value` reads one value, or several named `fields`, from a page (a CSS
  selector, `@attribute` for an attribute) or a JSON API (a path, with `method`, `body`, `headers`
  and a `token` from the keychain), and reports when it changes, with `value` and `previous`. Text
  that is plainly a number is read as one (`$1,299.00` is 1299), so `when: value < 500` works. After
  `failures` failed looks in a row (default 3) it reports the site `down`, and `up` when it's back.
  `stream` keeps a connection to a server-sent events address or a WebSocket and reports each
  message, with JSON in `data`; it reconnects with backoff, resumes with `Last-Event-ID`, and can
  `send` messages on connecting, for ntfy, Gotify and Home Assistant.

### Patch Changes

- Updated dependencies [[`e7db0f8`](https://github.com/sedge-hq/sedge/commit/e7db0f89b74df463c184aac64b20edc6c30b2f24)]:
  - @sedge-hq/kit@0.5.0

## 0.1.3

### Patch Changes

- Updated dependencies [[`c274579`](https://github.com/sedge-hq/sedge/commit/c2745791e05a41344f26bfa319c8035f907eaaad), [`cc74df4`](https://github.com/sedge-hq/sedge/commit/cc74df4cba14c54693edc9194a6abb89275bf2d9)]:
  - @sedge-hq/kit@0.4.0

## 0.1.2

### Patch Changes

- [`ddceba7`](https://github.com/sedge-hq/sedge/commit/ddceba756e262824740f5827d20e84fceb62ecf4) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Updated READMEs: each package's settings, the details its events carry for sedge's `when`
  conditions, and in the kit, optional secrets and putting a happening's data in `details`.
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
