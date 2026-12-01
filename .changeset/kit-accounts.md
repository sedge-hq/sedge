---
'@sedge-hq/kit': minor
---

`account(description, providers)` is a sign-in setting: the user signs in once to an account with
one of the providers, and the kind gets an `Account` whose `token()` is a current access token for
the scopes it declared, refreshed by sedge. Kinds never see refresh tokens.
