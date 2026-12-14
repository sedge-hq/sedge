import { expect, test } from 'vitest';
import {
    byFamiliarity,
    FEATURED,
    otherWay,
    providerLine,
    providerMatches,
    providerName,
} from './provider-words';

const provider = (
    id: string,
    name: string,
    methods: Array<{ type: 'oauth' | 'api_key' }> = [],
) => ({
    id,
    name,
    methods,
    models: 3,
});

test('a connected provider lists its models without asking for a key again', () => {
    expect(
        providerLine({
            ...provider('local', 'Local', [{ type: 'api_key' }]),
            models: 1,
            signedIn: { type: 'api_key' },
        }),
    ).toBe('1 model');
});

test('the accounts most people have come first, by the names they know', () => {
    const all = [
        provider('zai', 'Z.AI'),
        provider('openai-codex', 'OpenAI Codex'),
        provider('google', 'Google'),
        provider('openai', 'OpenAI'),
        provider('anthropic', 'Anthropic'),
    ];
    expect(all.toSorted(byFamiliarity).map(providerName)).toEqual([
        'Claude',
        'ChatGPT',
        'Gemini',
        'ChatGPT (older sign-in)',
        'Z.AI',
    ]);
});

test("a provider is found by its maker's name and by what it's called", () => {
    const openai = provider('openai', 'OpenAI');
    for (const query of ['chatgpt', 'OpenAI', ' gpt'])
        expect(providerMatches(openai, query)).toBe(true);
    expect(providerMatches(openai, 'claude')).toBe(false);
});

test('the line says what you need, and when there is no way to sign in', () => {
    expect(
        providerLine({
            ...provider('openai', 'OpenAI'),
            methods: [{ type: 'oauth', subscription: true }, { type: 'api_key' }],
        }),
    ).toBe('OpenAI · with your plan or an API key · 3 models');
    expect(providerLine(provider('x', 'X'))).toContain('from the environment only');
});

test('only ChatGPT has a second way to the same account', () => {
    expect(otherWay('openai')).toBe('openai-codex');
    expect(otherWay('anthropic')).toBeNull();
});

test('looking for Microsoft finds what works with a Microsoft account or resource', () => {
    const copilot = provider('github-copilot', 'GitHub Copilot');
    const azure = provider('azure', 'Azure');
    for (const p of [copilot, azure]) expect(providerMatches(p, 'microsoft')).toBe(true);
    expect(providerName(azure)).toBe('Microsoft Foundry (Azure)');
    expect(FEATURED).not.toContain('azure');
});
