---
'@sedge-hq/sedge': patch
'@sedge-hq/kit': minor
'@sedge-hq/oauth': minor
'@sedge-hq/github': minor
'@sedge-hq/slack': minor
'@sedge-hq/web': minor
---

Sign in to GitHub and Slack, and to any OAuth 2 service of your own, the way you sign in to Google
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
