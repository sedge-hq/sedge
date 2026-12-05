import { contextFor, type Fit, fitOf, type Machine, speedOf } from './machine';

/*
 * What there is to download: GGUF models on Hugging Face, read live, so the list is never older
 * than the models. HF_ENDPOINT points at a mirror, as it does for Hugging Face's own tools.
 */

export interface Choice {
    readonly quant: string;
    /** Bytes to download, with the vision part. */
    readonly size: number;
    readonly fit: Fit;
    /** Tokens a second, about. */
    readonly speed: number;
    readonly files: ReadonlyArray<{ path: string; size: number; sha256: string }>;
}

export interface Hit {
    readonly repo: string;
    /** "Qwen3.5 9B". */
    readonly name: string;
    /** Who put it up: "unsloth". */
    readonly by: string;
    /** Billions of parameters. */
    readonly params: number;
    readonly context: number;
    readonly downloads: number;
    readonly created: number;
    readonly tools: boolean;
    readonly thinking: boolean;
    readonly vision: ReadonlyArray<{ path: string; size: number; sha256: string }>;
    readonly choices: ReadonlyArray<Choice>;
    /** The one to take unless you know better. */
    readonly best: string;
}

interface ListedFile {
    readonly rfilename: string;
    readonly size?: number;
    readonly lfs?: { readonly sha256?: string };
}

export interface Listed {
    readonly id: string;
    readonly downloads?: number;
    readonly createdAt?: string;
    readonly gated?: boolean | string;
    readonly pipeline_tag?: string;
    readonly gguf?: {
        total?: number;
        context_length?: number;
        chat_template?: string;
        architecture?: string;
    };
    readonly siblings?: ReadonlyArray<ListedFile>;
}

/** Who sedge suggests from: people who convert what the labs release, and change nothing in it. */
const PUBLISHERS = ['unsloth', 'ggml-org', 'lmstudio-community'];

const endpoint = () => (process.env.HF_ENDPOINT || 'https://huggingface.co').replace(/\/+$/, '');

export const fileUrl = (repo: string, path: string) =>
    `${endpoint()}/${repo}/resolve/main/${path.split('/').map(encodeURIComponent).join('/')}`;

const QUANT =
    /(?:^|[-_.])((?:UD-)?(?:IQ\d(?:_[A-Z0-9]+)+|Q\d(?:_[A-Z0-9]+)*|BF16|F16|F32|MXFP\d(?:_[A-Z0-9]+)*))$/i;
const SHARD = /-(\d{5})-of-\d{5}$/;

/** A model's files by how much they're compressed, shards together; the vision part apart. */
export const sortFiles = (files: ReadonlyArray<ListedFile>) => {
    const usable = files.flatMap((file) =>
        file.rfilename.endsWith('.gguf') && file.size && file.lfs?.sha256
            ? [{ path: file.rfilename, size: file.size, sha256: file.lfs.sha256 }]
            : [],
    );
    const nameOf = (path: string) => path.split('/').pop()!.slice(0, -'.gguf'.length);
    const vision = usable.filter((file) => /mmproj/i.test(file.path));
    const byQuant = new Map<string, Array<(typeof usable)[number]>>();
    // The plainest names first: some put several versions of a model in one place.
    for (const file of usable.toSorted((a, b) => a.path.length - b.path.length)) {
        // `mtp-…` and `imatrix…` are extras for other tools, not models.
        if (/mmproj|imatrix|(^|\/)mtp[-/]/i.test(file.path)) continue;
        const whole = nameOf(file.path).replace(SHARD, '');
        const quant = QUANT.exec(whole)?.[1]?.toUpperCase();
        if (!quant) continue;
        const parts = byQuant.get(quant) ?? [];
        // Only the parts of one model belong together.
        const same = parts[0] && nameOf(parts[0].path).replace(SHARD, '') === whole;
        if (parts.length === 0 || (same && SHARD.test(nameOf(file.path))))
            byQuant.set(quant, [...parts, file]);
    }
    return {
        // One of them is enough; half precision is what every model's vision part comes in.
        vision: vision
            .toSorted((a, b) => Number(/bf16/i.test(a.path)) - Number(/bf16/i.test(b.path)))
            .filter((file, _, all) => file === (all.find((f) => /f16/i.test(f.path)) ?? all[0])),
        quants: [...byQuant].map(([quant, found]) => ({
            quant,
            files: found.toSorted((a, b) => a.path.localeCompare(b.path)),
        })),
    };
};

/**
 * The usual choice: about five bits for each parameter, which keeps nearly all of what a model
 * knows in a third of the size. Smaller ones when that doesn't fit, but not below three bits, where
 * models get noticeably worse.
 */
export const bestChoice = (choices: ReadonlyArray<Choice>, params: number): Choice | undefined => {
    const bits = (choice: Choice) =>
        (choice.files.reduce((sum, file) => sum + file.size, 0) * 8) / (params * 1e9 || 1);
    // Of two about the same size, the K ones are better than the older and the importance ones.
    const off = (choice: Choice) =>
        Math.abs(bits(choice) - 5) + (/_K_|MXFP/.test(choice.quant) ? 0 : 0.5);
    const rank: Record<Fit, number> = { good: 0, tight: 1, slow: 2, no: 3 };
    const sane = choices.filter((choice) => bits(choice) >= 3);
    const pool = sane.length > 0 ? sane : choices;
    const usual = pool.toSorted((a, b) => off(a) - off(b))[0];
    if (!usual || rank[usual.fit] <= rank.good) return usual;
    const smaller = pool
        .filter((choice) => choice.size < usual.size && rank[choice.fit] < rank[usual.fit])
        .toSorted((a, b) => rank[a.fit] - rank[b.fit] || b.size - a.size);
    return smaller[0] ?? usual;
};

/** "unsloth/Qwen3-Coder-30B-A3B-Instruct-GGUF" is "Qwen3 Coder 30B A3B". */
export const modelName = (repo: string) =>
    repo
        .split('/')
        .pop()!
        .replace(/[-_.]?(i1-)?GGUF$/i, '')
        .replace(/[-_](it|instruct|chat)(?=[-_]|$)/gi, '')
        .replace(/[-_]+/g, ' ')
        .replace(/\bgpt oss\b/i, 'gpt-oss')
        .trim();

/**
 * The share of a model one token goes through: all of it, unless it's made of experts. Those mostly
 * say how much is active in their name ("35B-A3B"); the rest is a little more than that.
 */
export const usedShare = (listed: Pick<Listed, 'id' | 'gguf'>) => {
    const total = (listed.gguf?.total ?? 0) / 1e9;
    const active = Number(/[-_]A(\d+(?:\.\d+)?)B(?=[-_.]|$)/i.exec(listed.id)?.[1]);
    if (active && total) return Math.min(1, (active / total) * 1.5);
    return /moe|gpt-oss/i.test(listed.gguf?.architecture ?? '') ? 0.2 : 1;
};

/** A listed model as something to download, or undefined when it can't hold a conversation. */
export const toHit = (listed: Listed, machine: Machine): Hit | undefined => {
    const { gguf } = listed;
    if (!gguf?.chat_template || !gguf.total || listed.gated) return undefined;
    if (
        /to-image$|to-video$|to-audio$|to-speech$|embedding|similarity/.test(
            listed.pipeline_tag ?? '',
        )
    )
        return undefined;
    const { vision, quants } = sortFiles(listed.siblings ?? []);
    const extra = vision.reduce((sum, file) => sum + file.size, 0);
    const params = gguf.total / 1e9;
    const used = usedShare(listed);
    const choices = quants
        .map(({ quant, files }): Choice => {
            const weights = files.reduce((sum, file) => sum + file.size, 0);
            const size = weights + extra;
            return {
                quant,
                size,
                fit: fitOf(size, machine, used),
                speed: speedOf(weights, used, machine),
                files,
            };
        })
        .toSorted((a, b) => a.size - b.size);
    const best = bestChoice(choices, params);
    if (!best) return undefined;
    const template = gguf.chat_template;
    return {
        repo: listed.id,
        name: modelName(listed.id),
        by: listed.id.split('/')[0]!,
        params,
        context: gguf.context_length ?? 0,
        downloads: listed.downloads ?? 0,
        created: Date.parse(listed.createdAt ?? '') || 0,
        tools: /\btools\b/.test(template),
        thinking: /enable_thinking/.test(template),
        vision,
        choices,
        best: best.quant,
    };
};

/** Several people put up the same model; the first is enough. */
const onceEach = () => {
    const seen = new Set<string>();
    return (hit: Pick<Hit, 'name'>) => {
        // The same model with an extra for speed, or squeezed another way.
        const key = hit.name.toLowerCase().replace(/ (mtp|qat)$/, '');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    };
};

const YEAR = 365 * 24 * 3_600_000;

/** Tokens a second: a bit under how fast people read. */
const USABLE = 6;

const promise = (model: { params: number; downloads: number; created: number }, now: number) =>
    Math.log2(model.params + 1) +
    Math.log10(model.downloads + 1) -
    (3 * (now - model.created)) / YEAR;

/**
 * Which of what's listed is worth asking more about. Each costs a request and Hugging Face allows
 * so many, so: what can use tools, isn't too big whatever it's compressed to, and is likely to be
 * suggested; each model once.
 */
export const worthAsking = (
    listed: ReadonlyArray<Listed>,
    machine: Machine,
    now = Date.now(),
    count = 16,
) => {
    const once = onceEach();
    return listed
        .flatMap((found) => {
            const { total = 0, chat_template: template = '' } = found.gguf ?? {};
            const size = (total * 4.5) / 8;
            const used = usedShare(found);
            const fits = fitOf(size, machine, used);
            const worth = machine.graphics
                ? fits === 'good' || fits === 'tight'
                : fits === 'slow' && speedOf(size, used, machine) >= USABLE;
            if (!/\btools\b/.test(template) || found.gated || !worth) return [];
            const model = {
                params: total / 1e9,
                downloads: found.downloads ?? 0,
                created: Date.parse(found.createdAt ?? '') || 0,
            };
            return [{ found, score: promise(model, now) }];
        })
        .toSorted((a, b) => b.score - a.score)
        .filter(({ found }) => once({ name: modelName(found.id) }))
        .slice(0, count)
        .map(({ found }) => found);
};

/**
 * What to show before anything is searched for: recent models that run well here and can use
 * tools, the most able first. Bigger models know more and recent ones do more with the same size,
 * so that's what counts; downloads only tell the ones people use from the rest.
 */
export const suggest = (hits: ReadonlyArray<Hit>, now = Date.now(), count = 6) => {
    const bestOf = (hit: Hit) => hit.choices.find((choice) => choice.quant === hit.best)!;
    const score = (hit: Hit) => promise(hit, now) - (bestOf(hit).fit === 'good' ? 0 : 1.5);
    const able = hits.filter((hit) => hit.tools && hit.context >= 32_768);
    const fast = able.filter((hit) => ['good', 'tight'].includes(bestOf(hit).fit));
    // Without a graphics card nothing runs well. The ones that are still usable, then.
    const usable = able.filter((hit) => bestOf(hit).fit === 'slow' && bestOf(hit).speed >= USABLE);
    return (fast.length > 0 ? fast : usable)
        .toSorted((a, b) => score(b) - score(a))
        .filter(onceEach())
        .slice(0, count);
};

const get = async (path: string): Promise<unknown> => {
    const response = await fetch(`${endpoint()}/api/models${path}`, {
        signal: AbortSignal.timeout(20_000),
        headers: { accept: 'application/json' },
    }).catch(() => {
        throw new Error("Hugging Face, where the models are, couldn't be reached.");
    });
    if (response.status === 429)
        throw new Error('Hugging Face wants a pause. Try again in a few minutes.');
    if (response.status === 404) throw new Error('There is no such model on Hugging Face.');
    if (!response.ok) throw new Error(`Hugging Face answered ${response.status}.`);
    return response.json();
};

const FIELDS = ['gguf', 'downloads', 'pipeline_tag', 'gated', 'createdAt']
    .map((field) => `expand[]=${field}`)
    .join('&');

const list = async (query: string, limit: number) =>
    (await get(`?filter=gguf&sort=downloads&limit=${limit}&${query}&${FIELDS}`)) as Array<Listed>;

/** Models on Hugging Face, with what each would do on this computer. */
export const makeCatalogue = (machine: () => Promise<Machine>) => {
    // Sizes come one model at a time; they don't change while someone looks around.
    const files = new Map<string, Promise<Listed>>();
    const withFiles = (repo: string) => {
        const known = files.get(repo);
        if (known) return known;
        const asked = get(`/${repo}?blobs=true`) as Promise<Listed>;
        files.set(repo, asked);
        asked.catch(() => files.delete(repo));
        return asked;
    };
    const one = async (repo: string) => toHit(await withFiles(repo), await machine());
    const many = async (listed: ReadonlyArray<Listed>) => {
        const here = await machine();
        const chat = listed.filter((found) => found.gguf?.chat_template && !found.gated);
        const hits = await Promise.all(
            chat.map(async (found) => {
                const full = await withFiles(found.id).catch(() => undefined);
                return full && toHit({ ...found, siblings: full.siblings ?? [] }, here);
            }),
        );
        return hits.filter((hit) => hit !== undefined);
    };
    let suggested: { at: number; hits: Promise<ReadonlyArray<Hit>> } | undefined;

    return {
        one,
        search: async (query: string): Promise<ReadonlyArray<Hit>> => {
            const words = query.trim();
            // A whole address, or the name on its page, is that model.
            const exact = /^(?:https:\/\/huggingface\.co\/)?([\w.-]+\/[\w.-]+)\/?$/.exec(
                words,
            )?.[1];
            if (exact) {
                const hit = await one(exact);
                return hit ? [hit] : [];
            }
            const found = await many(await list(`search=${encodeURIComponent(words)}`, 14));
            const trusted = (hit: Hit) => Number(PUBLISHERS.includes(hit.by));
            return found.toSorted((a, b) => trusted(b) - trusted(a)).filter(onceEach());
        },
        suggested: () => {
            if (suggested && Date.now() - suggested.at < 3_600_000) return suggested.hits;
            const hits = (async () => {
                const here = await machine();
                const listed = (
                    await Promise.all(PUBLISHERS.map((by) => list(`author=${by}`, 40)))
                ).flat();
                return suggest(await many(worthAsking(listed, here)));
            })();
            suggested = { at: Date.now(), hits };
            hits.catch(() => (suggested = undefined));
            return hits;
        },
        contextOf: async (hit: Hit, size: number) => contextFor(size, hit.context, await machine()),
    };
};
