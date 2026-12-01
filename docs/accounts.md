---
title: Accounts and sign-in
description: Sign in to Google, Microsoft and other OAuth providers once, and let channels and signals share the account.
---

# Accounts and sign-in

Some services don't take a password from apps like sedge: Outlook.com and Microsoft 365 only let in
apps that sign in through Microsoft, and Google prefers it. For those, you sign in to an **account**
in your browser, and the channels and signals that need it name that account.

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
  refresh token when the provider hands one out.
- **Signing in again** to the same account adds what new kinds need, or fixes one the provider
  signed out (a revoked app, a changed password). What uses it starts over by itself.

| Tool       | What it does                                              |
| ---------- | --------------------------------------------------------- |
| `accounts` | The accounts, who each is with, and what uses it.         |
| `sign_in`  | Sign in to one (new, or again), in your browser.          |
| `sign_out` | Forget one and its tokens; disconnect what uses it first. |

## Client IDs

An app signs in to Google or Microsoft with a client ID registered with them. sedge doesn't have
its own registered yet, so for now you bring one; `sign_in` asks for it (and its secret, if it has
one) the first time, and accounts with the same provider reuse it.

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

## For package authors

A kind asks for an account with the kit's `account(...)` setting, naming the providers it takes and
the scopes it needs; [`@sedge-hq/oauth`](https://github.com/sedge-hq/sedge/blob/main/packages/oauth)
has Google's and Microsoft's, and `defineProvider` for any OAuth 2 service. See
[Accounts in the kit](./kit.md#accounts).
