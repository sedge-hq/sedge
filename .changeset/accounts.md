---
'@sedge-hq/sedge': minor
---

Accounts: sign in to Google, Microsoft or another OAuth provider in your browser once (`sign_in`),
and channels and signals share the account by naming it. The refresh token stays in your keychain,
access tokens are refreshed before they expire, and signing in again restarts what uses the
account. `accounts` lists them and `sign_out` forgets one.
