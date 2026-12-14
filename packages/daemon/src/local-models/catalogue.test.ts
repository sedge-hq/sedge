import { expect, test } from 'vitest';
import {
    bestChoice,
    makeCatalogue,
    mlxHit,
    nextCursor,
    type Listed,
    modelName,
    sortFiles,
    suggest,
    toHit,
    usedShare,
    worthAsking,
} from './catalogue';
import {
    appleBandwidth,
    appleShare,
    fitOf,
    type Machine,
    parseNvidia,
    parseWindowsCards,
    speedOf,
} from './machine';

const GB = 1024 ** 3;
const mac = (gigabytes: number, chip = 'Apple M3 Pro'): Machine => ({
    name: chip,
    memory: gigabytes * GB,
    fast: appleShare(gigabytes * GB),
    graphics: true,
    bandwidth: appleBandwidth(chip),
});

const file = (rfilename: string, gigabytes: number) => ({
    rfilename,
    size: gigabytes * 1e9,
    lfs: { sha256: 'a'.repeat(64) },
});

const listed = (over: Partial<Listed> & { params?: number; template?: string } = {}): Listed => ({
    id: 'unsloth/Good-9B-it-GGUF',
    downloads: 1000,
    createdAt: '2026-10-01T00:00:00Z',
    gguf: {
        total: (over.params ?? 9) * 1e9,
        context_length: 262_144,
        chat_template: over.template ?? '{% if tools %}{{ enable_thinking }}{% endif %}',
        architecture: 'good',
    },
    siblings: [
        file('Good-9B-Q2_K.gguf', 3.5),
        file('Good-9B-Q4_K_M.gguf', 5.6),
        file('Good-9B-Q8_0.gguf', 9.5),
        file('Good-9B-BF16.gguf', 18),
        file('mmproj-F16.gguf', 0.9),
    ],
    ...over,
});

test("a model's parts stay together, and what isn't the model is left out", () => {
    const { quants, vision } = sortFiles([
        file('BF16/Big-BF16-00002-of-00002.gguf', 4),
        file('BF16/Big-BF16-00001-of-00002.gguf', 50),
        file('Big-UD-Q4_K_M.gguf', 16),
        // Another version of it at the same size isn't another part of it.
        file('special/Big-other-UD-Q4_K_M.gguf', 17),
        file('MTP/mtp-Big-Q4_0.gguf', 1),
        file('imatrix_unsloth.gguf', 0.01),
        file('mmproj-BF16.gguf', 0.9),
        file('mmproj-F16.gguf', 0.9),
        { rfilename: 'README.md', size: 1 },
    ]);
    expect(quants.map(({ quant, files }) => [quant, files.map((f) => f.path)])).toEqual([
        ['UD-Q4_K_M', ['Big-UD-Q4_K_M.gguf']],
        ['BF16', ['BF16/Big-BF16-00001-of-00002.gguf', 'BF16/Big-BF16-00002-of-00002.gguf']],
    ]);
    expect(vision.map((f) => f.path)).toEqual(['mmproj-F16.gguf']);
});

test('the usual choice is the middle size, and a smaller one only when that is too big', () => {
    expect(toHit(listed(), mac(36))?.best).toBe('Q4_K_M');
    const tight = toHit(
        listed({
            params: 27,
            siblings: [
                file('Good-27B-Q2_K.gguf', 8),
                file('Good-27B-Q3_K_M.gguf', 12),
                file('Good-27B-Q4_K_M.gguf', 16.5),
            ],
        }),
        // Fast enough for any of them: only the memory counts.
        { ...mac(24), bandwidth: 800e9 },
    );
    expect(tight?.best).toBe('Q3_K_M');
    expect(bestChoice([], 9)).toBeUndefined();
});

test("what can't hold a conversation, or needs an account, isn't offered", () => {
    const here = mac(36);
    expect(toHit(listed({ gguf: { total: 1e9 } }), here)).toBeUndefined();
    expect(toHit(listed({ gated: 'auto' }), here)).toBeUndefined();
    expect(toHit(listed({ pipeline_tag: 'text-to-image' }), here)).toBeUndefined();
    expect(toHit(listed({ pipeline_tag: 'automatic-speech-recognition' }), here)).toBeUndefined();
    expect(toHit(listed({ id: 'demo/Qwen3-ASR-1.7B-gguf' }), here)).toBeUndefined();
    expect(toHit(listed({ id: 'demo/Qwen3-Embedding-4B-gguf' }), here)).toBeUndefined();
    expect(toHit(listed({ siblings: [] }), here)).toBeUndefined();
});

test('what a model can do is read from its template and files', () => {
    expect(toHit(listed(), mac(36))).toMatchObject({
        name: 'Good 9B',
        by: 'unsloth',
        tools: true,
        thinking: true,
    });
    expect(toHit(listed(), mac(36))?.vision).toHaveLength(1);
    expect(toHit(listed({ template: '{{ messages }}' }), mac(36))).toMatchObject({
        tools: false,
        thinking: false,
    });
});

test('fit says what would happen here', () => {
    expect(fitOf(5.6e9, mac(36))).toBe('good');
    expect(fitOf(200e9, mac(36))).toBe('no');
    // It would fit, but slower than you can read.
    expect(fitOf(17e9, mac(36))).toBe('slow');
    // The same size made of experts reads a fraction of itself for each word.
    expect(fitOf(17e9, mac(36), 0.13)).toBe('good');
    expect(fitOf(4e9, { ...mac(16), graphics: false, fast: 0 })).toBe('slow');
});

test('speed follows the memory of the machine', () => {
    expect(appleBandwidth('Apple M3 Pro')).toBe(150e9);
    expect(appleBandwidth('Apple M1')).toBe(68e9);
    // A chip newer than the list is taken to be as fast as the last in it.
    expect(appleBandwidth('Apple M9 Max')).toBe(appleBandwidth('Apple M5 Max'));
    expect(speedOf(9e9, 1, mac(36))).toBeCloseTo(10);
    expect(usedShare(listed({ id: 'x/Some-35B-A3B-GGUF', params: 35 }))).toBeCloseTo(0.129, 2);
    expect(usedShare(listed())).toBe(1);
});

test('graphics cards are counted together', () => {
    expect(parseNvidia('NVIDIA GeForce RTX 4090, 24564\nNVIDIA GeForce RTX 4090, 24564\n')).toEqual(
        {
            name: 'NVIDIA GeForce RTX 4090',
            memory: 2 * 24564 * 1024 ** 2,
        },
    );
    expect(parseNvidia('')).toBeUndefined();
});

test('suggestions run well here, can use tools, and name each model once', () => {
    const here = mac(36);
    const hit = (over: Parameters<typeof listed>[0]) => toHit(listed(over), here)!;
    const names = suggest(
        [
            hit({ id: 'unsloth/Good-9B-GGUF' }),
            hit({ id: 'ggml-org/Good-9B-GGUF' }),
            hit({ id: 'ggml-org/Good-9B-MTP-GGUF' }),
            hit({ id: 'unsloth/Old-9B-GGUF', createdAt: '2024-01-01T00:00:00Z' }),
            hit({ id: 'unsloth/Talker-9B-GGUF', template: '{{ messages }}' }),
            hit({ id: 'unsloth/Huge-9B-GGUF', siblings: [file('Huge-Q4_K_M.gguf', 90)] }),
        ],
        Date.parse('2026-12-01'),
    ).map((each) => each.name);
    expect(names).toEqual(['Good 9B', 'Old 9B']);
});

test('only what could be suggested is asked about', () => {
    const asked = worthAsking(
        [
            listed({ id: 'a/Good-9B-GGUF' }),
            listed({ id: 'b/Good-9B-GGUF' }),
            listed({ id: 'a/Huge-700B-GGUF', params: 700 }),
            listed({ id: 'a/Plain-9B-GGUF', template: '{{ messages }}' }),
        ],
        mac(36),
    );
    expect(asked.map((each) => each.id)).toEqual(['a/Good-9B-GGUF']);
});

test("names read like names, not like a folder's", () => {
    expect(modelName('unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF')).toBe('Qwen3 Coder 30B A3B');
    expect(modelName('unsloth/gemma-4-12b-it-GGUF')).toBe('gemma 4 12b');
    expect(modelName('ggml-org/gpt-oss-20b-GGUF')).toBe('gpt-oss 20b');
});

test('on Windows, the card with the most memory of its own is found, past 4 GB', () => {
    const output = [
        'HKEY_LOCAL_MACHINE\\SYSTEM\\...\\0000',
        '    DriverDesc    REG_SZ    Intel(R) UHD Graphics 770',
        '    HardwareInformation.qwMemorySize    REG_QWORD    0x8000000',
        '',
        'HKEY_LOCAL_MACHINE\\SYSTEM\\...\\0001',
        '    HardwareInformation.AdapterString    REG_SZ    AMD',
        '    DriverDesc    REG_SZ    AMD Radeon RX 7800 XT',
        '    HardwareInformation.qwMemorySize    REG_QWORD    0x3ff000000',
        'ERROR: Access is denied.',
    ].join('\r\n');
    expect(parseWindowsCards(output)).toEqual({
        name: 'AMD Radeon RX 7800 XT',
        memory: 0x3ff000000,
    });
    expect(parseWindowsCards('')).toBeUndefined();
});

test('a PC without a graphics card is still offered what it can use', () => {
    const pc: Machine = {
        name: 'Intel Core i7',
        memory: 32 * GB,
        fast: 0,
        graphics: false,
        bandwidth: 50e9,
    };
    const small = listed({
        id: 'unsloth/Small-3B-GGUF',
        params: 3,
        siblings: [file('Small-3B-Q4_K_M.gguf', 2)],
    });
    const big = listed({
        id: 'unsloth/Big-27B-GGUF',
        params: 27,
        siblings: [file('Big-27B-Q4_K_M.gguf', 16)],
    });
    expect(worthAsking([big, small], pc).map((each) => each.id)).toEqual(['unsloth/Small-3B-GGUF']);
    const hits = [toHit(big, pc)!, toHit(small, pc)!];
    expect(suggest(hits, Date.parse('2026-12-01')).map((hit) => hit.name)).toEqual(['Small 3B']);
    expect(hits[1]!.choices[0]!.fit).toBe('slow');
});

test('paging stays on the configured hub and advances past gated results', async () => {
    const original = process.env.HF_ENDPOINT;
    const seen: string[] = [];
    const repo = 'demo/chat-GGUF';
    const gguf = { total: 1e9, chat_template: '{{ tools }}' };
    const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch(req) {
            const url = new URL(req.url);
            seen.push(url.pathname);
            if (url.searchParams.get('search') === 'both')
                return Response.json([
                    { id: 'demo/huge', gguf },
                    { id: repo, gguf },
                ]);
            if (url.pathname === '/api/models/demo/huge')
                return Response.json({
                    id: 'demo/huge',
                    gguf,
                    siblings: [
                        {
                            rfilename: 'heavy-Q4_K_M.gguf',
                            size: 80e9,
                            lfs: { sha256: 'a'.repeat(64) },
                        },
                    ],
                });
            if (url.pathname === '/api/models/demo/retry')
                return new Response(null, { status: 429 });
            if (url.searchParams.get('search') === 'retry')
                return Response.json([{ id: 'demo/retry', gguf }]);
            if (url.searchParams.get('search') === 'partial')
                return Response.json([
                    { id: repo, gguf },
                    { id: 'demo/retry', gguf },
                ]);
            if (url.pathname === '/api/models/' + repo)
                return Response.json({
                    id: repo,
                    gguf,
                    siblings: [
                        {
                            rfilename: 'chat-Q4_K_M.gguf',
                            size: 500e6,
                            lfs: { sha256: 'f'.repeat(64) },
                        },
                    ],
                });
            if (
                url.searchParams.get('cursor') === 'a+b=/x' &&
                url.searchParams.get('search') === 'chat'
            )
                return Response.json([{ id: repo, gguf }]);
            return Response.json([{ id: 'demo/locked', gated: true, gguf }], {
                headers: {
                    link: '<https://ignore.invalid/elsewhere?cursor=a%2Bb%3D%2Fx>; rel="next"',
                },
            });
        },
    });
    try {
        process.env.HF_ENDPOINT = server.url.href;
        const catalog = makeCatalogue(async () => mac(16));
        const first = await catalog.browse('chat', 'gguf');
        expect(first).toEqual({ hits: [], next: 'a+b=/x' });
        const second = await catalog.browse('chat', 'gguf', first.next);
        expect(second.hits.map((x) => x.repo)).toEqual([repo]);
        expect(second.next).toBeUndefined();
        expect(seen).toEqual(['/api/models', '/api/models', '/api/models/' + repo]);
        expect(nextCursor('<https://example.org?cursor=stale>; rel="prev"')).toBeUndefined();
        expect((await catalog.browse('chat', 'mlx')).hits).toEqual([]);
        expect(seen.length).toBe(3);
        expect(second.hits[0]!.choices[0]).not.toHaveProperty('files');
        expect((await catalog.browse('both', 'gguf')).hits.map((x) => x.repo)).toEqual([
            repo,
            'demo/huge',
        ]);
        await expect(catalog.browse('retry', 'gguf')).rejects.toThrow('Try again');
        expect((await catalog.browse('partial', 'gguf')).hits.map((x) => x.repo)).toEqual([repo]);
    } finally {
        if (original === undefined) delete process.env.HF_ENDPOINT;
        else process.env.HF_ENDPOINT = original;
        await server.stop(true);
    }
});

test('MLX discovery sums every weight shard, excludes speech models and keeps external models out of GGUF downloads', () => {
    const mlx = { ...mac(36), mlx: true };
    const listed = {
        id: 'maker/Assistant-4bit',
        pipeline_tag: 'text-generation',
        tags: ['mlx', 'conversational'],
        safetensors: { total: 5e9 },
        siblings: [
            { rfilename: 'model-1.safetensors', size: 2e9 },
            { rfilename: 'model-2.safetensors', size: 1e9 },
            { rfilename: 'config.json', size: 1000 },
        ],
    };
    expect(mlxHit(listed, mlx)).toMatchObject({
        format: 'mlx',
        best: '4bit',
        choices: [{ size: 3e9, fit: 'good' }],
    });
    expect(toHit(listed, mlx)).toBeUndefined();
    expect(
        mlxHit({ ...listed, pipeline_tag: 'automatic-speech-recognition' }, mlx),
    ).toBeUndefined();
    expect(
        mlxHit({ ...listed, siblings: [{ rfilename: 'unknown.safetensors' }] }, mlx),
    ).toBeUndefined();
    expect(mlxHit(listed, mac(36))).toBeUndefined();
});
