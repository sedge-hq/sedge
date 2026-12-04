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
        ? `${machine.name}, ${memory}. Models up to about ${Math.floor(well / 1e9)} GB fit.`
        : `${machine.name}, ${memory}, no graphics card that sedge knows. Small models work, slowly.`;
};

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
