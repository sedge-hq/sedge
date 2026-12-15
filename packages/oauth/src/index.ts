/**
 * @sedge-hq/oauth: sign in once, and let several channels and signals use the account.
 *
 * Kinds name the providers and scopes they need with the kit's `account(...)` setting:
 *
 * ```ts
 * import { account, defineSignal, field } from '@sedge-hq/kit';
 * import { google, microsoft, SCOPES } from '@sedge-hq/oauth';
 *
 * settings: {
 *     account: account('Your Google or Microsoft account', [
 *         google([SCOPES.gmail]),
 *         microsoft([SCOPES.outlookImap, SCOPES.outlookSmtp]),
 *     ]),
 * }
 * // later: const token = await settings.account.token();
 * ```
 *
 * sedge runs the sign-in in the browser, keeps the refresh token in the keychain, and refreshes
 * access tokens before they expire. `defineProvider` adds any other OAuth 2 provider.
 */
export type { Account, Provider } from '@sedge-hq/kit';
export {
    defineProvider,
    github,
    google,
    microsoft,
    SCOPES,
    slack,
    type ProviderSpec,
} from './providers';
export {
    googleExchangeClient,
    supportsGoogleExchange,
    refresh,
    SignInNeeded,
    startSignIn,
    startGitHubDeviceSignIn,
    type Client,
    type SignIn,
    type Tokens,
} from './flow';
