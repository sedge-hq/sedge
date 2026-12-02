import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { loadPi } from './load-pi';

/** The models you picked with `/scoped-models`, as JSON: the desktop app lists them first. */
export const MODELS_STATUS = 'sedge-models';

/**
 * Commands pi's terminal has built in and its RPC mode, which the desktop app's chat runs on, has
 * no call for. Registered only there: in the terminal pi's own answer to these names.
 */
export const registerAppCommands = (pi: ExtensionAPI) => {
    pi.on('session_start', (_event, ctx) => {
        if (ctx.mode !== 'rpc') return;
        ctx.ui.setStatus(
            MODELS_STATUS,
            JSON.stringify(ctx.scopedModels.map(({ model }) => `${model.provider}/${model.id}`)),
        );

        pi.registerCommand('trust', {
            description: "Whether to use this folder's own skills, extensions and settings",
            handler: async (_args, ctx) => {
                const { getAgentDir, ProjectTrustStore } = await loadPi();
                const store = new ProjectTrustStore(getAgentDir());
                const saved = store.get(ctx.cwd);
                const picked = await ctx.ui.select(
                    `Trust ${ctx.cwd}?\n\nTrusted, its own skills, prompts, extensions, MCP servers and settings (.pi and .agents) are used, and extensions run with your rights.${
                        saved === null ? '' : ` Now: ${saved ? 'trusted' : 'not trusted'}.`
                    }`,
                    ['Trust', "Don't trust"],
                );
                if (!picked) return;
                store.set(ctx.cwd, picked === 'Trust');
                ctx.ui.notify('Saved. /reload uses it in this chat.', 'info');
            },
        });

        pi.registerCommand('tree', {
            description: 'Go to another point of this chat: /tree <entry id>',
            handler: async (args, ctx) => {
                const id = args.trim();
                if (!id) return ctx.ui.notify('Usage: /tree <entry id>', 'warning');
                await ctx.navigateTree(id);
            },
        });

        // The app itself may only touch its own files; these are wherever you keep them.
        pi.registerCommand('export', {
            description: 'Save this chat as a .jsonl file: /export <path>',
            handler: async (args, ctx) => {
                const from = ctx.sessionManager.getSessionFile();
                if (!from) return ctx.ui.notify('Nothing in this chat yet.', 'info');
                const to = resolve(ctx.cwd, args.trim());
                await copyFile(from, to);
                ctx.ui.notify(`Saved to ${to}`, 'info');
            },
        });

        pi.registerCommand('import', {
            description: 'Open a chat saved as .jsonl: /import <path>',
            handler: async (args, ctx) => {
                const from = resolve(ctx.cwd, args.trim());
                const [first = '', ...rest] = (await readFile(from, 'utf8')).split('\n');
                let header: { type?: string } = {};
                try {
                    header = JSON.parse(first) as { type?: string };
                } catch {
                    // Not a chat, as below.
                }
                if (header.type !== 'session')
                    return ctx.ui.notify(`${from} isn't a saved chat.`, 'warning');
                // It goes on here, whatever folder it came from.
                const dir = ctx.sessionManager.getSessionDir();
                const to = join(dir, `${Date.now()}-${basename(from)}`);
                await mkdir(dir, { recursive: true });
                await writeFile(
                    to,
                    [JSON.stringify({ ...header, cwd: ctx.cwd }), ...rest].join('\n'),
                );
                await ctx.switchSession(to);
            },
        });

        pi.registerCommand('scoped-models', {
            description: 'The models listed first: /scoped-models [provider/model …]',
            handler: async (args, ctx) => {
                const { getAgentDir, SettingsManager } = await loadPi();
                const ids = args.trim().split(/\s+/).filter(Boolean);
                const settings = SettingsManager.create(ctx.cwd, getAgentDir());
                // pi starts new chats on one of these, so the model you chose for them stays in.
                const usual = `${settings.getDefaultProvider()}/${settings.getDefaultModel()}`;
                if (ids.length > 0 && settings.getDefaultModel() && !ids.includes(usual))
                    ids.unshift(usual);
                settings.setEnabledModels(ids.length > 0 ? ids : undefined);
                await settings.flush();
                ctx.ui.setStatus(MODELS_STATUS, JSON.stringify(ids));
            },
        });
    });
};
