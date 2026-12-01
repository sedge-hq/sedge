// Model and thinking pickers as native menus (NSMenu on macOS): one submenu per provider.
import { Menu, type MenuItem } from 'nsh/desktop';
import { chooseModel, chooseOption } from './modelpicker';
import { models, pi } from './store';

export const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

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
    chooseModel(
        ids.map((id) => ({
            id,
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
