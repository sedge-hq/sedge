import { describe, expect, it } from 'vitest';
import {
    chosenModel,
    modelRows,
    splitSetting,
    newestFirst,
    remember,
    versionOf,
    type ModelOption,
} from '../src/model-order';

const m = (id: string, name: string): ModelOption => ({ id, name, provider: id.split('/')[0]! });
const OPTIONS = [
    m('anthropic/claude-haiku-4-5-20251001', 'Claude Haiku 4.5'),
    m('anthropic/claude-opus-5-5', 'Claude Opus 5.5'),
    m('anthropic/claude-3-7-sonnet-20250219', 'Claude Sonnet 3.7'),
    m('anthropic/claude-sonnet-4-5-20250929', 'Claude Sonnet 4.5'),
    m('openai/gpt-4o', 'GPT-4o'),
    m('openai/gpt-5.5', 'GPT-5.5'),
    m('google/gemini-2.5-pro', 'Gemini 2.5 Pro'),
];
it('never switches to another local tag when the saved model is unavailable', () => {
    const available = ['local/code', 'local/code:8b', 'local/code:high'].map((id) => ({ id }));
    const current = (daemon: string) => chosenModel({ daemon, available })?.id;
    expect(current('local/code:32b')).toBeUndefined();
    expect(current('local/code:8b:low')).toBe('local/code:8b');
    expect(current('local/code:high')).toBe('local/code:high');
    expect(splitSetting('local/code:high:low', available)).toEqual({
        id: 'local/code:high',
        level: 'low',
    });
});

const names = (rows: ReturnType<typeof modelRows>) =>
    rows.map((r) => (r.kind === 'header' ? `# ${r.label}` : r.option.name));

describe('the model list', () => {
    it('reads a version and a date from the id', () => {
        expect(versionOf(OPTIONS[0]!)).toEqual({ version: [4, 5], date: 20251001 });
        expect(versionOf(OPTIONS[5]!).version).toEqual([5, 5]);
    });

    it('puts the newest model first, not the alphabetically first', () => {
        expect(
            OPTIONS.slice(0, 4)
                .sort(newestFirst)
                .map((o) => o.name),
        ).toEqual([
            'Claude Opus 5.5',
            'Claude Haiku 4.5',
            'Claude Sonnet 4.5',
            'Claude Sonnet 3.7',
        ]);
    });

    it('groups by provider, newest first in each', () => {
        expect(names(modelRows(OPTIONS, {}))).toEqual([
            '# anthropic',
            'Claude Opus 5.5',
            'Claude Haiku 4.5',
            'Claude Sonnet 4.5',
            'Claude Sonnet 3.7',
            '# google',
            'Gemini 2.5 Pro',
            '# openai',
            'GPT-5.5',
            'GPT-4o',
        ]);
    });

    it('floats the models used lately to the top and marks the current one', () => {
        const rows = modelRows(OPTIONS, {
            current: 'openai/gpt-4o',
            recent: ['openai/gpt-4o', 'gone/model', 'google/gemini-2.5-pro'],
        });
        expect(names(rows).slice(0, 4)).toEqual([
            '# Recent',
            'GPT-4o',
            'Gemini 2.5 Pro',
            '# anthropic',
        ]);
        const choices = rows.filter((r) => r.kind === 'model');
        expect(choices.filter((r) => r.current).map((r) => r.option.name)).toEqual(['GPT-4o']);
        expect(choices.length).toBe(OPTIONS.length);
        expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
    });

    it('offers each model once, keeps the active one in view and searches familiar names', () => {
        const current = 'google/gemini-2.5-pro';
        const rows = modelRows([...OPTIONS, ...OPTIONS], {
            current,
            recent: ['openai/gpt-4o'],
            first: [current, 'openai/gpt-4o', 'openai/gpt-5.5'],
        });
        const choices = rows.filter((r) => r.kind === 'model');
        expect(choices[0]?.option.id).toBe(current);
        expect(choices.length).toBe(OPTIONS.length);
        expect(names(modelRows(OPTIONS, { query: 'chatgpt' }))).toEqual([
            '# openai',
            'GPT-5.5',
            'GPT-4o',
        ]);
    });

    it('filters by a search, without the recent group', () => {
        expect(names(modelRows(OPTIONS, { query: 'sonnet', recent: ['openai/gpt-4o'] }))).toEqual([
            '# anthropic',
            'Claude Sonnet 4.5',
            'Claude Sonnet 3.7',
        ]);
    });

    it('remembers the latest pick first, once', () => {
        expect(remember(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c']);
    });
});
