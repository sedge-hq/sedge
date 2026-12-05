import type {
    AuthEvent,
    AuthInteraction,
    AuthPrompt,
    AuthType,
    Models,
} from '@earendil-works/pi-ai';
import { ENDPOINT_PREFIX, LOCAL_PROVIDER } from '@sedge-hq/core';

/** One way to sign in to a model provider: a subscription or account (OAuth), or an API key. */
export interface SignInMethod {
    readonly type: AuthType;
    /** pi's name for it: "Anthropic (Claude Pro/Max)", "Anthropic API key". */
    readonly name: string;
    /** What a button for it says, when the provider gives one: "Sign in with SuperGrok". */
    readonly label?: string;
    /** Signing in uses a subscription you pay for, not per-request billing. */
    readonly subscription?: boolean;
}

/** A model provider pi knows, how you can sign in to it, and whether you are. */
export interface ModelProvider {
    readonly id: string;
    readonly name: string;
    readonly methods: ReadonlyArray<SignInMethod>;
    /** How you're signed in, when you are: the method, and where the key came from if not a login. */
    readonly signedIn?: { readonly type: AuthType; readonly source?: string };
    /** How many of its models pi lists. */
    readonly models: number;
}

/**
 * How you're signed in, and where the key came from when it isn't a login of yours: the environment, or
 * models.json. pi names a source for its stored logins too, which can be signed out of.
 */
const signedInBy = (check: { readonly type: AuthType; readonly source?: string | undefined }) => ({
    type: check.type,
    ...(check.type === 'api_key' && check.source && !/^stored\b/.test(check.source)
        ? { source: check.source }
        : {}),
});

/** How long a provider may take to say whether you're signed in before it counts as not. */
const CHECK_TIMEOUT = 5_000;

/**
 * Every provider pi knows (built in, from models.json, or from a pi extension) with its sign-in
 * methods, as pi's own `/login` lists them. A provider with neither an OAuth login nor an
 * interactive key prompt (keys only from the environment) lists no methods.
 */
export const modelProviders = async (models: Models): Promise<ReadonlyArray<ModelProvider>> => {
    // What sedge adds itself isn't signed in to: it's added and removed where it's listed.
    const providers = models
        .getProviders()
        .filter(({ id }) => id !== LOCAL_PROVIDER && !id.startsWith(ENDPOINT_PREFIX));
    const listed = await Promise.all(
        providers.map(async (provider) => {
            const methods: Array<SignInMethod> = [];
            const { oauth, apiKey } = provider.auth;
            if (oauth)
                methods.push({
                    type: 'oauth',
                    name: oauth.name,
                    ...(oauth.loginLabel ? { label: oauth.loginLabel } : {}),
                    ...(oauth.isSubscription ? { subscription: true } : {}),
                });
            if (apiKey?.login) methods.push({ type: 'api_key', name: apiKey.name });
            const signal = AbortSignal.timeout(CHECK_TIMEOUT);
            const check = await models.checkAuth(provider.id, { signal }).catch(() => undefined);
            return {
                id: provider.id,
                name: provider.name ?? provider.id,
                methods,
                ...(check ? { signedIn: signedInBy(check) } : {}),
                models: models.getModels(provider.id).length,
            };
        }),
    );
    return listed.sort(
        (a, b) =>
            Number(!!b.signedIn) - Number(!!a.signedIn) ||
            a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    );
};

/** A sign-in's question, without pi's own cancel signal: each kind kept apart. */
export type SignInPrompt = AuthPrompt extends infer P
    ? P extends unknown
        ? Omit<P, 'signal'>
        : never
    : never;

/** What a sign-in tells the app as it goes. */
export type SignInStep =
    | { readonly _tag: 'Notify'; readonly event: AuthEvent }
    | {
          readonly _tag: 'Ask';
          readonly id: string;
          readonly prompt: SignInPrompt;
      }
    /** A question the flow answered itself (the browser came back first): stop showing it. */
    | { readonly _tag: 'Withdraw'; readonly id: string };

/**
 * Sign-ins in progress and their open questions. `start` runs pi's login for a provider, telling
 * `onStep` what to show; `answer` and `cancel` settle a question by its id. Answers never leave
 * this process except to pi, which keeps the credential where the TUI's `/login` would.
 */
export const makeSignIns = () => {
    const open = new Map<
        string,
        { readonly resolve: (value: string) => void; readonly reject: (error: Error) => void }
    >();

    const start = async (
        models: Models,
        provider: string,
        type: AuthType,
        onStep: (step: SignInStep) => void,
        options: { readonly signal: AbortSignal; readonly deviceId?: (() => string) | undefined },
    ) => {
        const known = models.getProvider(provider);
        if (!known) throw new Error(`pi doesn't know a provider "${provider}".`);
        if (type === 'oauth' && !known.auth.oauth)
            throw new Error(`${known.name ?? provider} has no account sign-in; use an API key.`);
        if (type === 'api_key' && !known.auth.apiKey?.login)
            throw new Error(`${known.name ?? provider} takes no API key here.`);
        const asked = new Set<string>();
        const interaction: AuthInteraction = {
            signal: options.signal,
            notify: (event) => onStep({ _tag: 'Notify', event }),
            prompt: ({ signal, ...prompt }) =>
                new Promise<string>((resolve, reject) => {
                    const id = crypto.randomUUID();
                    const done = () => {
                        open.delete(id);
                        asked.delete(id);
                    };
                    open.set(id, {
                        resolve: (value) => {
                            done();
                            resolve(value);
                        },
                        reject: (error) => {
                            done();
                            reject(error);
                        },
                    });
                    asked.add(id);
                    const withdraw = () => {
                        if (!open.has(id)) return;
                        onStep({ _tag: 'Withdraw', id });
                        open.get(id)?.reject(new Error('No longer needed.'));
                    };
                    signal?.addEventListener('abort', withdraw, { once: true });
                    options.signal.addEventListener('abort', withdraw, { once: true });
                    onStep({ _tag: 'Ask', id, prompt: prompt as SignInPrompt });
                }),
        };
        try {
            await models.login(provider, type, interaction, {
                agentName: 'sedge',
                ...(options.deviceId ? { getDeviceId: options.deviceId } : {}),
            });
        } finally {
            for (const id of asked) open.get(id)?.reject(new Error('The sign-in ended.'));
        }
        const check = await models.checkAuth(provider).catch(() => undefined);
        return check ? signedInBy(check) : { type };
    };

    /** Answers an open question; false when there's none by that id (answered, or gone). */
    const answer = (id: string, value: string) => {
        const question = open.get(id);
        question?.resolve(value);
        return question !== undefined;
    };

    /** Declines an open question, which ends that sign-in. */
    const cancel = (id: string) => {
        const question = open.get(id);
        question?.reject(new Error('Cancelled.'));
        return question !== undefined;
    };

    return { start, answer, cancel };
};

export type SignIns = ReturnType<typeof makeSignIns>;
