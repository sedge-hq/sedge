import type { ExtensionAPI, ExtensionCommandContext } from '@earendil-works/pi-coding-agent';
import {
    commandsForExtension,
    extensionGuide,
    extensionPage,
    extensionTopics,
    npmSourceName,
    pastedSource,
    registeredTools,
    selfCommand,
    setupDrafts,
    setupActions,
    setupEvidence,
    exampleDraft,
    linkGuide,
    type SetupGuide,
    toolLabel,
    weeklyDownloads,
    type ExtensionPage,
    type ExtensionTopic,
} from '@sedge-hq/core';
import { truncateToWidth } from '@earendil-works/pi-tui';
import { join } from 'node:path';
import { readdir } from 'node:fs/promises';
import { withGrowth } from './growth';
import { runWithProgress, type WithDaemon } from './connection-tools';
import { loadPi } from './load-pi';

const platform =
    process.platform === 'darwin'
        ? 'macos'
        : process.platform === 'win32'
          ? 'windows'
          : process.platform;
async function installedGuide(folder?: string) {
    if (!folder) return extensionGuide('');
    const file = (await readdir(folder).catch(() => [])).find((f) =>
        /^readme(?:\.md|\.markdown)?$/i.test(f),
    );
    const text = file
        ? await Bun.file(join(folder, file))
              .slice(0, 100_000)
              .text()
              .catch(() => '')
        : '';
    return extensionGuide(text, platform);
}

function prepare(ctx: ExtensionCommandContext, command: string) {
    if (ctx.ui.getEditorText().trim())
        ctx.ui.notify('Your draft is still there. When ready, enter ' + command, 'info');
    else ctx.ui.setEditorText(command);
}

/** A generated sentence is never a command. Even a verified step is only
 * placed in the terminal editor, ready for the user to review. */
async function showGuide(ctx: ExtensionCommandContext, guide: SetupGuide, model: string) {
    const local = 'All local actions';
    const done = 'Done';
    const rows = guide.steps.map((s, i) => i + 1 + '. ' + s.title);
    for (;;) {
        const choice = await ctx.ui.select('Guide by ' + model + '\n' + guide.summary, [
            ...rows,
            local,
            done,
        ]);
        if (choice === local) return 'local';
        if (!choice || choice === done) return;
        const step = guide.steps[rows.indexOf(choice)];
        if (!step) continue;
        const t = step.target;
        const command =
            t.kind === 'action' ? t.action.command : t.kind === 'command' ? t.draft : undefined;
        const label = t.kind === 'action' ? t.action.label : 'Prepare in chat';
        const source = t.kind === 'note' ? t.note : t.kind === 'tool' ? t.label : command;
        const answer = await ctx.ui.select(
            [step.title, step.detail, source].filter(Boolean).join('\n\n'),
            [...(command ? [label] : []), 'Back to guide', done],
        );
        if (command && answer === label) {
            prepare(ctx, command);
            return;
        }
        if (answer === done) return;
    }
}

async function setup(
    pi: ExtensionAPI,
    ctx: ExtensionCommandContext,
    requested: string,
    withDaemon: WithDaemon,
) {
    const { SettingsManager, getAgentDir, DefaultPackageManager } = await loadPi();
    const dir = getAgentDir();
    const settingsManager = SettingsManager.create(ctx.cwd, dir);
    const packages = settingsManager.getGlobalSettings().packages ?? [];
    const folder = join(dir, 'extensions');
    const files = (await readdir(folder).catch(() => [])).filter((file) =>
        /\.(?:js|ts|mjs)$/.test(file),
    );
    const sources = [
        ...new Set([
            ...packages.map((p) => (typeof p === 'string' ? p : p.source)),
            ...files.map((file) => join(folder, file)),
        ]),
    ];
    const source = requested
        ? sources.find(
              (s) =>
                  s === requested ||
                  npmSourceName(s) === requested ||
                  files.some(
                      (file) =>
                          join(folder, file) === s &&
                          (file === requested || file.replace(/\.[^.]+$/, '') === requested),
                  ),
          )
        : sources.length
          ? await ctx.ui.select('Set up a chat extension', sources)
          : undefined;
    if (!source) {
        if (requested || !sources.length)
            ctx.ui.notify(
                requested
                    ? 'No installed extension with that name. Try /extensions setup.'
                    : 'No packages installed yet. Try /extensions.',
                'info',
            );
        return;
    }
    const manager = new DefaultPackageManager({ cwd: ctx.cwd, agentDir: dir, settingsManager });
    const guide = await installedGuide(
        files.some((file) => join(folder, file) === source)
            ? undefined
            : manager.getInstalledPath(source, 'user'),
    );
    const commands = commandsForExtension(pi.getCommands(), source);
    const tools = registeredTools(pi.getAllTools(), pi.getActiveTools()).filter(
        (t) => t.source === source && t.active,
    );
    const available = commands.length || tools.length;
    const packageId = source.startsWith('npm:') && npmSourceName(source);
    const evidence = setupEvidence({
        name: packageId || 'extension',
        platform,
        guide,
        commands,
        tools,
    });
    if (
        ctx.model &&
        ctx.model.id !== 'unknown' &&
        ctx.model.provider !== 'unknown' &&
        evidence.brief.facts.length
    ) {
        const model = ctx.model.provider + '/' + ctx.model.id;
        const guided = 'Guided setup';
        const label = ctx.model.name + ' · ' + ctx.model.provider;
        const why =
            'Guided setup shares package notes and available actions with ' +
            label +
            '. ' +
            (ctx.model.provider === 'sedge-local'
                ? 'Runs on this computer.'
                : 'Provider charges may apply.');
        const answer = await ctx.ui.select(why, [guided, 'Local guide', 'Skip for now']);
        if (!answer || answer === 'Skip for now') return;
        if (answer === guided) {
            const plan = await withGrowth(ctx, 'Preparing your guide…', () =>
                withDaemon(({ client }) =>
                    client.PlanExtensionSetup({ ...evidence.brief, model }),
                ).catch(() => null),
            );
            const tailored = linkGuide(evidence, plan);
            if (tailored) {
                if ((await showGuide(ctx, tailored, label)) !== 'local') return;
            } else
                ctx.ui.notify(
                    'Unable to write a guide with this model. Showing local steps.',
                    'info',
                );
        }
    }
    const steps = setupActions(commands, guide);
    const drafts = setupDrafts(commands, guide).filter((d) => !steps.some((s) => s.command === d));
    const load = 'Load in this chat';
    const labels = tools
        .filter((t) => /^[\w.:-]{1,96}$/.test(t.name))
        .map((t) => toolLabel(t.name));
    const tryTool = labels.map((label) => 'Try ' + label + ' in chat');
    const actions = steps.map((s) => s.label + ' · ' + s.hint);
    const options = available
        ? [...actions, ...(actions.length ? [] : tryTool), ...drafts]
        : [load];
    const title = [
        available
            ? 'Available in this chat'
            : 'No commands or active tools found. Load this extension if you just installed it. Some extensions work in the background.',
        tools.length ? 'Tools · ' + tools.map((t) => toolLabel(t.name)).join(', ') : '',
        !steps.length && guide.text ? 'From the package README\n' + guide.text.slice(0, 650) : '',
        available && options.length
            ? 'Choose an action to put in the editor. You decide when to send it.'
            : '',
    ]
        .filter(Boolean)
        .join('\n\n');
    const done = 'Done';
    const pick = await ctx.ui.select(title, [...options, done]);
    if (!pick || pick === done) return;
    if (pick === load) {
        // Loading replaces the extension context. Prepare a return to this
        // package before reloading and preserve anything already typed.
        const name = source.startsWith('npm:') && npmSourceName(source);
        if (!ctx.ui.getEditorText().trim())
            ctx.ui.setEditorText('/extensions setup' + (name ? ' ' + name : ''));
        return await ctx.reload();
    }
    const index = tryTool.indexOf(pick);
    const command =
        index < 0
            ? (steps[actions.indexOf(pick)]?.command ?? pick)
            : exampleDraft(labels[index]!, packageId || 'this extension');
    prepare(ctx, command);
}

/** Directory browsing is explicit. Only publish per-chat capabilities through
 * pi's desktop connection, never config, tools' inputs, secrets or README text. */
export function registerExtensions(pi: ExtensionAPI, withDaemon: WithDaemon) {
    pi.on('session_start', (_, ctx) => {
        if (ctx.mode === 'rpc')
            ctx.ui.setStatus(
                'sedge-extension-tools',
                JSON.stringify(registeredTools(pi.getAllTools(), pi.getActiveTools())),
            );
    });
    pi.registerCommand('extensions', {
        description: 'Browse or search chat extensions, or /extensions setup [name]',
        handler: async (args, ctx) => {
            if (!ctx.hasUI) return;
            let query = args.trim();
            let topic: ExtensionTopic | undefined;
            const pages: ExtensionPage[] = [];
            let index = 0;
            const reset = () => {
                index = 0;
                pages.length = 0;
            };
            try {
                if (/^setup(?:\s|$)/i.test(query))
                    return await setup(pi, ctx, query.slice(5).trim(), withDaemon);
                for (;;) {
                    const page = (pages[index] ??= await withGrowth(
                        ctx,
                        'Finding extensions…',
                        () =>
                            extensionPage(query, { from: pages[index - 1]?.next, size: 15, topic }),
                    ));
                    const width = Math.max(40, (process.stdout.columns ?? 86) - 8);
                    const labels = page.hits.map((hit, i) =>
                        truncateToWidth(
                            [
                                `${i + 1}. ${hit.name}`,
                                hit.weekly === undefined
                                    ? ''
                                    : weeklyDownloads(hit.weekly).replace(
                                          ' downloads this week',
                                          '/week',
                                      ),
                                hit.description,
                            ]
                                .filter(Boolean)
                                .join(' · '),
                            width,
                        ),
                    );
                    const search = 'Search extensions…';
                    const byTopic = topic ? `Topic · ${topic}` : 'All topics';
                    const manage = 'Set up an installed extension…';
                    const more = 'Next page';
                    const back = 'Previous page';
                    const title = [
                        query ? `Matches for “${query}”` : 'Chat extensions',
                        `page ${index + 1}`,
                        !labels.length ? 'No matches on this page' : '',
                    ]
                        .filter(Boolean)
                        .join(' · ');
                    const answer = await ctx.ui.select(title, [
                        search,
                        byTopic,
                        manage,
                        ...labels,
                        ...(index ? [back] : []),
                        ...(page.next === undefined ? [] : [more]),
                    ]);
                    if (!answer) return;
                    if (answer === manage) return await setup(pi, ctx, '', withDaemon);
                    if (answer === more) {
                        index++;
                        continue;
                    }
                    if (answer === back) {
                        index--;
                        continue;
                    }
                    if (answer === byTopic) {
                        const t = await ctx.ui.select('Filter extensions by task', [
                            'All topics',
                            ...extensionTopics,
                        ]);
                        if (t) {
                            topic = extensionTopics.find((item) => item === t);
                            reset();
                        }
                        continue;
                    }
                    if (answer === search) {
                        const next = await ctx.ui.input(
                            'Find an extension',
                            'Try web search, writing or memory',
                        );
                        if (next === undefined) continue;
                        query = next.trim();
                        reset();
                        continue;
                    }
                    const hit = page.hits[labels.indexOf(answer)];
                    if (!hit) return;
                    const name = hit.name;
                    if (
                        !(await ctx.ui.confirm(
                            `Install ${name}?`,
                            [
                                [hit.version, hit.publisher].filter(Boolean).join(' · '),
                                hit.description,
                                hit.weekly === undefined ? '' : weeklyDownloads(hit.weekly),
                                'Extensions run code with your access. Only install one you trust.',
                            ]
                                .filter(Boolean)
                                .join('\n'),
                        ))
                    )
                        continue;
                    const source = pastedSource(name) ?? `npm:${name}`;
                    const run = await withGrowth(ctx, `Installing ${name}…`, () =>
                        runWithProgress(
                            selfCommand('pi', 'install', source),
                            `Installing ${name}`,
                            undefined,
                        ),
                    );
                    if (run.timedOut || run.code !== 0)
                        return ctx.ui.notify(
                            run.timedOut
                                ? 'Installation timed out.'
                                : (run.err || run.out).trim() || 'Installation failed.',
                            'error',
                        );
                    const guided = 'Guided setup';
                    const selection = await ctx.ui.select(
                        `Installed ${name}. You can return from /extensions setup.`,
                        [guided, 'Skip for now'],
                    );
                    if (selection === guided) {
                        const ref = source.startsWith('npm:') && npmSourceName(source);
                        if (!ctx.ui.getEditorText().trim()) {
                            ctx.ui.setEditorText('/extensions setup' + (ref ? ' ' + ref : ''));
                            ctx.ui.notify(
                                'Press Enter after the chat reloads to open setup.',
                                'info',
                            );
                            return await ctx.reload();
                        }
                        return await setup(pi, ctx, source, withDaemon);
                    }
                    return;
                }
            } catch (error) {
                ctx.ui.notify(
                    `Could not load extensions. ${error instanceof Error ? error.message : String(error)}`,
                    'error',
                );
            }
        },
    });
}
