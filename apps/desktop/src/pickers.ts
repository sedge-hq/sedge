// Model and thinking pickers as native menus (NSMenu on macOS): one submenu per provider.
import { Menu, type MenuItem } from 'nsh/desktop';
import { THINKING_LEVELS } from './model-order';
import { chooseModel, chooseOption } from './modelpicker';
import type { PiSession } from './pi';
import { models, pi } from './store';

export { THINKING_LEVELS };

/** `ids` are `provider/model`; a searchable list, the current one checked. */
export function pickModel(
    ids: string[],
    current: string | null,
    onPick: (id: string | null) => void,
    allowDefault = false,
) {
    const named = new Map<string, string>([
        ...pi.models().map((m) => [`${m.provider}/${m.id}`, m.name] as const),
        ...(models()?.available ?? []).map((m) => [m.id, m.name] as const),
    ]);
    const details = new Map(pi.models().map((m) => [`${m.provider}/${m.id}`, m]));
    chooseModel(
        ids.map((id) => ({
            id,
            contextWindow: details.get(id)?.contextWindow,
            reasoning: details.get(id)?.reasoning,
            vision: details.get(id)?.input?.includes('image'),
            name: named.get(id) ?? id.split('/').slice(1).join('/'),
            provider: id.split('/')[0]!,
        })),
        current,
        onPick,
        allowDefault,
    );
}

/** The native menu version, kept for small lists. */
export function pickModelMenu(
    ids: string[],
    current: string | null,
    onPick: (id: string | null) => void,
    allowDefault = false,
) {
    const byProvider = new Map<string, string[]>();
    for (const id of ids) {
        const provider = id.split('/')[0]!;
        byProvider.set(provider, [...(byProvider.get(provider) ?? []), id]);
    }
    const items: MenuItem[] = [
        ...(allowDefault
            ? [
                  {
                      label: "Default (the daemon's)",
                      checked: current === null,
                      onSelect: () => onPick(null),
                  },
                  { type: 'separator' as const },
              ]
            : []),
        ...[...byProvider].map(([provider, list]) => ({
            label: `${provider} (${list.length})`,
            submenu: list.map((id) => ({
                label: id.slice(provider.length + 1),
                checked: id === current,
                onSelect: () => onPick(id),
            })),
        })),
    ];
    void Menu.popup(items);
}

/** Each thinking level in plain words. */
export const THINKING_WORDS: Record<string, string> = {
    off: 'Off: answers at once',
    minimal: "Minimal: a moment's thought",
    low: 'Low: thinks briefly',
    medium: 'Medium: thinks it through',
    high: 'High: thinks carefully',
    xhigh: 'Extra high: thinks at length',
    max: 'Max: as long as the model can',
};

export function pickThinking(current: string | null, onPick: (level: string) => void) {
    chooseOption(
        'How long the model thinks before answering',
        THINKING_LEVELS.map((level) => {
            const [label, detail] = (THINKING_WORDS[level] ?? level).split(': ');
            const d = (detail ?? '').replace(/^./, (c) => c.toUpperCase());
            return {
                value: level,
                label: label!,
                detail: level === 'max' ? `${d}. Slowest, and costs the most.` : `${d}.`,
            };
        }),
        current,
        onPick,
    );
}

/** The model of one chat (the chat in front, or one of its own such as Ask sedge's). */
export const pickModelFor = (s: PiSession) =>
    pickModel(
        s.models().map((m) => `${m.provider}/${m.id}`),
        s.model(),
        (id) => {
            if (!id) return;
            const [provider, ...rest] = id.split('/');
            void s.setModel(provider!, rest.join('/')).catch((e) => s.fail('switch the model', e));
        },
    );

/** How long one chat's model thinks. */
export const pickThinkingFor = (s: PiSession) =>
    pickThinking(
        s.thinking(),
        (level) => void s.setThinking(level).catch((e) => s.fail('change the thinking level', e)),
    );

export const chatOptions = [
    {
        value: 'ask',
        label: 'Ask first',
        detail: 'Review changes and commands. Reading files never asks.',
    },
    {
        value: 'auto',
        label: 'Auto',
        detail: 'A model checks tool calls and asks you when unsure. You still review setup changes.',
    },
    {
        value: 'allow',
        label: 'Run freely',
        detail: 'Change files, build apps and install or remove tools without asking.',
    },
];

/** Ask first or run freely, for one chat (`/permissions`, apps/cli/src/chat-permissions.ts). */
export function pickPermissionsFor(s: PiSession) {
    chooseOption(
        'Approvals in this chat',
        chatOptions.map((o) => (o.value === 'allow' ? { ...o, value: 'free' } : o)),
        s.chatMode(),
        (mode) =>
            void s
                .command(`/permissions ${mode}`)
                .catch((e) => s.fail('change what this chat may do', e)),
    );
}

/** The permission chip's words and tooltip for a chat's mode. */
export const MODE_LABEL = {
    loading: 'Approvals',
    ask: 'Asks first',
    auto: 'Auto',
    free: 'Runs freely',
} as const;
export const MODE_TIP = {
    loading: 'Reading the approval setting for this chat…',
    ask: 'Asks you before it runs a command or changes a file',
    auto: "sedge's judge decides on each step, and asks you when it isn't sure",
    free: 'Runs tools and changes settings without asking. Sign-ins and secrets still need you.',
} as const;
