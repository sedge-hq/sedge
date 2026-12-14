/** The parts of `LocalModelHit`, `LocalDownload` and `LocalModelsInfo` the words are made from. */
type Fit = 'good' | 'tight' | 'slow' | 'no';
interface Able {
    readonly tools: boolean;
    readonly thinking: boolean;
    readonly vision: boolean;
}
interface Choice {
    readonly quant: string;
    readonly size: number;
    readonly fit: Fit;
    readonly speed: number;
}
interface Hit extends Able {
    readonly by: string;
    readonly params: number;
    readonly best: string;
    readonly choices: ReadonlyArray<Choice>;
}
interface Download {
    readonly state: 'downloading' | 'checking' | 'paused' | 'failed';
    readonly received: number;
    readonly total: number;
    readonly problem?: string | undefined;
}
interface Computer {
    readonly machine: {
        readonly name: string;
        readonly memory: number;
        readonly fast: number;
        readonly graphics: boolean;
    };
}

/*
 * How models on this computer are described, the same in the terminal and the app, which bundles this
 * file by itself: it imports nothing.
 */

/** "17.5 GB", "640 MB": what a disk or a download is counted in. */
export const bytes = (n: number) =>
    n >= 1e9 ? `${(n / 1e9).toFixed(n >= 1e11 ? 0 : 1)} GB` : `${Math.round(n / 1e6)} MB`;

export const FIT: Record<Fit, string> = {
    good: 'Runs well',
    tight: 'Just fits',
    slow: 'Slow here',
    no: 'Too big',
};

/** "Apple M3 Pro, 36 GB of memory. Models up to about 19 GB fit." */
export const machineLine = ({ machine }: Computer) => {
    const memory = `${Math.round(machine.memory / 1024 ** 3)} GB of memory`;
    // What's left of the fast memory once a conversation is in it too.
    const well = Math.max(0, (machine.fast * 0.8 - 2 * 1024 ** 3) / 1.1);
    return machine.graphics && well > 1e9
        ? `${machine.name} · ${memory} · models up to about ${Math.floor(well / 1e9)} GB fit in fast memory`
        : `${machine.name} · ${memory} · smaller models use less memory`;
};

/** Keep room for the rest of the computer, including on the very first download. */
export const roomForModel = (free: number, download: number) => free >= download + 2 * 1024 ** 3;

type Storage = Computer & { readonly free: number; readonly extra: number };

/** Avoid a catalogue lookup on first run when even the smallest candidate couldn't fit. */
export const canSuggestLocal = ({ machine, free, extra }: Storage) =>
    machine.graphics && machine.fast * 0.8 > 2 * 1024 ** 3 && roomForModel(free, extra);

/** The catalogue is already ranked. Reserve specialist models for explicit searches. */
export function recommendedLocal<
    A extends Hit & { readonly name: string; readonly context: number },
>(info: Storage, hits: ReadonlyArray<A>): A | undefined {
    if (!canSuggestLocal(info)) return;
    return hits.find((hit) => {
        const pick = hit.choices.find((c) => c.quant === hit.best);
        return (
            hit.tools &&
            hit.context >= 32_768 &&
            !/\b(?:medgemma|medical|coder|coding|embedding|reranker|guard|translate|translator|math)\b/i.test(
                hit.name,
            ) &&
            pick?.fit === 'good' &&
            pick.size > 0 &&
            pick.speed > 0 &&
            roomForModel(info.free, pick.size + info.extra)
        );
    });
}

export const inProgress = (download: Pick<Download, 'state'>) =>
    download.state === 'downloading' || download.state === 'checking';

/** What a model can do besides talk, as short words. */
export const abilities = (model: Able): Array<string> => [
    ...(model.tools ? [] : ["can't use tools"]),
    ...(model.thinking ? ['thinks'] : []),
    ...(model.vision ? ['sees pictures'] : []),
];

export const choiceOf = (hit: Pick<Hit, 'best' | 'choices'>, quant = hit.best) =>
    hit.choices.find((choice) => choice.quant === quant) ?? hit.choices[0]!;

/** "about 35 tokens a second": an estimate, so rounded to say so. */
export const speedWords = (speed: number) =>
    speed >= 100
        ? 'over 100 tokens a second'
        : `about ${speed < 10 ? Math.max(1, Math.round(speed)) : Math.round(speed / 5) * 5} tokens a second`;

/** "17.5 GB · about 35 tokens a second · 27B · thinks, sees pictures · from unsloth" */
export const hitLine = (hit: Hit, quant = hit.best) =>
    [
        bytes(choiceOf(hit, quant).size),
        speedWords(choiceOf(hit, quant).speed),
        hit.params >= 1 ? `${Math.round(hit.params)}B` : `${hit.params.toFixed(1)}B`,
        abilities(hit).join(', '),
        `from ${hit.by}`,
    ]
        .filter(Boolean)
        .join(' · ');

export const downloadLine = (download: Download) => {
    const share = Math.floor((download.received / Math.max(1, download.total)) * 100);
    const sizes = `${bytes(download.received)} of ${bytes(download.total)}`;
    switch (download.state) {
        case 'downloading':
            return `${share}% · ${sizes}`;
        case 'checking':
            return 'Downloaded. Checking that it runs here…';
        case 'paused':
            return `Paused at ${sizes}`;
        case 'failed':
            return download.problem ?? 'It stopped.';
    }
};

/** These comparisons are shared by desktop and terminal. A size is an actual
 * file variant, not the model's number of parameters. */
export const modelSizes = [
    'All sizes',
    'Under 4 GB',
    '4–8 GB',
    '8–16 GB',
    '16–32 GB',
    '32 GB+',
] as const;
export const modelTypes = [
    'All types',
    'General',
    'Coding',
    'Reasoning',
    'Vision',
    'Tool use',
] as const;
export const modelFits = ['Any fit', 'Runs well', 'Just fits', 'Slow here', 'Too big'] as const;
export const modelSorts = [
    'Suggested',
    'Smallest first',
    'Fastest first',
    'Most downloaded',
] as const;
export const modelFormats = ['GGUF', 'MLX'] as const;
export type ModelFilters = {
    size: (typeof modelSizes)[number];
    type: (typeof modelTypes)[number];
    fit: (typeof modelFits)[number];
    sort: (typeof modelSorts)[number];
};
export const defaultFilters: ModelFilters = {
    size: 'All sizes',
    type: 'All types',
    fit: 'Any fit',
    sort: 'Suggested',
};

export function matchingSize(c: Choice, filter: ModelFilters) {
    if (filter.fit !== 'Any fit' && FIT[c.fit] !== filter.fit) return false;
    const gb = c.size / 1e9;
    switch (filter.size) {
        case 'Under 4 GB':
            return gb < 4;
        case '4–8 GB':
            return gb >= 4 && gb < 8;
        case '8–16 GB':
            return gb >= 8 && gb < 16;
        case '16–32 GB':
            return gb >= 16 && gb < 32;
        case '32 GB+':
            return gb >= 32;
        default:
            return true;
    }
}

type Candidate = Hit & { readonly repo: string; readonly name: string; readonly downloads: number };
const coding =
    /(?:^|[\s._/-])(cod(?:e|er|ing)|starcoder|codestral|devstral|codegemma|deepseekcoder|codellama|qwen\d+(?:\.\d+)?coder)(?:[\s._/-]|$)/i;
function matchingType(hit: Candidate, type: ModelFilters['type']) {
    switch (type) {
        case 'General':
            return (
                !coding.test(hit.name) &&
                !/\b(?:medgemma|medical|embedding|reranker|guard|translate|translator|math)\b/i.test(
                    hit.name,
                )
            );
        case 'Coding':
            return coding.test(hit.name);
        case 'Reasoning':
            return hit.thinking || /\b(?:reasoning|thinking|r1|qwq)\b/i.test(hit.name);
        case 'Vision':
            return hit.vision;
        case 'Tool use':
            return hit.tools;
        default:
            return true;
    }
}

/** Find the same quantization for both filtering and the actual download.
 * When the default falls outside a filter, pick its nearest matching size. */
export function modelMatches<A extends Candidate>(
    hits: readonly A[],
    filter: ModelFilters,
    selected: Readonly<Record<string, string>> = {},
) {
    const results = hits.flatMap((hit) => {
        if (!matchingType(hit, filter.type)) return [];
        const choices = hit.choices.filter((c) => matchingSize(c, filter));
        if (!choices.length) return [];
        const standard = choiceOf(hit);
        const choice =
            choices.find((c) => c.quant === selected[hit.repo]) ??
            choices.find((c) => c.quant === hit.best) ??
            choices.reduce((best, next) =>
                Math.abs(next.size - standard.size) < Math.abs(best.size - standard.size)
                    ? next
                    : best,
            );
        return [{ hit, choice, choices }];
    });
    switch (filter.sort) {
        case 'Smallest first':
            return results.sort((a, b) => a.choice.size - b.choice.size);
        case 'Fastest first':
            return results.sort((a, b) => b.choice.speed - a.choice.speed);
        case 'Most downloaded':
            return results.sort((a, b) => b.hit.downloads - a.hit.downloads);
        default:
            return results;
    }
}

export const combineModels = <A extends { readonly repo: string }>(
    before: readonly A[],
    after: readonly A[],
) => {
    const combined = new Map(before.map((hit) => [hit.repo, hit]));
    for (const item of after) combined.set(item.repo, item);
    return [...combined.values()];
};
