# @sedge-hq/oauth

## 0.4.0

### Minor Changes

- [#128](https://github.com/sedge-hq/sedge/pull/128) [`d123fc7`](https://github.com/sedge-hq/sedge/commit/d123fc7514065748fece87bdcbce6fb991747aa0) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Choose **Continue with Google** on desktop or in the terminal. Select **Mail** in the app or ask to connect Gmail in chat. Basic sign-in only asks for your email address. The sign-in service handles codes and tokens during sign-in and renewal without storing them. You can still use your own Google registration.

### Patch Changes

- Updated dependencies [[`f09e809`](https://github.com/sedge-hq/sedge/commit/f09e8097f9c3af425d08ae5e0eb1728b5eadffa4)]:
  - @sedge-hq/kit@0.9.0

## 0.3.0

### Minor Changes

- [#114](https://github.com/sedge-hq/sedge/pull/114) [`2191b9b`](https://github.com/sedge-hq/sedge/commit/2191b9bf583cb035b6a7d8edf0f4090ccedcfb7c) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Use `startGitHubDeviceSignIn` to start GitHub device authorization with a public client ID. The flow supports cancellation, polling limits and renewal of expiring grants. `googleExchangeClient` and `supportsGoogleExchange` support the opt-in hosted Google flow for limited testing and review. Personal registrations keep using the direct flow.

## 0.2.2

### Patch Changes

- Updated dependencies [[`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010)]:
  - @sedge-hq/kit@0.8.0

## 0.2.1

### Patch Changes

- Updated dependencies [[`c0e8708`](https://github.com/sedge-hq/sedge/commit/c0e870800ce40c01052a326f821824b0b1959d90)]:
  - @sedge-hq/kit@0.7.0

## 0.2.0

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

## 0.1.0

### Minor Changes

- [`e7db0f8`](https://github.com/sedge-hq/sedge/commit/e7db0f89b74df463c184aac64b20edc6c30b2f24) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - New package for signing in with OAuth: Google and Microsoft providers, `defineProvider` for any
  other (endpoints, PKCE, redirect host, when to refresh, how long tokens last), the browser sign-in
  with PKCE that comes back to a page on this machine, and token refresh.

### Patch Changes

- Updated dependencies [[`e7db0f8`](https://github.com/sedge-hq/sedge/commit/e7db0f89b74df463c184aac64b20edc6c30b2f24)]:
  - @sedge-hq/kit@0.5.0
