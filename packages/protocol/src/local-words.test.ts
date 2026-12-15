import { describe, expect, it } from 'vitest';
import {
    modelMatches,
    combineModels,
    defaultFilters,
    inProgress,
    machineLine,
    recommendedLocal,
} from './local-words';

const gb = 1024 ** 3;
const mac = { name: 'Apple M3 Pro', memory: 36 * gb, fast: 27 * gb, graphics: true };
const info = { machine: mac, free: 12 * gb, extra: 20e6 };
const size = { quant: 'Q4_K_M', fit: 'good', speed: 15, size: 6 * gb } as const;
const chat = {
    name: 'Everyday',
    context: 32768,
    tools: true,
    thinking: false,
    vision: false,
    by: 'publisher',
    params: 8,
    best: size.quant,
    choices: [size],
};

describe('the local model offered at setup', () => {
    it.each([
        mac,
        { name: 'NVIDIA GeForce', memory: 32 * gb, fast: 16 * gb, graphics: true },
        { name: 'AMD Radeon', memory: 64 * gb, fast: 12 * gb, graphics: true },
    ])('compares the best general assistant to $name', (machine) => {
        expect(machineLine({ machine })).toContain(machine.name);
        expect(
            recommendedLocal({ ...info, machine }, [
                { ...chat, name: 'MedGemma 2' },
                { ...chat, name: 'Qwen Coder' },
                { ...chat, tools: false },
                { ...chat, context: 8192 },
                chat,
                { ...chat, name: 'Runner up' },
            ]),
        ).toBe(chat);
    });
    it.each(['tight', 'slow', 'no'] as const)('never promotes a %s fit', (fit) => {
        expect(recommendedLocal(info, [{ ...chat, choices: [{ ...size, fit }] }])).toBeUndefined();
    });
    it('omits the option when there is no usable recommendation or acceleration', () => {
        expect(recommendedLocal(info, [])).toBeUndefined();
        expect(recommendedLocal(info, [{ ...chat, choices: [] }])).toBeUndefined();
        expect(
            recommendedLocal({ ...info, machine: { ...mac, graphics: false } }, [chat]),
        ).toBeUndefined();
    });
    it('budgets for the runtime and spare disk space, then tries the next ranked model', () => {
        const small = { ...chat, choices: [{ ...size, size: 4 * gb }] };
        const limited = { ...info, free: 8 * gb };
        expect(recommendedLocal(limited, [chat, small])).toBe(small);
        expect(recommendedLocal(limited, [chat])).toBeUndefined();
        expect(recommendedLocal({ ...limited, extra: 0 }, [chat])).toBe(chat);
    });
    it('does not treat paused and failed downloads as models on their way', () => {
        expect(
            ['paused', 'failed', 'checking', 'downloading'].filter((state) =>
                inProgress({ state: state as Parameters<typeof inProgress>[0]['state'] }),
            ),
        ).toEqual(['checking', 'downloading']);
    });
});

describe('browsing local models', () => {
    const big = { ...size, quant: 'Q8', fit: 'no', size: 16e9 } as const;
    const coder = {
        ...chat,
        name: 'Qwen Coder',
        repo: 'a/qwen',
        downloads: 3,
        vision: true,
        choices: [big, size],
        best: big.quant,
    };
    const tiny = {
        ...chat,
        repo: 'a/tiny',
        downloads: 8,
        thinking: true,
        choices: [{ ...size, size: 4e9 }],
    };
    it('filters on one real variant and uses that variant even when a stored preference is too big', () => {
        const matching = modelMatches(
            [coder, tiny],
            { ...defaultFilters, size: '4–8 GB', type: 'Coding', fit: 'Runs well' },
            { [coder.repo]: big.quant },
        );
        expect(matching.map((m) => m.choice.quant)).toEqual([size.quant]);
        expect(matching[0]!.choices.map((c) => c.quant)).toEqual([size.quant]);
        expect(
            modelMatches([coder], { ...defaultFilters, size: '16–32 GB', fit: 'Runs well' }),
        ).toHaveLength(0);
        expect(modelMatches([tiny], { ...defaultFilters, size: 'Under 4 GB' })).toHaveLength(0);
    });
    it('can sort and narrow later pages without repeating a model from the first page', () => {
        const hits = combineModels([coder, tiny], [tiny]);
        expect(
            modelMatches(hits, { ...defaultFilters, type: 'Reasoning' }).map((m) => m.hit.name),
        ).toEqual([tiny.name]);
        expect(
            modelMatches(hits, { ...defaultFilters, type: 'Vision' }).map((m) => m.hit.name),
        ).toEqual([coder.name]);
        expect(
            modelMatches(hits, { ...defaultFilters, sort: 'Smallest first' }).map(
                (m) => m.hit.name,
            ),
        ).toEqual([tiny.name, coder.name]);
    });
});
