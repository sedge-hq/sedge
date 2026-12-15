import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { saveConfig, sedgePaths } from '@sedge-hq/core';
import { Effect } from 'effect';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { registerAgentTools } from './agent-tools';
import { registerAppTools } from './app-tools';
import { registerWorkflowTools } from './workflow-tools';
import { chatPermissions } from './chat-permissions';
import type { WithDaemon } from './connection-tools';

const PAGE = `<ui-button><button>Add</button></ui-button>
<script type="module">sedge.on('change', () => undefined); await sedge.ready;</script>`;

type Execute = (
    id: string,
    params: Record<string, unknown>,
    signal: undefined,
    update: undefined,
    ctx: { ui: { confirm: (title: string, detail: string) => Promise<boolean> } },
) => Promise<{ content: Array<{ text: string }> }>;

/** A chat with its permissions set as `chat` says (permissions.chat), and the app tools. */
const chat = async (chat: 'allow' | 'ask', consent = true) => {
    const paths = sedgePaths(await mkdtemp(join(tmpdir(), 'sedge-free-')));
    await saveConfig(paths, { permissions: { chat } });
    const tools = new Map<string, Execute>();
    const pi = {
        registerTool: (tool: { name: string; execute: Execute }) =>
            tools.set(tool.name, tool.execute),
        registerCommand: () => undefined,
        on: () => undefined,
        appendEntry: () => undefined,
    } as unknown as ExtensionAPI;
    const saved: string[] = [];
    const client = {
        App: () => Effect.fail(new Error('none')),
        SaveApp: ({ name }: { name: string }) => Effect.sync(() => void saved.push(name)),
        SaveDashboard: () => Effect.sync(() => void saved.push('dashboard')),
        SetNamedValue: () => Effect.sync(() => void saved.push('value')),
        RemoveWorkflow: () => Effect.sync(() => void saved.push('removed')),
        Agents: () => Effect.succeed([]),
        SaveAgent: ({ name }: { name: string }) =>
            Effect.sync(() => {
                saved.push(`agent:${name}`);
                return {
                    name,
                    purpose: 'x',
                    connections: [],
                    memory: '/m',
                    running: false,
                    pending: 0,
                };
            }),
    };
    const withDaemon = ((use: (d: unknown) => Effect.Effect<unknown, unknown>) =>
        Effect.runPromise(use({ client }) as Effect.Effect<unknown>)) as WithDaemon;
    chatPermissions(paths)(pi, withDaemon);
    registerAppTools(pi, withDaemon);
    registerAgentTools(pi, withDaemon);
    registerWorkflowTools(pi, withDaemon);
    const asked: string[] = [];
    const ui = { ui: { confirm: async (title: string) => (asked.push(title), consent) } };
    await tools.get('save_app')!(
        'call',
        { name: 'board', entry: { title: 'Board' }, html: PAGE },
        undefined,
        undefined,
        ui,
    );
    await tools.get('create_agent')!(
        'call',
        { name: 'ci', purpose: 'Watch CI', icon: '🚦' },
        undefined,
        undefined,
        ui,
    );
    const change = (tool: string, input: Record<string, unknown>) =>
        tools.get(tool)!('call', input, undefined, undefined, ui);
    return { asked, saved, change };
};

describe('saving an app or an agent from a chat', () => {
    it("doesn't ask when the chat runs freely, and asks when it asks first", async () => {
        const free = await chat('allow');
        expect(free.asked).toEqual([]);
        expect(free.saved).toEqual(['board', 'agent:ci']);
        const careful = await chat('ask');
        expect(careful.asked).toEqual(['Make the app "Board"?', 'Create the agent "ci"?']);
        expect(careful.saved).toEqual(['board', 'agent:ci']);
    });
    it('keeps setup permissions with the chat that called the tool, including removals', async () => {
        const free = await chat('allow', false);
        const careful = await chat('ask', false);
        for (const { change } of [free, careful]) {
            await change('save_dashboard', {
                name: 'home',
                dashboard: { title: 'Home', tiles: [] },
            });
            await change('set_value', { name: 'mode', value: 'away' });
            await change('remove_workflow', { name: 'morning' });
        }
        expect(free.asked).toEqual([]);
        expect(free.saved).toEqual(['board', 'agent:ci', 'dashboard', 'value', 'removed']);
        expect(careful.asked).toHaveLength(5);
        expect(careful.saved).toEqual([]);
    });
});
