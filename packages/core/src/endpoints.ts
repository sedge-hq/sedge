import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { azureKey } from './azure';
import { LOCAL_PROVIDER, localProvider, readLocalModels } from './local-models';

/**
 * Servers that speak OpenAI's API which you added yourself: a company's gateway, Azure, Ollama, LM Studio
 * or vLLM on another machine. What they are is written down here; a key is kept where pi keeps the keys
 * of its own providers. Each is offered as a provider of its own, like the models on this computer.
 */
export interface Endpoint {
    /** Its provider's id: `endpoint-work-gateway`. */
    readonly id: string;
    /** What you called it. */
    readonly name: string;
    /** Up to and with the version: `https://gateway.example.com/v1`. */
    readonly url: string;
    /** It wants a key; without one it's a server that answers anybody. */
    readonly key: boolean;
    /** Azure, with your Microsoft account instead of a key: `az` gives a token for each request. */
    readonly microsoft?: boolean | undefined;
    readonly models: ReadonlyArray<{
        readonly id: string;
        readonly name?: string | undefined;
        readonly context?: number | undefined;
        readonly vision?: boolean | undefined;
    }>;
}

export const ENDPOINT_PREFIX = 'endpoint-';

export const endpointsFile = (home: string) => join(home, 'endpoints.json');

export const readEndpoints = (home: string): ReadonlyArray<Endpoint> => {
    try {
        const found = JSON.parse(readFileSync(endpointsFile(home), 'utf8')) as unknown;
        return Array.isArray(found)
            ? (found as Array<Endpoint>).filter(
                  (each) =>
                      each?.id?.startsWith(ENDPOINT_PREFIX) && each.url && each.models?.length,
              )
            : [];
    } catch {
        return [];
    }
};

/** For pi's `registerProvider`. One with a key has none here: pi then looks where it keeps them. */
export const endpointProvider = (endpoint: Endpoint) => ({
    name: endpoint.name,
    baseUrl: endpoint.url,
    ...(endpoint.microsoft ? { apiKey: azureKey() } : endpoint.key ? {} : { apiKey: 'none' }),
    api: 'openai-completions' as const,
    models: endpoint.models.map((model) => ({
        id: model.id,
        name: model.name ?? model.id,
        reasoning: false,
        input: (model.vision ? ['text', 'image'] : ['text']) as Array<'text' | 'image'>,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        // Few servers say; this is what most models made for agents have.
        contextWindow: model.context ?? 128_000,
        maxTokens: Math.min(model.context ?? 128_000, 16_384),
    })),
});

/** Every provider sedge adds to pi's: the models on this computer, and the endpoints you added. */
export const sedgeProviders = (home: string) => {
    const local = localProvider(readLocalModels(home));
    return [
        ...(local ? [{ id: LOCAL_PROVIDER, config: local }] : []),
        ...readEndpoints(home).map((each) => ({ id: each.id, config: endpointProvider(each) })),
    ];
};
export type SedgeProvider = ReturnType<typeof sedgeProviders>[number];

interface Registry {
    readonly registerProvider: (id: string, config: SedgeProvider['config']) => void;
    readonly unregisterProvider: (id: string) => void;
}

/** Keeps a list of providers in step with what sedge has: call what it gives whenever that may have changed. */
export const keepProviders = (registry: Registry, read: () => ReadonlyArray<SedgeProvider>) => {
    const offered = new Map<string, string>();
    return () => {
        const now = read();
        for (const id of offered.keys())
            if (!now.some((each) => each.id === id)) {
                registry.unregisterProvider(id);
                offered.delete(id);
            }
        for (const { id, config } of now) {
            const text = JSON.stringify(config);
            if (offered.get(id) === text) continue;
            // Registering again adds to what was there: what's gone from it would stay.
            if (offered.has(id)) registry.unregisterProvider(id);
            registry.registerProvider(id, config);
            offered.set(id, text);
        }
    };
};
