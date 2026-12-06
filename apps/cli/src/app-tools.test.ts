import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Effect } from 'effect';
import { describe, expect, it } from 'vitest';
import { registerAppTools } from './app-tools';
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

/** The chat's app tools on a stand-in daemon that has `apps` (name → title and page). */
const chat = (apps: Record<string, { title: string; html: string }>) => {
    const tools = new Map<string, Execute>();
    const pi = {
        registerTool: (tool: { name: string; execute: Execute }) =>
            tools.set(tool.name, tool.execute),
        registerCommand: () => undefined,
    } as unknown as ExtensionAPI;
    const saved: string[] = [];
    const client = {
        App: ({ name }: { name: string }) =>
            apps[name]
                ? Effect.succeed({ entry: { title: apps[name].title }, html: apps[name].html })
                : Effect.fail(new Error(`There's no app called ${name}.`)),
        SaveApp: ({ name }: { name: string }) => Effect.sync(() => void saved.push(name)),
    };
    const withDaemon = ((use: (d: unknown) => Effect.Effect<unknown, unknown>) =>
        Effect.runPromise(use({ client }) as Effect.Effect<unknown>)) as WithDaemon;
    registerAppTools(pi, withDaemon);
    const asked: Array<{ title: string; detail: string }> = [];
    const save = async (name: string, html: string, yes = true) =>
        (
            await tools.get('save_app')!(
                'call',
                { name, entry: { title: 'To do' }, html },
                undefined,
                undefined,
                {
                    ui: {
                        confirm: async (title, detail) => (asked.push({ title, detail }), yes),
                    },
                },
            )
        ).content[0]!.text;
    return { save, asked, saved };
};

describe("a chat's save_app", () => {
    it("says it changes the app you have, and what it replaces, so a greeting can't remake it unnoticed", async () => {
        const { save, asked, saved } = chat({ todo: { title: 'To do', html: 'x'.repeat(12_000) } });
        const said = await save('todo', PAGE, false);
        expect(asked[0]!.title).toBe('Change the app "To do"?');
        expect(asked[0]!.detail).toContain('replaces the page "To do" has now (12 KB)');
        expect(said).toBe('The user declined.');
        expect(saved).toEqual([]);
    });

    it('asks to make a new one as new', async () => {
        const { save, asked, saved } = chat({});
        await save('reading', PAGE);
        expect(asked[0]!.title).toBe('Make the app "To do"?');
        expect(asked[0]!.detail).not.toContain('replaces');
        expect(saved).toEqual(['reading']);
    });

    it("sends a page that can't work back to the model without asking you", async () => {
        const { save, asked, saved } = chat({});
        const said = await save('stub', '<form><input><button>Add</button></form>');
        expect(asked).toEqual([]);
        expect(saved).toEqual([]);
        expect(said).toMatch(/wasn't asked.*no <script>/);
    });
});
