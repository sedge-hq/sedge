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
something that needs one. In **Ask first** and **Auto**, you review what `sign_in` will request.
**Run freely** skips this review. In every mode, you sign in with the provider in your browser
and decide which access to grant.

- **One sign-in serves several connections.** Sign in to `google` once, and the `mailbox` signal
  and `email` channel can both use it. The [Calendar signal](./channels-and-signals.md#calendars) uses a separate iCal link.
- **Tokens stay in the daemon.** The refresh token goes to your keychain; the config only says who
  the account is with and what it may do. Channels and signals ask the daemon for a current access
  token, for the scopes their kind declared and only for the accounts their settings name. The
  conversation never sees a token.
- **Tokens renew themselves.** sedge refreshes an access token before it expires, and keeps the new
  refresh token when the provider hands one out. When a service issues a long-lived token
  without a refresh token, sedge keeps that token in the keychain until you sign out or
  the service refuses it.
- **Signing in again** to the same account adds what new kinds need, or fixes one the provider
  signed out (a revoked app, a changed password). What uses it starts over by itself. When a
  provider refuses a token that can't be renewed, `accounts` says the account needs signing in
  again.

| Tool       | What it does                                                                                 |
| ---------- | -------------------------------------------------------------------------------------------- |
| `accounts` | The accounts, who each is with, and what uses it.                                            |
| `sign_in`  | Sign in to one (new, or again), in your browser.                                             |
| `sign_out` | Forget an account and its tokens, including pending sign-ins. Disconnect what uses it first. |

See [Privacy](./privacy.md) for what a connection reads, where it goes and how to remove it.

## Client IDs

A provider needs a registered app to recognize sedge. When the build includes a registration,
choose **Sign in** and follow the provider’s instructions. Otherwise, sedge asks once for a client
ID and, if needed, a secret. It can reuse those details for other accounts on the same service.
Enter them in the private fields. Leave the field empty in the terminal for registration help.

[Shared registrations](./development.md#shared-sign-in-for-desktop-and-terminal) work on
macOS, Linux and Windows. Google and Microsoft open your browser and return to this computer.
GitHub can use a short code. No sedge server handles these sign-ins. You still choose the
account and approve access with the provider, even in **Run freely** mode.

For browser redirects, the browser comes back to sedge on this machine, at a loopback address: `http://127.0.0.1:<port>/`
or `http://localhost:<port>/`, the port picked each time unless the provider wants a fixed one.
Register the address below exactly as written.

### Sign in to Gmail

1. Add **Mail** in Connectors first so sedge can show which Gmail permissions it needs.
2. Open **Connectors › Accounts › Google**. Keep the suggested name or change it to something you’ll recognize, like `work`. In the terminal, ask “Help me log in to Gmail for mail.”
3. Choose **Sign in**, select the right Google account in your browser and review the permissions. The [Gmail mail scope](https://developers.google.com/workspace/gmail/api/auth/scopes) allows reading, sending and permanently deleting messages.
4. Return to sedge and choose the saved account for your email channel or mailbox signal. If you signed in before installing Mail, use **Sign in again** to add its permissions.

If sedge asks for a client ID, use a Google **Desktop app** registration. In the [Google Cloud console](https://console.cloud.google.com), create a project, enable the APIs you need and configure the OAuth consent screen. Add yourself as a test user. Under **Credentials › Create credentials › OAuth client ID**, choose **Desktop app**. Enter the client ID and, if required, the desktop client secret in sedge. Check the app name and permissions before granting access. Google’s testing mode can expire access after seven days.

### Microsoft

For Outlook, choose **Connectors › Accounts › Microsoft**. If sedge asks for a client ID, use the [Entra admin center](https://entra.microsoft.com) to register a public desktop application. Choose the account types you want to support. Under **Authentication**, add the **Mobile and desktop applications** platform with the redirect URI `http://localhost` and allow public client flows. Enter the Application (client) ID in sedge. A work account may need its admin to approve the app.

### GitHub

Choose **Connectors › Accounts › GitHub**, or ask sedge to sign in to GitHub in an
interactive chat. Install GitHub first if you want the `github` and `github-ci` signals included
in the permissions you review.

If you see a one-time code, enter it only at [github.com/login/device](https://github.com/login/device).
Confirm the app and permissions there. You can close the sign-in with **Cancel** to stop waiting.
If the connection times out while you’re entering a code, sedge checks again at longer intervals.
Once the code expires, start again for a fresh one. Never send the code in a message.

If sedge asks for a client ID, use your own GitHub registration.

1. On GitHub, open Settings → Developer settings → OAuth Apps →
   [New OAuth App](https://github.com/settings/applications/new).
2. Enter a homepage and set **Authorization callback URL** to `http://127.0.0.1/`.
3. Enable **Device Flow** and give sedge the client ID. Leave the secret field empty.
   For a registration with Device Flow turned off, provide the client ID and client secret.
   This uses a browser redirect to a port on your computer.

The signals ask for the `repo` scope (private repositories, their issues, pull requests and
Actions). Your login identifies the account. The Sedge registration uses
[expiring tokens](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#refreshing-an-access-token-with-a-refresh-token).
sedge renews access for all connections that share the account and asks you to sign in again
if you revoke access or the refresh token expires. [GitHub’s device flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#device-flow)
talks directly to GitHub. It needs no server operated by sedge.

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
