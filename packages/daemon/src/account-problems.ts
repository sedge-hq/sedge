import { Effect, Layer } from 'effect';
import { Connections } from './connections';
import { Notices, shorten } from './notices';
import { supervise } from './supervise';
import { MAIN } from './threads';

/**
 * Accounts the provider signed out: one notice per problem, checked every minute, and again once
 * the account works and then breaks anew.
 */
export const AccountProblemsLive = Layer.effectDiscard(
    Effect.gen(function* () {
        const connections = yield* Connections;
        const notices = yield* Notices;
        const known = new Map<string, string>();
        const pass = Effect.gen(function* () {
            const accounts = yield* connections.accounts.pipe(
                Effect.catch(() => Effect.succeed([])),
            );
            for (const account of accounts) {
                if (!account.problem) {
                    known.delete(account.name);
                    continue;
                }
                if (known.get(account.name) === account.problem) continue;
                known.set(account.name, account.problem);
                yield* notices.problem(`account:${account.name}:${account.problem}`, {
                    agent: MAIN,
                    thread: MAIN,
                    title: `Sign in to ${account.name} again`,
                    body: shorten(account.problem),
                    account: account.name,
                });
            }
            yield* Effect.sleep('1 minute');
        });
        yield* Effect.forkScoped(supervise('Account checks', pass));
    }),
);
