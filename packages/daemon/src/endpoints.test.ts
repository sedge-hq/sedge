import { endpointProvider, keepProviders, readEndpoints, type SedgeProvider } from '@sedge-hq/core';
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
    candidates,
    dropEndpoint,
    endpointId,
    findModels,
    findServers,
    readDeployments,
    readModels,
    saveEndpoint,
} from './endpoints';

test('whatever part of the address people paste finds the server', () => {
    expect(candidates('https://api.example.com/v1/chat/completions')).toEqual([
        'https://api.example.com/v1',
    ]);
    expect(candidates(' api.example.com ')).toEqual([
        'https://api.example.com/v1',
        'https://api.example.com',
    ]);
    expect(candidates('https://openrouter.example/api/v1/')).toEqual([
        'https://openrouter.example/api/v1',
    ]);
    expect(candidates('https://mine.openai.azure.com/')).toEqual([
        'https://mine.openai.azure.com/openai/v1',
    ]);
    expect(candidates('http://localhost:11434')[0]).toBe('http://localhost:11434/v1');
    expect(candidates('localhost:1234/v1')).toEqual(['http://localhost:1234/v1']);
    expect(candidates('http://192.168.1.20:8000/v1')).toEqual(['http://192.168.1.20:8000/v1']);
    expect(() => candidates('not an address')).toThrow("isn't an address");
});

test('a key never goes over the internet unprotected', () => {
    for (const url of [
        'http://api.example.com/v1',
        'http://10.example.com',
        'http://fcbank.com',
        'http://8.8.8.8',
    ])
        expect(() => candidates(url)).toThrow('https');
});

test('only models to talk with are offered, with what the server says of them', () => {
    expect(
        readModels({
            data: [
                { id: 'gpt-5.4' },
                { id: 'text-embedding-3-large' },
                { id: 'local-coder', max_model_len: 65_536 },
                { id: 'reader', architecture: { input_modalities: ['text', 'image'] } },
            ],
        }),
    ).toEqual([
        { id: 'gpt-5.4', vision: true },
        { id: 'local-coder', context: 65_536 },
        { id: 'reader', vision: true },
    ]);
    expect(readModels({ error: 'nope' })).toBeUndefined();
});

let server: ReturnType<typeof Bun.serve>;
let home: string;
let seen: Array<string>;
beforeEach(async () => {
    seen = [];
    home = await mkdtemp(join(tmpdir(), 'sedge-endpoints-'));
    server = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        fetch(request) {
            const { pathname } = new URL(request.url);
            seen.push(`${pathname} ${request.headers.get('authorization')}`);
            if (pathname.startsWith('/moved'))
                return Response.redirect(new URL('/v1/models', server.url).href);
            if (pathname !== '/v1/models') return new Response('no', { status: 404 });
            return request.headers.get('authorization') === 'Bearer right'
                ? Response.json({ data: [{ id: 'one' }, { id: 'two' }] })
                : new Response('no', { status: 401 });
        },
    });
});
afterEach(async () => {
    await server.stop(true);
    await rm(home, { recursive: true, force: true });
});

test('the server is asked with the key, and says what is wrong in words', async () => {
    const at = `http://127.0.0.1:${server.port}`;
    expect(await findModels(at, 'right', [])).toEqual({
        url: `${at}/v1`,
        models: [{ id: 'one' }, { id: 'two' }],
    });
    await expect(findModels(at, 'wrong', [])).rejects.toThrow("doesn't accept that key");
    await expect(findModels(at, undefined, [])).rejects.toThrow('wants an API key');
    expect((await findModels(at, 'right', ['two', 'mine'])).models.map((m) => m.id)).toEqual([
        'two',
        'mine',
    ]);
    await expect(findModels(`${at}/other/v1`, 'right', [])).rejects.toThrow('say which models');
    expect((await findModels(`${at}/other/v1`, 'right', ['mine'])).models).toEqual([
        { id: 'mine' },
    ]);
    await expect(findModels('http://127.0.0.1:1', 'right', [])).rejects.toThrow(
        "couldn't be reached",
    );
});

test('a server that sends us elsewhere does not get the key sent there', async () => {
    await expect(
        findModels(`http://127.0.0.1:${server.port}/moved/v1`, 'right', []),
    ).rejects.toThrow('say which models');
    expect(seen).toEqual(['/moved/v1/models Bearer right']);
});

test('an endpoint is kept without its key, replaced by name, and removed', async () => {
    const endpoint = {
        id: endpointId('Work (EU)'),
        name: 'Work (EU)',
        url: 'https://x/v1',
        key: true,
    };
    expect(endpoint.id).toBe('endpoint-work-eu');
    await saveEndpoint(home, { ...endpoint, models: [{ id: 'one' }] });
    await saveEndpoint(home, { ...endpoint, models: [{ id: 'two' }] });
    expect(readEndpoints(home).map((e) => e.models)).toEqual([[{ id: 'two' }]]);
    expect(await readFile(join(home, 'endpoints.json'), 'utf8')).not.toContain('right');
    // pi looks for the key itself, unless there's none to look for.
    expect(endpointProvider(readEndpoints(home)[0]!)).not.toHaveProperty('apiKey');
    await dropEndpoint(home, endpoint.id);
    expect(readEndpoints(home)).toEqual([]);
});

test('providers are added, changed and taken away as what sedge has changes', () => {
    const said: Array<string> = [];
    const provider = (id: string, model: string): SedgeProvider => ({
        id,
        config: endpointProvider({
            id,
            name: id,
            url: 'https://x/v1',
            key: false,
            models: [{ id: model }],
        }),
    });
    let now = [provider('a', 'one'), provider('b', 'one')];
    const keep = keepProviders(
        {
            registerProvider: (id, config) => said.push(`+${id} ${config.models[0]!.id}`),
            unregisterProvider: (id) => said.push(`-${id}`),
        },
        () => now,
    );
    keep();
    keep();
    now = [provider('a', 'two')];
    keep();
    expect(said).toEqual(['+a one', '+b one', '-b', '-a', '+a two']);
});

test("Azure's models are found from any page of it that is copied", () => {
    for (const url of [
        'https://mine.openai.azure.com',
        'mine.openai.azure.com/openai/deployments/gpt/chat/completions?api-version=2024-10-21',
        'https://mine.openai.azure.com/openai/v1/',
    ])
        expect(candidates(url)).toEqual(['https://mine.openai.azure.com/openai/v1']);
    expect(candidates('https://mine.services.ai.azure.com/api/projects/team')).toEqual([
        'https://mine.services.ai.azure.com/openai/v1',
    ]);
    // A name that only looks like it gets no Microsoft token.
    expect(candidates('https://openai.azure.com.example.com')[0]).toBe(
        'https://openai.azure.com.example.com/v1',
    );
});

test('only deployments that can hold a conversation are offered, by your names for them', () => {
    expect(
        readDeployments([
            {
                name: 'team',
                properties: {
                    model: { name: 'gpt-5.4' },
                    capabilities: { chatCompletion: 'true' },
                },
            },
            { name: 'deepseek', properties: { model: { name: 'deepseek' } } },
            { name: 'vectors', properties: { model: { name: 'text-embedding-3-large' } } },
            {
                name: 'draw',
                properties: { model: { name: 'x' }, capabilities: { imageGenerations: 'true' } },
            },
        ]),
    ).toEqual([{ id: 'team', name: 'team (gpt-5.4)', vision: true }, { id: 'deepseek' }]);
});

test.skipIf(process.platform === 'win32')(
    'Azure works with a key, or with your Microsoft account through az',
    async () => {
        const az = join(home, 'az');
        await writeFile(
            az,
            `#!/bin/sh
case "$*" in
  *get-access-token*) echo a-token ;;
  *"deployment list"*) echo '[{"name":"team","properties":{"model":{"name":"gpt-5.4"},"capabilities":{"chatCompletion":"true"}}}]' ;;
  *"account list"*) echo '[{"name":"mine","resourceGroup":"group","properties":{"endpoint":"https://mine.openai.azure.com/"}}]' ;;
esac
`,
        );
        await chmod(az, 0o755);
        vi.stubEnv('SEDGE_AZ', az);
        const asked: Array<string> = [];
        vi.spyOn(globalThis, 'fetch').mockImplementation((async (
            url: string,
            init: RequestInit,
        ) => {
            const { authorization } = init.headers as Record<string, string>;
            asked.push(`${url} ${authorization}`);
            return Response.json(
                { data: [{ id: 'every-model-there-is' }] },
                { status: authorization === 'Bearer wrong' ? 401 : 200 },
            );
        }) as unknown as typeof fetch);
        const url = 'https://mine.openai.azure.com/openai/v1';
        try {
            expect(await findModels('https://mine.openai.azure.com', undefined, [])).toEqual({
                url,
                microsoft: true,
                models: [{ id: 'team', name: 'team (gpt-5.4)', vision: true }],
            });
            expect(asked).toEqual([`${url}/models Bearer a-token`]);
            // With a key the list isn't yours, so it has to be said, or be in what was copied.
            await expect(findModels(url, 'right', [])).rejects.toThrow('Say which models');
            expect(
                await findModels(
                    'https://mine.openai.azure.com/openai/deployments/team/x',
                    'right',
                    [],
                ),
            ).toEqual({ url, models: [{ id: 'team' }] });
            await expect(findModels(url, 'wrong', ['team'])).rejects.toThrow(
                "doesn't accept that key",
            );
            // pi runs az for each request: a token is never written down.
            expect(
                endpointProvider({
                    id: 'endpoint-a',
                    name: 'A',
                    url,
                    key: false,
                    microsoft: true,
                    models: [{ id: 'team' }],
                }).apiKey,
            ).toBe(
                `!"${az}" account get-access-token --resource https://ai.azure.com --query accessToken -o tsv`,
            );
            await writeFile(
                az,
                '#!/bin/sh\necho "Please run \'az login\' to setup account." >&2\nexit 1\n',
            );
            await expect(findModels(url, undefined, ['team'])).rejects.toThrow("aren't signed in");
        } finally {
            vi.restoreAllMocks();
            vi.unstubAllEnvs();
        }
    },
);

test('servers running on this computer are found, and what else is on a port is not', async () => {
    const serve = (answer: () => Response) =>
        Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: answer });
    const ollama = serve(() => Response.json({ data: [{ id: 'qwen', owned_by: 'library' }] }));
    const locked = serve(() => Response.json({ error: 'key' }, { status: 401 }));
    const page = serve(() => new Response('<html>', { headers: { 'content-type': 'text/html' } }));
    const known = [
        { name: 'Other', port: ollama.port! },
        { name: 'Unsloth', port: locked.port! },
        { name: 'Page', port: page.port! },
        { name: 'Nobody', port: 1 },
    ];
    const at = (each: { port?: number | undefined }) => `http://127.0.0.1:${each.port}/v1`;
    try {
        expect(await findServers([], known)).toEqual([
            { name: 'Ollama', url: at(ollama), models: 1, locked: false },
            { name: 'Unsloth', url: at(locked), models: 0, locked: true },
        ]);
        // Added already, by its other name too.
        expect(
            await findServers([at(ollama).replace('127.0.0.1', 'localhost')], known),
        ).toHaveLength(1);
    } finally {
        await Promise.all([ollama, locked, page].map((each) => each.stop(true)));
    }
});
