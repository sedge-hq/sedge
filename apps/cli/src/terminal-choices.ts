import type { ExtensionContext, Theme } from '@earendil-works/pi-coding-agent';
import { matchesKey, truncateToWidth, wrapTextWithAnsi } from '@earendil-works/pi-tui';

export interface TerminalChoice<T> {
    label: string;
    detail: string;
    value: T;
    group?: string;
}

type Choices<T> = ReadonlyArray<TerminalChoice<T>> | (() => ReadonlyArray<TerminalChoice<T>>);

/**
 * Show one description at a time. A long, wrapped label otherwise crowds the selected
 * item (and sometimes the controls) right off the bottom of a small terminal.
 */
export function choiceList<T>(
    title: string,
    choices: Choices<T>,
    finish: (value: T | undefined) => void,
    search = false,
) {
    let query = '';
    const all = () => (typeof choices === 'function' ? choices() : choices);
    let visible = all();
    let index = 0;
    let page = 6;
    const filter = (text: string) => {
        query = text;
        const words = text.trim().toLowerCase().split(/\s+/);
        // An exact match on the kind or title comes before a passing mention in a description.
        const rank = (choice: TerminalChoice<T>) =>
            words.filter((word) =>
                ((choice.group ?? '') + ' ' + choice.label).toLowerCase().includes(word),
            ).length;
        visible = all()
            .filter((choice) => {
                const match = [choice.group, choice.label, choice.detail].join(' ').toLowerCase();
                return words.every((word) => match.includes(word));
            })
            .sort((a, b) => rank(b) - rank(a));
        index = 0;
    };
    const input = (data: string) => {
        if (matchesKey(data, 'escape')) return finish(undefined);
        if (matchesKey(data, 'enter')) {
            const selected = visible[index];
            if (selected) finish(selected.value);
            return;
        }
        if (matchesKey(data, 'up')) index = index > 0 ? index - 1 : Math.max(0, visible.length - 1);
        else if (matchesKey(data, 'down')) index = index + 1 < visible.length ? index + 1 : 0;
        else if (matchesKey(data, 'left') || matchesKey(data, 'pageUp'))
            index = Math.max(0, index - page);
        else if (matchesKey(data, 'right') || matchesKey(data, 'pageDown'))
            index = Math.max(0, Math.min(visible.length - 1, index + page));
        else if (search && matchesKey(data, 'backspace'))
            filter(Array.from(query).slice(0, -1).join(''));
        else if (search && matchesKey(data, 'ctrl+u')) filter('');
        else if (search && data && !/\p{C}/u.test(data) && query.length < 100)
            filter((query + data).slice(0, 100));
    };
    const render = (theme: Theme, width: number, rows: number) => {
        // A matching local model can arrive after setup opened. Never move the user's
        // highlight to the new option while they're about to press Enter.
        if (typeof choices === 'function') {
            const active = visible[index]?.value;
            filter(query);
            index = Math.max(
                0,
                visible.findIndex((item) => item.value === active),
            );
        }
        const space = Math.max(1, width - 4);
        const selected = visible[index];
        const detail = selected ? wrapTextWithAnsi(selected.detail, space) : [];
        const lines = rows < 18 ? 1 : width < 60 ? 3 : 2;
        page = Math.min(7, Math.max(1, rows - 10 - lines - Number(search)));
        const start = Math.floor(index / page) * page;
        const items = visible.slice(start, start + page);
        const more = page < visible.length;
        const count = more ? `  ${start + 1}–${start + items.length} of ${visible.length}` : '';
        const controls =
            width < 55
                ? `↑↓ Move${more ? '  ←→ Page' : ''}  ↵ Pick  Esc Back`
                : `↑↓ Move   ${more ? '←→ Page   ' : ''}Enter Choose   Esc Back`;
        return [
            '',
            ' ' + theme.bold(title) + theme.fg('muted', count),
            ...(search
                ? [
                      ' ' +
                          (query
                              ? theme.fg('accent', 'Find  ' + query)
                              : theme.fg('dim', 'Type to filter ideas')),
                  ]
                : []),
            '',
            ...items.map((item, i) => {
                const active = start + i === index;
                const label = active
                    ? theme.fg('accent', ' › ' + theme.bold(item.label))
                    : '   ' + item.label;
                return label + (item.group ? theme.fg('dim', '  ' + item.group) : '');
            }),
            ...(selected
                ? ['', ...detail.slice(0, lines).map((line) => '   ' + theme.fg('muted', line))]
                : ['   No matches. Backspace to edit, Ctrl+U to clear.']),
            '',
            ' ' + theme.fg('dim', controls),
        ].map((line) => truncateToWidth(line, width));
    };
    return { render, input };
}

export const pickInTerminal = <T>(
    ctx: ExtensionContext,
    title: string,
    items: Choices<T>,
    search = false,
) =>
    ctx.ui.custom<T | undefined>((tui, theme, _keys, done) => {
        const list = choiceList(title, items, done, search);
        return {
            render: (width) => list.render(theme, width, tui.terminal.rows),
            handleInput: (data) => {
                list.input(data);
                tui.requestRender();
            },
            invalidate() {},
        };
    });
