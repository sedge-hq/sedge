# @sedge-hq/oauth

OAuth sign-in for [sedge](https://sedge.sh), the always-on agent: sign in once to Google, Microsoft
or another provider, and let several channels and signals use the account.

A kind asks for an account with the kit's `account(...)` setting, naming the providers it takes,
each with the scopes it needs:

```ts
import { account } from '@sedge-hq/kit';
import { google, microsoft, SCOPES } from '@sedge-hq/oauth';

settings: {
    login: account('Your Google or Microsoft account', [
        google([SCOPES.gmail]),
        microsoft([SCOPES.outlookImap, SCOPES.outlookSmtp]),
    ]),
}
// later: const token = await settings.login.token();
```

sedge runs the sign-in in the browser (the authorization-code flow with PKCE, coming back to a
page on this machine), keeps the refresh token in the keychain, and refreshes access tokens before
they expire. Kinds only ever get access tokens, for the scopes they declared.

`defineProvider` adds any OAuth 2 provider: its endpoints and extra sign-in parameters, PKCE, the
redirect host, how early to refresh (`refreshBefore`), how long a token lasts when it doesn't say
(`lifetime`), and whether a refresh asks for the scopes again (`scopeOnRefresh`).

[Accounts and sign-in](https://github.com/sedge-hq/sedge/blob/main/docs/accounts.md) · MIT
