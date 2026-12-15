import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import {
    endpointsFile,
    keepProviders,
    LOCAL_PROVIDER,
    localModelsFile,
    sedgeProviders,
    type SedgePaths,
} from '@sedge-hq/core';
import {
    bytes,
    combineModels,
    defaultFilters,
    modelMatches,
    modelSizes,
    modelTypes,
    modelFits,
    modelSorts,
    modelFormats,
    type ModelFilters,
    downloadLine,
    FIT,
    hitLine,
    type LocalDownload,
    type LocalModelHit,
    type LocalModelInfo,
    machineLine,
    inProgress,
    type LocalModelsInfo,
    recommendedLocal,
    roomForModel,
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
    const offer = keepProviders(pi, () => sedgeProviders(paths.home));
    offer();
    const files = [localModelsFile(paths.home), endpointsFile(paths.home)];
    pi.on('session_start', () => {
        for (const file of files) {
            unwatchFile(file, offer);
            watchFile(file, { interval: 2_000, persistent: false }, offer);
        }
    });
    pi.on('session_shutdown', () => {
        for (const file of files) unwatchFile(file, offer);
    });

    const download = async (ctx: ExtensionContext, hit: LocalModelHit, info: LocalModelsInfo) => {
        const sizes = hit.choices.filter(
            (choice) => choice.fit !== 'no' && roomForModel(info.free, choice.size + info.extra),
        );
        if (!sizes.length) {
            ctx.ui.notify(
                hit.choices.every((c) => c.fit === 'no')
                    ? 'This model needs more memory.'
                    : `This download needs more disk space. ${bytes(info.free)} is free.`,
                'warning',
            );
            return;
        }
        const quant = await pick(
            ctx,
            `Download ${hit.name} from ${hit.by}? · ${bytes(info.free)} free`,
            sizes
                .toSorted((a, b) => Number(b.quant === hit.best) - Number(a.quant === hit.best))
                .map(
                    (choice) =>
                        [
                            `${bytes(choice.size + info.extra)} · ${FIT[choice.fit]} · ${choice.quant}${choice.quant === hit.best ? ' · suggested' : ''}`,
                            choice.quant,
                        ] as const,
                ),
        );
        if (!quant) return;
        await withDaemon(({ client }) => client.DownloadLocalModel({ repo: hit.repo, quant }));
        ctx.ui.notify(
            `Downloading ${hit.name}. It goes on while you do other things; /local-models shows how far it is, and /model has it once it's here.`,
            'info',
        );
    };

    const search = async (ctx: ExtensionContext, query: string, known?: LocalModelsInfo) => {
        const info = known ?? (await withDaemon(({ client }) => client.LocalModels()));
        let format: 'GGUF' | 'MLX' = 'GGUF';
        let filter: ModelFilters = defaultFilters;
        let hits: LocalModelHit[] = [];
        let cursor: string | undefined;
        let index = 0;
        const size = 8;
        const load = async (more = false) => {
            ctx.ui.setStatus('local-models', 'Finding models…');
            try {
                if (!more) {
                    hits = [];
                    index = 0;
                    cursor = undefined;
                    if (!query && format === 'GGUF') {
                        const first = await withDaemon(({ client }) =>
                            client.SearchLocalModels({}),
                        );
                        const best = recommendedLocal(info, first);
                        hits = best ? [best, ...first.filter((hit) => hit !== best)] : [...first];
                        if (hits.length) {
                            cursor = '';
                            return;
                        }
                    }
                }
                const result = await withDaemon(({ client }) =>
                    client.BrowseLocalModels({
                        query,
                        format: format === 'MLX' ? 'mlx' : 'gguf',
                        ...(cursor ? { cursor } : {}),
                    }),
                );
                const count = modelMatches(hits, filter).length;
                hits = combineModels(hits, result.hits);
                cursor = result.next;
                const newCount = modelMatches(hits, filter).length;
                if (more && newCount > count)
                    index = filter.sort === 'Suggested' ? Math.floor(count / size) : 0;
                if (more && newCount === count)
                    ctx.ui.notify(
                        'No new matches in this batch. Try a different filter or load more.',
                        'info',
                    );
            } finally {
                ctx.ui.setStatus('local-models', undefined);
            }
        };
        await load();
        for (;;) {
            const matches = modelMatches(hits, filter);
            const start = index * size;
            const page = matches.slice(start, start + size);
            const best = !query && format === 'GGUF' ? recommendedLocal(info, hits) : undefined;
            const select =
                'Filters · ' +
                [format, filter.size, filter.type, filter.fit, filter.sort].join(' · ');
            const more = 'Load more';
            const next = 'Next page';
            const previous = 'Previous page';
            const labels = page.map(({ hit, choice }, i) => {
                const badge =
                    hit === best && choice.quant === hit.best ? 'Best fit' : FIT[choice.fit];
                const details =
                    format === 'MLX'
                        ? bytes(choice.size) + ' · MLX · ' + hit.by
                        : hitLine(hit, choice.quant);
                return `${start + i + 1}. ${hit.name} · ${badge} · ${details}`;
            });
            const title = query ? `Models for “${query}”` : machineLine(info);
            const status = matches.length
                ? `${start + 1}–${start + page.length} of ${matches.length} loaded`
                : 'No matches in these results';
            const chosen = await ctx.ui.select(title + '\n' + status, [
                select,
                ...labels,
                ...(index > 0 ? [previous] : []),
                ...(start + size < matches.length ? [next] : []),
                ...(cursor !== undefined ? [more] : []),
            ]);
            if (!chosen) return;
            if (chosen === more) {
                await load(true);
                continue;
            }
            if (chosen === next) {
                index++;
                continue;
            }
            if (chosen === previous) {
                index--;
                continue;
            }
            if (chosen === select) {
                const menus = [
                    ...(info.machine.mlx
                        ? [{ key: 'format', name: 'Format', options: modelFormats } as const]
                        : []),
                    { key: 'size', name: 'Download size', options: modelSizes },
                    { key: 'fit', name: 'Fit', options: modelFits },
                    { key: 'type', name: 'Type', options: modelTypes },
                    {
                        key: 'sort',
                        name: 'Sort',
                        options:
                            format === 'MLX'
                                ? modelSorts.filter((v) => v !== 'Fastest first')
                                : modelSorts,
                    },
                ] as const;
                const cleared = 'Reset filters';
                const option = await ctx.ui.select('Filter models', [
                    ...menus.map((m) => m.name),
                    cleared,
                ]);
                if (option === cleared) {
                    filter = defaultFilters;
                    index = 0;
                    continue;
                }
                const menu = menus.find((m) => m.name === option);
                if (!menu) continue;
                const value = await ctx.ui.select(menu.name, [...menu.options]);
                if (!value) continue;
                if (menu.key === 'format') {
                    format = value === 'MLX' ? 'MLX' : 'GGUF';
                    filter = { ...filter, sort: 'Suggested' };
                    await load();
                } else filter = { ...filter, [menu.key]: value };
                index = 0;
                continue;
            }
            const match = page[labels.indexOf(chosen)];
            if (!match) return;
            if (format === 'MLX') {
                ctx.ui.notify(
                    `In LM Studio, find https://huggingface.co/${match.hit.repo} in Discover, download and load it. Start the local server and connect in sedge with /endpoints http://localhost:1234/v1.`,
                    'info',
                );
                return;
            }
            return download(ctx, { ...match.hit, choices: match.choices }, info);
        }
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
        if (chosen.do === 'suggest') return search(ctx, '', info);
        if (chosen.do === 'search') {
            const query = await ctx.ui.input(
                'Search models',
                'a name, or an address on huggingface.co',
            );
            return query?.trim() ? search(ctx, query.trim(), info) : undefined;
        }
        const { id, name } = chosen.each;
        if (chosen.do === 'download') {
            const going = inProgress(chosen.each);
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
    return manage;
};
