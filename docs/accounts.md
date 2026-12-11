---
title: Accounts and sign-in
description: Sign in to Google, Microsoft, GitHub, Slack or any OAuth 2 service once, and let channels and signals share the account.
---

# Accounts and sign-in

Some services don't take a password from apps like sedge: Outlook.com and Microsoft 365 only let in
apps that sign in through Microsoft, and Google, GitHub and Slack prefer it to a pasted token. For
those, you sign in to an **account** in your browser, and the channels and signals that need it name
that account.

In `sedge`, say "sign in to my Google account for mail", or let the agent do it when you connect
something that needs one. It runs `sign_in`, you confirm, your browser opens, and you sign in to the
provider. Then:

- **One sign-in serves several connections.** Sign in to `google` once, and the `mailbox` signal,
  the `email` channel and the calendar can all use it.
- **Tokens stay in the daemon.** The refresh token goes to your keychain; the config only says who
  the account is with and what it may do. Channels and signals ask the daemon for a current access
  token, for the scopes their kind declared and only for the accounts their settings name. The
  conversation never sees a token.
- **Tokens renew themselves.** sedge refreshes an access token before it expires, and keeps the new
  refresh token when the provider hands one out. A provider whose tokens don't expire (GitHub) gives
  no refresh token: sedge keeps the token itself in the keychain, and uses it until the provider
  refuses it.
- **Signing in again** to the same account adds what new kinds need, or fixes one the provider
  signed out (a revoked app, a changed password). What uses it starts over by itself. When a
  provider refuses a token that can't be renewed, `accounts` says the account needs signing in
  again.

| Tool       | What it does                                              |
| ---------- | --------------------------------------------------------- |
| `accounts` | The accounts, who each is with, and what uses it.         |
| `sign_in`  | Sign in to one (new, or again), in your browser.          |
| `sign_out` | Forget one and its tokens; disconnect what uses it first. |

## Client IDs

An app signs in to a provider with a client ID registered with them. sedge doesn't have its own
registered yet, so for now you bring one; `sign_in` asks for it (and its secret, if it has one) the
first time, and accounts with the same provider reuse it. If you don't have one yet, leave the field
empty: sedge tells you what to register (the provider's steps below, and the redirect address) and
asks again when you run the sign-in again.

The browser comes back to sedge on this machine, at a loopback address: `http://127.0.0.1:<port>/`
or `http://localhost:<port>/`, the port picked each time unless the provider wants a fixed one.
Register the address below exactly as written.

- **Google:** in the [Google Cloud console](https://console.cloud.google.com), make a project and
  enable the APIs you'll use (the Gmail API for mail). Set up the OAuth consent screen with
  yourself as a user, and publish it: while it's in "Testing", Google signs you out after 7 days.
  Then Credentials → Create credentials → OAuth client ID → Desktop app. Google shows a warning
  that the app isn't verified; it's your own, so continue.
- **Microsoft:** in the [Entra admin center](https://entra.microsoft.com), App registrations → New
  registration, for accounts in any organization and personal Microsoft accounts. Under
  Authentication, add the "Mobile and desktop applications" platform with the redirect URI
  `http://localhost`, and allow public client flows. Give sedge the Application (client) ID; there's
  no secret. A work account may need its admin to approve the app.

### GitHub

For the `github` and `github-ci` signals, instead of a pasted token.

1. On GitHub, Settings → Developer settings → OAuth Apps →
   [New OAuth App](https://github.com/settings/applications/new).
2. Any homepage URL will do. Set the **Authorization callback URL** to `http://127.0.0.1/`. sedge
   comes back on a port of its own each time, which GitHub allows for a loopback address. Leave
   Device Flow off.
3. Register it, then **Generate a new client secret**. Give sedge the client ID and the secret:
   GitHub wants the secret even though sedge uses PKCE.

The signals ask for the `repo` scope (private repositories, their issues, pull requests and
Actions). GitHub's tokens don't expire, so there's no refresh token; sedge keeps the token in your
keychain. If you revoke the app on GitHub, the signals' status and `accounts` say to sign in again.
The account is named by its GitHub login.

### Slack

For the `slack` channel, instead of the bot token. **With an account, sedge reads and posts as
you, not as a bot.** Slack lets an app that signs in on a computer (with PKCE, coming back to
`localhost`) ask only for user scopes, never bot scopes, so the token is yours: you talk to sedge in
your DM with yourself, its answers appear under your name, and its `post` action posts as you. If
you want sedge to be a bot with its own name, paste the bot token instead.

1. At [api.slack.com/apps](https://api.slack.com/apps), use the app you made for the channel (or
   Create New App → From scratch).
2. **OAuth & Permissions**: add the redirect URL `http://localhost:53682/` and turn on **PKCE**
   (Slack can't turn it off again). Under **User Token Scopes** add `chat:write`, `im:history`,
   `files:read` and `files:write`.
3. **Event Subscriptions** → Subscribe to events on behalf of users: `message.im`. Socket Mode,
   Interactivity and the app-level token stay as the
   [`@sedge-hq/slack` README](https://github.com/sedge-hq/sedge/blob/main/packages/slack) says:
   the channel still needs the `xapp-…` token for Socket Mode.
4. Give sedge the client ID from Basic Information, and no secret.

sedge comes back on port 53682; if something else uses it, close that while you sign in. Slack's
refresh tokens for apps with PKCE last 30 days: if sedge isn't running for longer than that, sign in
again. The account is named by your Slack user and workspace.

### Any other OAuth service

Any service with the OAuth 2 authorization-code flow works, with a client ID of your own. Kinds
that take any provider's account can use it: the web signals' `account` (`web-value`, `web-page`,
`feed`, `stream`) sends its token as `Authorization: Bearer <token>`, so you can watch an API you
signed in to. Ask sedge to sign in to it, and give:

| Field            | What                                                                                                                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`          | The service's name.                                                                                                                                                                   |
| `authorize`      | Its authorization endpoint.                                                                                                                                                           |
| `token`          | Its token endpoint.                                                                                                                                                                   |
| `scopes`         | What to ask for, as the service names them. The account's tokens have these.                                                                                                          |
| `params`         | More parameters for its sign-in page, if it wants them.                                                                                                                               |
| `loopback`       | `127.0.0.1` (the default) or `localhost`, whichever the service accepts.                                                                                                              |
| `port`           | A fixed port, if the service matches the redirect URI exactly; otherwise any free port.                                                                                               |
| `pkce`           | `false` only if the service refuses PKCE.                                                                                                                                             |
| `scopeParam`     | The sign-in parameter for scopes, if not `scope`.                                                                                                                                     |
| `scopeSeparator` | What goes between scopes, if not a space.                                                                                                                                             |
| `tokenPath`      | Where the token sits in the token endpoint's answer, if not at its top (`authed_user` for Slack's).                                                                                   |
| `identity`       | For a service without an ID token: `url` (asked with the token; `method` GET or POST) and `address`, templates over its JSON answer like `{email}` or `{login}`, to name the account. |

Register the redirect URI `http://127.0.0.1/` (or `http://localhost/` with `loopback`), with the
port if you set one: `http://127.0.0.1:8765/`. The account keeps the endpoints, so it works across
restarts; to sign in to it again, give the same fields.

## For package authors

A kind asks for an account with the kit's `account(...)` setting, naming the providers it takes and
the scopes it needs; [`@sedge-hq/oauth`](https://github.com/sedge-hq/sedge/blob/main/packages/oauth)
has Google's, Microsoft's, GitHub's and Slack's, and `defineProvider` for any OAuth 2 service.
`{ any: true }` takes an account with any provider, and `{ instead: 'token' }` lets the account
stand in for a pasted token. See [Accounts in the kit](./kit.md#accounts).
