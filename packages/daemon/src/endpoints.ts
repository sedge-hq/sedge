import {
    AZURE_TOKEN,
    type Endpoint,
    ENDPOINT_PREFIX,
    endpointsFile,
    findAz,
    isAzure,
    readEndpoints,
} from '@sedge-hq/core';
import { createHash } from 'node:crypto';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

type Models = Endpoint['models'];

/** Addresses on this computer or network may be plain http; a key doesn't go over the internet that way. */
const isNear = (host: string) =>
    /^\d+\.\d+\.\d+\.\d+$/.test(host)
        ? /^(127|10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(host)
        : /^\[(::1\]|f[cd])/i.test(host) ||
          /\.(local|lan|internal|home\.arpa)$/i.test(host) ||
          !/[.:]/.test(host);

/**
 * The addresses to try for what was typed: people paste the site, the version's folder, or the whole
 * address of a call. The first that lists its models is the one.
 */
export const candidates = (typed: string): ReadonlyArray<string> => {
    const text = typed.trim();
    let url: URL;
    try {
        // Without a scheme: what's on this computer or network is rarely anything but http.
        url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
        if (!/^https?:\/\//i.test(text) && isNear(url.hostname)) url = new URL(`http://${text}`);
    } catch {
        throw new Error(`"${text}" isn't an address. It looks like https://api.example.com/v1.`);
    }
    if (url.protocol === 'http:' && !isNear(url.hostname))
        throw new Error('Use https for a server on the internet: your key would go unprotected.');
    const path = url.pathname
        .replace(/\/(chat\/completions|completions|responses|models|embeddings)\/?$/, '')
        .replace(/\/+$/, '');
    const base = `${url.origin}${path}`;
    // Whatever page of an Azure resource was copied: its models are always in the same place.
    if (isAzure(url.hostname)) return [`${url.origin}/openai/v1`];
    if (/\/v\d+\w*$/.test(path)) return [base];
    return [`${base}/v1`, base];
};

/** Not models to talk with: they share the list on many servers. */
const OTHER = /embed|whisper|tts|dall-e|moderation|rerank|transcribe|image-|-image|sora|speech/i;
const SEES = /gpt-[4-9]|o[1-9]|claude|gemini|vision|-vl|pixtral|llava|omni/i;

/** A server's answer to "which models?", as the few shapes it comes in. */
export const readModels = (answer: unknown): Models | undefined => {
    const list = Array.isArray(answer) ? answer : (answer as { data?: unknown } | null)?.data;
    if (!Array.isArray(list)) return undefined;
    return list.flatMap((raw: unknown) => {
        const model = (typeof raw === 'string' ? { id: raw } : raw) as Record<string, unknown>;
        const id = model?.id;
        if (typeof id !== 'string' || OTHER.test(id)) return [];
        const meta = model.meta as { n_ctx?: unknown } | null | undefined;
        const context = [
            meta?.n_ctx,
            model.max_model_len,
            model.context_length,
            model.context_window,
            // Ollama and LM Studio don't say here, and run models with less than these can take.
            model.owned_by === 'library' || model.owned_by === 'organization_owner'
                ? 32_768
                : undefined,
        ].find((n) => typeof n === 'number' && n > 0) as number | undefined;
        const inputs = (model.architecture as { input_modalities?: Array<string> } | undefined)
            ?.input_modalities;
        const vision = inputs ? inputs.includes('image') : SEES.test(id);
        return [
            {
                id,
                ...(typeof model.name === 'string' && model.name ? { name: model.name } : {}),
                ...(context ? { context } : {}),
                ...(vision ? { vision } : {}),
            },
        ];
    });
};

/** The deployment in an address copied from Azure's portal: `…/deployments/my-gpt/chat/completions?…`. */
const deploymentIn = (typed: string) => /\/deployments\/([^/?#]+)/.exec(typed)?.[1];

const runAz = async (args: ReadonlyArray<string>) => {
    const az = findAz();
    if (!az)
        throw new Error(
            "Signing in with Microsoft needs Microsoft's Azure CLI: install it, run `az login`, and try again. Or use a key.",
        );
    const proc = Bun.spawn([az, ...args], { stdout: 'pipe', stderr: 'pipe', timeout: 60_000 });
    const [out, problem] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
    ]);
    if ((await proc.exited) === 0) return out.trim();
    if (/az login/i.test(problem))
        throw new Error(
            "You aren't signed in to Microsoft. Run `az login` in a terminal, then try again.",
        );
    throw new Error(
        `The Azure CLI said: ${problem.trim().split('\n')[0] || 'it did not work'}`.slice(0, 300),
    );
};

interface Deployment {
    readonly name?: string;
    readonly properties?: {
        readonly model?: { readonly name?: string };
        readonly capabilities?: Record<string, string>;
    };
}

/** An Azure resource's deployments that can talk: what its models are called there is up to you. */
export const readDeployments = (found: ReadonlyArray<Deployment>): Models =>
    found.flatMap(({ name, properties }) => {
        const model = properties?.model?.name ?? '';
        const can = properties?.capabilities;
        if (!name || OTHER.test(model) || (can && can.chatCompletion !== 'true')) return [];
        return [
            {
                id: name,
                ...(model && model !== name ? { name: `${name} (${model})` } : {}),
                ...(SEES.test(model || name) ? { vision: true } : {}),
            },
        ];
    });

/** With `az`, the deployments needn't be typed: your account can list them. */
const azureDeployments = async (host: string): Promise<Models> => {
    const accounts = JSON.parse(
        await runAz(['cognitiveservices', 'account', 'list', '-o', 'json']),
    ) as ReadonlyArray<{ name: string; resourceGroup: string; properties?: { endpoint?: string } }>;
    const resource = host.split('.')[0]!.toLowerCase();
    const account = accounts.find(
        ({ name, properties }) =>
            name.toLowerCase() === resource ||
            properties?.endpoint?.toLowerCase().includes(`//${resource}.`),
    );
    if (!account) return [];
    return readDeployments(
        JSON.parse(
            await runAz([
                'cognitiveservices',
                'account',
                'deployment',
                'list',
                '-g',
                account.resourceGroup,
                '-n',
                account.name,
                '-o',
                'json',
            ]),
        ) as ReadonlyArray<Deployment>,
    );
};

const named = (names: ReadonlyArray<string>): Models =>
    names.map((id) => ({ id, ...(SEES.test(id) ? { vision: true } : {}) }));

/**
 * Azure's list is of every model there could be, not the ones you deployed, so it only says whether the
 * key is right. What to use comes from you, the address you copied, or `az`.
 */
const findAzure = async (
    url: string,
    key: string | undefined,
    names: ReadonlyArray<string>,
): Promise<Found> => {
    const host = new URL(url).host;
    const token = key ?? (await runAz(AZURE_TOKEN));
    const response = await fetch(`${url}/models`, {
        headers: { authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(20_000),
        redirect: 'manual',
    }).catch(() => undefined);
    if (!response) throw new Error(`${host} couldn't be reached. Check the address.`);
    if (response.status === 401 || response.status === 403)
        throw new Error(
            key
                ? `${host} doesn't accept that key.`
                : `Your Microsoft account may not use ${host}. Its owner can give you the role "Cognitive Services User".`,
        );
    if (names.length > 0) return { url, models: named(names), ...(key ? {} : { microsoft: true }) };
    const models = key ? [] : await azureDeployments(host).catch(() => []);
    if (models.length === 0)
        throw new Error(
            'Azure needs the names of your deployments: they are in the portal, under Deployments. Say which models to use.',
        );
    return { url, models, microsoft: true };
};

interface Found {
    readonly url: string;
    readonly models: Models;
    readonly microsoft?: boolean;
}

/** Asks the server for its models. `names`: yours, for one that doesn't list them or lists too many. */
export const findModels = async (
    typed: string,
    key: string | undefined,
    names: ReadonlyArray<string>,
): Promise<Found> => {
    const urls = candidates(typed);
    if (isAzure(new URL(urls[0]!).hostname)) {
        const copied = deploymentIn(typed);
        return findAzure(urls[0]!, key, names.length > 0 || !copied ? names : [copied]);
    }
    let status: number | undefined;
    for (const url of urls) {
        const response = await fetch(`${url}/models`, {
            headers: {
                accept: 'application/json',
                ...(key ? { authorization: `Bearer ${key}` } : {}),
            },
            signal: AbortSignal.timeout(15_000),
            // A key is for the address it was given for, not for where that one sends us.
            redirect: 'manual',
        }).catch(() => undefined);
        if (!response) continue;
        if (response.status === 401 || response.status === 403)
            throw new Error(
                key
                    ? `${new URL(url).host} doesn't accept that key.`
                    : `${new URL(url).host} wants an API key.`,
            );
        status = response.status;
        const listed = response.ok
            ? readModels(await response.json().catch(() => undefined))
            : undefined;
        if (!listed) continue;
        if (names.length > 0)
            return {
                url,
                models: names.map(
                    (id) => listed.find((model) => model.id === id) ?? named([id])[0]!,
                ),
            };
        if (listed.length === 0) throw new Error('It has no models to talk with.');
        return { url, models: listed };
    }
    if (status === undefined)
        throw new Error(`${new URL(urls[0]!).host} couldn't be reached. Check the address.`);
    if (names.length === 0)
        throw new Error(
            "It doesn't list its models there. Check the address, or say which models to use.",
        );
    return {
        url: urls[0]!,
        models: named(names),
    };
};

export const endpointId = (name: string) =>
    `${ENDPOINT_PREFIX}${
        name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') ||
        // A name with no Latin letters has one of its own all the same.
        createHash('sha256').update(name.trim()).digest('hex').slice(0, 8)
    }`;

const save = async (home: string, endpoints: ReadonlyArray<Endpoint>) => {
    const file = endpointsFile(home);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(`${file}.new`, `${JSON.stringify(endpoints, null, 4)}\n`, { mode: 0o600 });
    await rename(`${file}.new`, file);
};

/** Adds an endpoint, in place of the one of the same name. */
export const saveEndpoint = (home: string, endpoint: Endpoint) =>
    save(home, [...readEndpoints(home).filter((each) => each.id !== endpoint.id), endpoint]);

export const dropEndpoint = (home: string, id: string) =>
    save(
        home,
        readEndpoints(home).filter((each) => each.id !== id),
    );

/** Servers people run themselves, where each listens unless told otherwise. */
const KNOWN = [
    { name: 'Ollama', port: 11_434 },
    { name: 'LM Studio', port: 1234 },
    { name: 'llama.cpp', port: 9931 },
    { name: 'llama.cpp', port: 8080 },
    { name: 'Unsloth', port: 8888 },
    { name: 'vLLM', port: 8000 },
    { name: 'Jan', port: 1337 },
    { name: 'Docker Model Runner', port: 12_434, path: '/engines/v1' },
];
/** What says which it is better than the port does. */
const OWNERS: Record<string, string> = {
    library: 'Ollama',
    llamacpp: 'llama.cpp',
    organization_owner: 'LM Studio',
    vllm: 'vLLM',
    unsloth: 'Unsloth',
};

export interface FoundServer {
    readonly name: string;
    readonly url: string;
    readonly models: number;
    /** It answers, but only with a key. */
    readonly locked: boolean;
}

/** The ones running on this computer right now. Only its own address is asked, and only those ports. */
export const findServers = async (
    added: ReadonlyArray<string>,
    known: ReadonlyArray<{ name: string; port: number; path?: string }> = KNOWN,
): Promise<ReadonlyArray<FoundServer>> => {
    const found = await Promise.all(
        known.map(async ({ name, port, path = '/v1' }): Promise<FoundServer | undefined> => {
            const url = `http://127.0.0.1:${port}${path}`;
            const here = [url, url.replace('127.0.0.1', 'localhost')];
            if (added.some((each) => here.includes(each))) return undefined;
            const response = await fetch(`${url}/models`, {
                signal: AbortSignal.timeout(1_500),
                redirect: 'manual',
            }).catch(() => undefined);
            const answer: unknown = await response?.json().catch(() => undefined);
            // Something else on that port answers in another way, or isn't asked this.
            if (!response || typeof answer !== 'object' || answer === null) return undefined;
            if (response.status === 401) return { name, url, models: 0, locked: true };
            const models = response.ok ? readModels(answer) : undefined;
            if (!models?.length) return undefined;
            const owner = (answer as { data?: ReadonlyArray<{ owned_by?: string }> }).data?.[0]
                ?.owned_by;
            return { name: OWNERS[owner ?? ''] ?? name, url, models: models.length, locked: false };
        }),
    );
    return found.filter((each) => each !== undefined);
};
