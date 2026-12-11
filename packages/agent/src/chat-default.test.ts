import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as pi from '@earendil-works/pi-coding-agent';
import { describe, expect, test } from 'vitest';
import { readChatDefault, writeChatDefault } from './chat-default';

const setup = async (settings?: Record<string, unknown>) => {
    const agentDir = await mkdtemp(join(tmpdir(), 'sedge-chat-default-'));
    const cwd = await mkdtemp(join(tmpdir(), 'sedge-chat-cwd-'));
    if (settings) await writeFile(join(agentDir, 'settings.json'), JSON.stringify(settings));
    return { agentDir, cwd };
};

describe('the default for new chats', () => {
    test("reads pi's default model and thinking level", async () => {
        const { agentDir, cwd } = await setup({
            defaultProvider: 'anthropic',
            defaultModel: 'claude-opus-5-5',
            defaultThinkingLevel: 'high',
        });
        expect(readChatDefault(pi, agentDir, cwd)).toEqual({
            model: 'anthropic/claude-opus-5-5',
            thinking: 'high',
        });
    });

    test('is none when pi has none', async () => {
        const { agentDir, cwd } = await setup();
        expect(readChatDefault(pi, agentDir, cwd)).toEqual({ model: null, thinking: null });
    });

    test("changes it in pi's settings and keeps the rest of them", async () => {
        const { agentDir, cwd } = await setup({
            defaultProvider: 'anthropic',
            defaultModel: 'claude-opus-5-5',
            defaultThinkingLevel: 'high',
            theme: 'system/system',
            packages: ['npm:pi-xai-oauth'],
        });
        const now = await writeChatDefault(pi, agentDir, cwd, {
            model: 'openai-codex/gpt-6.2-astra',
        });
        expect(now).toEqual({ model: 'openai-codex/gpt-6.2-astra', thinking: 'high' });
        expect(await writeChatDefault(pi, agentDir, cwd, { thinking: 'medium' })).toEqual({
            model: 'openai-codex/gpt-6.2-astra',
            thinking: 'medium',
        });
        const saved = JSON.parse(await readFile(join(agentDir, 'settings.json'), 'utf8'));
        expect(saved).toEqual({
            defaultProvider: 'openai-codex',
            defaultModel: 'gpt-6.2-astra',
            defaultThinkingLevel: 'medium',
            theme: 'system/system',
            packages: ['npm:pi-xai-oauth'],
        });
    });

    test('refuses a model without its provider, or a level pi has not', async () => {
        const { agentDir, cwd } = await setup({ defaultProvider: 'a', defaultModel: 'b' });
        await expect(writeChatDefault(pi, agentDir, cwd, { model: 'gpt' })).rejects.toThrow(
            'provider/model',
        );
        await expect(writeChatDefault(pi, agentDir, cwd, { thinking: 'loud' })).rejects.toThrow(
            'thinking level',
        );
        expect(readChatDefault(pi, agentDir, cwd)).toEqual({ model: 'a/b', thinking: null });
    });

    test("a settings file pi can't read isn't written over", async () => {
        const { agentDir, cwd } = await setup();
        await writeFile(join(agentDir, 'settings.json'), '{ broken');
        await expect(writeChatDefault(pi, agentDir, cwd, { model: 'a/b' })).rejects.toThrow(
            /couldn't be read, so nothing was changed/,
        );
        expect(await readFile(join(agentDir, 'settings.json'), 'utf8')).toBe('{ broken');
    });
});
