import { describe, expect, it } from 'vitest';
import { repeats } from '../src/chords';
import { fuzzyFilter } from '../src/fuzzy';
import { modelRows, type ModelOption } from '../src/model-order';

const m = (id: string, name: string): ModelOption => ({ id, name, provider: id.split('/')[0]! });
const MODELS = [
    m('anthropic/claude-haiku-4-5-20251001', 'Claude Haiku 4.5'),
    m('anthropic/claude-opus-4-5-20251101', 'Claude Opus 4.5'),
    m('anthropic/claude-opus-5-5', 'Claude Opus 5.5'),
    m('anthropic/claude-sonnet-5-5', 'Claude Sonnet 5.5'),
    m('openai/gpt-5.5', 'GPT-5.5'),
    m('openrouter/anthropic/claude-opus-5-5', 'Anthropic: Claude Opus 5.5'),
];
const search = (query: string) =>
    modelRows(MODELS, { query }).flatMap((r) => (r.kind === 'model' ? [r.option.id] : []));

describe('searching models', () => {
    it('takes the words in any order, short forms and missing letters', () => {
        expect(search('opus 5.5')[0]).toBe('anthropic/claude-opus-5-5');
        expect(search('5.5 opus')).toEqual(search('opus 5.5'));
        expect(search('op55')[0]).toBe('anthropic/claude-opus-5-5');
        expect(search('op55')).not.toContain('anthropic/claude-opus-4-5-20251101');
        expect(search('snnet')).toEqual(['anthropic/claude-sonnet-5-5']);
        expect(search('zzz')).toEqual([]);
    });

    it('still puts the newest first among equals, and lists them all without a search', () => {
        expect(search('claude opus').slice(0, 2)).toEqual([
            'anthropic/claude-opus-5-5',
            'anthropic/claude-opus-4-5-20251101',
        ]);
        expect(search('')).toHaveLength(MODELS.length);
    });

    it('takes a whole id, as the list completes it', () => {
        expect(search('openai/gpt-5.5')[0]).toBe('openai/gpt-5.5');
        expect(search('anthropic/claude-opus-5-5')[0]).toBe('anthropic/claude-opus-5-5');
    });
});

describe('searching commands', () => {
    const find = (query: string) =>
        fuzzyFilter(['new', 'name', 'scoped-models', 'model', 'sedge', 'session'], query, (c) => [
            c,
        ]);

    it('puts the command itself first, then those starting so, then the rest', () => {
        expect(find('model')).toEqual(['model', 'scoped-models']);
        expect(find('se')).toEqual(['sedge', 'session']);
        expect(find('sm')).toEqual(['scoped-models']);
    });
});

describe('a held key', () => {
    it('keeps moving through a list, but does nothing else twice', () => {
        for (const key of ['up', 'down', 'pageup', 'pagedown']) expect(repeats(key)).toBe(true);
        for (const key of ['enter', 'escape', 'mod+n']) expect(repeats(key)).toBe(false);
    });
});
