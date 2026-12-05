import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import type { Effect } from 'effect';
import type { Daemon } from './client';
import { askSecret } from './secret-dialog';

type WithDaemon = <A, E>(use: (daemon: Daemon['Service']) => Effect.Effect<A, E>) => Promise<A>;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
const counted = (n: number) => (n === 1 ? '1 model' : `${n} models`);

/**
 * `/endpoints` in the TUI: OpenAI-compatible servers of your own (a company's gateway, Azure, Ollama,
 * LM Studio, vLLM), added and removed. The app has them on Models. Their models are in /model at once.
 */
export const registerEndpoints = (pi: ExtensionAPI, withDaemon: WithDaemon) => {
    /** `known`: one running on this computer, so its name is, and whether it wants a key. */
    const add = async (
        ctx: ExtensionContext,
        typed: string,
        known?: { name: string; locked: boolean },
    ) => {
        const url = typed || (await ctx.ui.input('Its address', 'https://api.example.com/v1'));
        if (!url?.trim()) return;
        const name = known?.name ?? (await ctx.ui.input('What to call it', 'Work'));
        if (!name?.trim()) return;
        const key =
            known && !known.locked
                ? undefined
                : await askSecret(
                      ctx,
                      `${name.trim()}: API key`,
                      /\.azure\./i.test(url)
                          ? 'Kept with your other model keys. Leave it empty to use your Microsoft account (run `az login` first).'
                          : 'Kept with your other model keys. Leave it empty if the server wants none.',
                      true,
                  );
        const ask = (models: Array<string>) =>
            withDaemon(({ client }) =>
                client.AddEndpoint({
                    name: name.trim(),
                    url: url.trim(),
                    ...(key ? { key } : {}),
                    ...(models.length ? { models } : {}),
                }),
            );
        const added = await ask([]).catch(async (error: unknown) => {
            if (!/say which models/i.test(errorText(error))) throw error;
            ctx.ui.notify(errorText(error), 'info');
            const names = await ctx.ui.input(
                'Which models to use?',
                'their names, with commas between',
            );
            const models = (names ?? '').split(',').flatMap((each) => each.trim() || []);
            if (models.length === 0) throw error;
            return ask(models);
        });
        ctx.ui.notify(
            `${added.name} is added, with ${counted(added.models.length)}: /model has them.`,
            'info',
        );
    };

    pi.registerCommand('endpoints', {
        description: 'OpenAI-compatible servers of your own: /endpoints [address to add]',
        handler: async (args, ctx) => {
            // The key is typed into a hidden field, which only the terminal draws (the app has a form).
            if (ctx.mode !== 'tui')
                return ctx.ui.notify('Run `sedge` in a terminal, then /endpoints.', 'info');
            try {
                if (args.trim()) return await add(ctx, args.trim());
                const [there, running] = await Promise.all([
                    withDaemon(({ client }) => client.Endpoints()),
                    withDaemon(({ client }) => client.FindServers()),
                ]);
                const labels = there.map(
                    (each) => `Remove ${each.name}  ${each.url} · ${counted(each.models.length)}`,
                );
                const here = running.map(
                    (each) =>
                        `Add ${each.name}  running on this computer · ${each.locked ? 'wants a key' : counted(each.models)}`,
                );
                const ADD = 'Add an endpoint…';
                const chosen = await ctx.ui.select('Endpoints', [...here, ADD, ...labels]);
                if (chosen === ADD) return await add(ctx, '');
                const found = running[here.indexOf(chosen ?? '')];
                if (found) return await add(ctx, found.url, found);
                const endpoint = there[labels.indexOf(chosen ?? '')];
                if (!endpoint) return;
                if (!(await ctx.ui.confirm(`Remove ${endpoint.name}?`, 'Its key goes too.')))
                    return;
                await withDaemon(({ client }) => client.RemoveEndpoint({ id: endpoint.id }));
                ctx.ui.notify(`${endpoint.name} is removed.`, 'info');
            } catch (error) {
                ctx.ui.notify(errorText(error), 'error');
            }
        },
    });
};
