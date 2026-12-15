import type { ExtensionContext, Theme } from '@earendil-works/pi-coding-agent';
import { matchesKey, truncateToWidth, wrapTextWithAnsi } from '@earendil-works/pi-tui';
import {
    FIRST_STEPS,
    loadConfig,
    starterChoices,
    type ChatPolicy,
    type Mode,
    type SedgePaths,
} from '@sedge-hq/core';
import type { WithDaemon } from './connection-tools';
import { pickInTerminal, type TerminalChoice } from './terminal-choices';

type ModelPage = 'oauth' | 'api_key' | 'model';
export interface SetupActions {
    open?: (page: ModelPage) => void;
    submit?: (text: string) => boolean;
}

export function starterMenu(ctx: ExtensionContext) {
    const choices = starterChoices().map((s) => ({
        value: s.prompt,
        label: s.title,
        group: s.kind,
        detail: s.detail,
    }));
    return pickInTerminal(ctx, 'Ideas to try', choices, true);
}

type Defaults = { chat: ChatPolicy; mode: Mode };
const names = ['Ask first', 'Auto', 'Run freely'];
const chats = ['ask', 'auto', 'allow'] as const;
const background = ['ask', 'auto', 'yolo'] as const;
const help = [
    'Review setup changes and any tools that need approval.',
    'A model checks tools and asks when unsure. You still review setup changes.',
    'Change files, install tools and create apps without asking. Denied actions stay blocked.',
];

/** Changes are a draft until Continue. Never reset per-chat choices or an agent's rules. */
export function approvalChoices(defaults: Defaults, finish: (value: Defaults | undefined) => void) {
    const positions = [chats.indexOf(defaults.chat), background.indexOf(defaults.mode)];
    let row = 0;
    const input = (key: string) => {
        if (matchesKey(key, 'escape')) return finish(undefined);
        if (matchesKey(key, 'up')) row = (row + 2) % 3;
        else if (matchesKey(key, 'down') || matchesKey(key, 'tab')) row = (row + 1) % 3;
        else if (matchesKey(key, 'enter')) {
            if (row < 2) row++;
            else finish({ chat: chats[positions[0]!]!, mode: background[positions[1]!]! });
        } else if (row < 2) {
            const step = matchesKey(key, 'left') ? -1 : matchesKey(key, 'right') ? 1 : 0;
            positions[row] = (positions[row]! + step + names.length) % names.length;
        }
    };
    const render = (theme: Theme, width: number) => {
        const info =
            help[positions[row] ?? -1] ??
            'These defaults also apply in the desktop app. Change them any time with /permissions.';
        const prompt = (i: number) => (i === row ? theme.fg('accent', ' › ') : '   ');
        return [
            '',
            ' ' + theme.bold('2 of 3  ·  When should sedge ask?'),
            '',
            ...['New chats', 'Background work'].map(
                (label, i) =>
                    prompt(i) +
                    label.padEnd(17) +
                    (width < 55
                        ? theme.fg('accent', `‹ ${names[positions[i]!]} ›`)
                        : names
                              .map((name, j) =>
                                  positions[i] === j
                                      ? theme.fg('accent', theme.bold(`[${name}]`))
                                      : theme.fg('dim', ` ${name} `),
                              )
                              .join(' ')),
            ),
            '',
            ...wrapTextWithAnsi(info, Math.max(1, width - 4)).map(
                (line) => '   ' + theme.fg('muted', line),
            ),
            '',
            prompt(2) + (row === 2 ? theme.fg('accent', theme.bold('Continue')) : 'Continue'),
            '',
            ' ' +
                theme.fg(
                    'dim',
                    width < 55
                        ? '↑↓ Move  ←→ Edit  ↵ Next  Esc Back'
                        : '↑↓ Move   ←→ Change   Enter Next   Esc Back',
                ),
        ].map((line) => truncateToWidth(line, width));
    };
    return { input, render };
}

const approvals = (ctx: ExtensionContext, defaults: Defaults) =>
    ctx.ui.custom<Defaults | undefined>((tui, theme, _keys, done) => {
        const view = approvalChoices(defaults, done);
        return {
            render: (width) => view.render(theme, width),
            handleInput(data) {
                view.input(data);
                tui.requestRender();
            },
            invalidate() {},
        };
    });

export function setupModels(
    current: string | undefined,
    available: boolean,
    local: string | undefined,
): TerminalChoice<ModelPage | 'local' | 'next'>[] {
    const options: TerminalChoice<ModelPage | 'local' | 'next'>[] = [];
    if (current)
        options.push({
            label: `Keep ${current}`,
            detail: 'Continue with the model in this chat.',
            value: 'next',
        });
    if (available)
        options.push({
            label: 'Choose a connected model',
            detail: 'Choose from the models already available here.',
            value: 'model',
        });
    options.push(
        {
            label: 'Sign in with an account',
            detail: 'Pick a model provider and sign in using your browser.',
            value: 'oauth',
        },
        {
            label: 'Use an API key',
            detail: 'Choose the provider that gave you a key and enter it privately.',
            value: 'api_key',
        },
    );
    if (local)
        options.push({
            label: 'Chat on this computer',
            detail: local,
            value: 'local',
        });
    if (!current)
        options.push({
            label: 'Choose later',
            detail: 'Explore sedge now. Connect a model before sending your first message.',
            value: 'next',
        });
    return options;
}

export async function runSetup(
    ctx: ExtensionContext,
    paths: SedgePaths,
    withDaemon: WithDaemon,
    refresh: (ctx: ExtensionContext) => Promise<void>,
    openLocal: (ctx: ExtensionContext) => Promise<void>,
    actions: SetupActions,
    local: () => string | undefined,
    resume: boolean,
) {
    for (;;) {
        const model = ctx.model?.id === 'unknown' ? undefined : ctx.model;
        if (!resume) {
            const available = ctx.modelRegistry.getAvailable().length > 0;
            const choices = () => setupModels(model?.name || model?.id, available, local());
            const choice = await pickInTerminal(ctx, '1 of 3  ·  Choose a model', choices);
            if (!choice) return;
            if (choice === 'local') return openLocal(ctx);
            if (choice !== 'next') {
                if (actions.open) actions.open(choice);
                else ctx.ui.setEditorText(choice === 'model' ? '/model' : '/login');
                return;
            }
        }
        resume = false;
        const { permissions } = await loadConfig(paths);
        const old = {
            chat: permissions?.chat ?? 'allow',
            mode: permissions?.mode ?? 'ask',
        } as const;
        const next = await approvals(ctx, old);
        if (!next) continue;
        if (next.chat !== old.chat || next.mode !== old.mode) {
            const changes = {
                permissions: {
                    ...(next.chat !== old.chat ? { chat: next.chat } : {}),
                    ...(next.mode !== old.mode ? { mode: next.mode } : {}),
                },
            };
            await withDaemon(({ client }) => client.UpdateConfig({ changes }));
            await refresh(ctx);
        }
        const draft = ctx.ui.getEditorText();
        const prompts = FIRST_STEPS.map((s) => ({
            label: s.title,
            detail: s.detail,
            value: s.prompt as string,
        }));
        const prompt = await pickInTerminal(ctx, '3 of 3  ·  Your first chat', [
            ...(draft
                ? [
                      {
                          label: 'Keep my message',
                          detail: 'Review your draft before sending it.',
                          value: draft,
                      },
                  ]
                : []),
            ...prompts,
            {
                label: 'Start with a blank chat',
                detail: 'Write your own message. Find more ideas in /sedge starters.',
                value: '',
            },
        ]);
        if (prompt === undefined) {
            resume = true;
            continue;
        }
        ctx.ui.setEditorText(prompt);
        return 'finished' as const;
    }
}
