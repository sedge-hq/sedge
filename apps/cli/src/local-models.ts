import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import {
    LOCAL_PROVIDER,
    localModelsFile,
    localProvider,
    readLocalModels,
    type SedgePaths,
} from '@sedge-hq/core';
import {
    bytes,
    choiceOf,
    downloadLine,
    FIT,
    hitLine,
    type LocalDownload,
    type LocalModelHit,
    type LocalModelInfo,
    machineLine,
} from '@sedge-hq/protocol';
import { unwatchFile, watchFile } from 'node:fs';
import type { Daemon } from './client';
import type { Effect } from 'effect';

type WithDaemon = <A, E>(use: (daemon: Daemon['Service']) => Effect.Effect<A, E>) => Promise<A>;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

type Chosen =
    | { readonly do: 'suggest' }
    | { readonly do: 'search' }
    | { readonly do: 'download'; readonly each: LocalDownload }
    | { readonly do: 'model'; readonly each: LocalModelInfo };

/** Puts a menu up and gives back what was chosen, not the words it was shown with. */
const pick = async <A>(
    ctx: ExtensionContext,
    title: string,
    options: ReadonlyArray<readonly [string, A]>,
): Promise<A | undefined> => {
    const chosen = await ctx.ui.select(
        title,
        options.map(([label]) => label),
    );
    return options.find(([label]) => label === chosen)?.[1];
};

/**
 * Models that run on this computer, in the TUI and in the app's chats: as one more provider, kept up
 * with what the daemon has, and `/local-models` to find, download and remove them (the app's
 * Settings › Models does the same).
 */
export const registerLocalModels = (
    pi: ExtensionAPI,
    paths: SedgePaths,
    withDaemon: WithDaemon,
) => {
    const offer = () => {
        const provider = localProvider(readLocalModels(paths.home));
        if (provider) pi.registerProvider(LOCAL_PROVIDER, provider);
        else pi.unregisterProvider(LOCAL_PROVIDER);
    };
    offer();
    const file = localModelsFile(paths.home);
    pi.on('session_start', () => {
        unwatchFile(file, offer);
        watchFile(file, { interval: 2_000, persistent: false }, offer);
    });
    pi.on('session_shutdown', () => unwatchFile(file, offer));

    const download = async (ctx: ExtensionContext, hit: LocalModelHit) => {
        const quant =
            hit.choices.length === 1
                ? hit.best
                : await pick(ctx, `${hit.name}: which size?`, [
                      [`${bytes(choiceOf(hit).size)} · the usual choice`, hit.best] as const,
                      ...hit.choices
                          .filter((choice) => choice.quant !== hit.best && choice.fit !== 'no')
                          .map(
                              (choice) =>
                                  [
                                      `${bytes(choice.size)} · ${FIT[choice.fit]} · ${choice.quant}`,
                                      choice.quant,
                                  ] as const,
                          ),
                  ]);
        if (!quant) return;
        await withDaemon(({ client }) => client.DownloadLocalModel({ repo: hit.repo, quant }));
        ctx.ui.notify(
            `Downloading ${hit.name}. It goes on while you do other things; /local-models shows how far it is, and /model has it once it's here.`,
            'info',
        );
    };

    const search = async (ctx: ExtensionContext, query: string) => {
        ctx.ui.setStatus('local-models', 'looking for models…');
        const hits = await withDaemon(({ client }) =>
            client.SearchLocalModels(query ? { query } : {}),
        ).finally(() => ctx.ui.setStatus('local-models', undefined));
        if (hits.length === 0)
            return ctx.ui.notify(
                query ? `No models found for “${query}”.` : 'Nothing to suggest for this computer.',
                'info',
            );
        const hit = await pick(
            ctx,
            query ? `Models for “${query}”` : 'Suggested for this computer',
            hits.map((each) => [
                `${each.name}  ${FIT[choiceOf(each).fit]} · ${hitLine(each)}`,
                each,
            ]),
        );
        if (hit) await download(ctx, hit);
    };

    const manage = async (ctx: ExtensionContext) => {
        const info = await withDaemon(({ client }) => client.LocalModels());
        const chosen = await pick<Chosen>(ctx, machineLine(info), [
            ['See what suits this computer', { do: 'suggest' }] as const,
            ['Search by name…', { do: 'search' }] as const,
            ...info.downloads.map(
                (each) =>
                    [`${each.name}  ${downloadLine(each)}`, { do: 'download', each }] as const,
            ),
            ...info.models.map(
                (each) =>
                    [
                        `${each.name}  ${bytes(each.size)}${each.speed ? ` · ${Math.round(each.speed)} tokens a second` : ''}`,
                        { do: 'model', each },
                    ] as const,
            ),
        ]);
        if (!chosen) return;
        if (chosen.do === 'suggest') return search(ctx, '');
        if (chosen.do === 'search') {
            const query = await ctx.ui.input(
                'Search models',
                'a name, or an address on huggingface.co',
            );
            return query?.trim() ? search(ctx, query.trim()) : undefined;
        }
        const { id, name } = chosen.each;
        if (chosen.do === 'download') {
            const going = chosen.each.state === 'downloading' || chosen.each.state === 'checking';
            const next = await pick(ctx, name, [
                [going ? 'Pause' : 'Go on', 'pause'] as const,
                ['Cancel and delete what was downloaded', 'remove'] as const,
            ]);
            if (next === 'pause')
                await withDaemon(({ client }) => client.PauseLocalModel({ id, resume: !going }));
            if (next === 'remove')
                await withDaemon(({ client }) => client.RemoveLocalModel({ id }));
            return;
        }
        const next = await pick(ctx, name, [
            ['Use it in this chat', 'use'] as const,
            [`Delete it (frees ${bytes(chosen.each.size)})`, 'remove'] as const,
        ]);
        if (next === 'use') {
            offer();
            const model = ctx.modelRegistry.find(LOCAL_PROVIDER, id);
            if (!model || !(await pi.setModel(model)))
                return ctx.ui.notify(`${name} isn't there yet. Try again in a moment.`, 'warning');
            ctx.ui.notify(`This chat uses ${name} now.`, 'info');
        }
        if (next === 'remove') {
            if (!(await ctx.ui.confirm(`Delete ${name}?`, 'You can download it again.'))) return;
            await withDaemon(({ client }) => client.RemoveLocalModel({ id }));
            offer();
            ctx.ui.notify(`${name} is deleted.`, 'info');
        }
    };

    pi.registerCommand('local-models', {
        description: 'Models that run on this computer: /local-models [what to search for]',
        handler: async (args, ctx) => {
            if (!ctx.hasUI) return;
            try {
                await (args.trim() ? search(ctx, args.trim()) : manage(ctx));
            } catch (error) {
                ctx.ui.notify(errorText(error), 'error');
            }
        },
    });
};
