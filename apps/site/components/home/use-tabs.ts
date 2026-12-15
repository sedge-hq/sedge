'use client';
import { type KeyboardEvent, useId, useRef, useState } from 'react';

/** Keep one tab in the focus order, with arrows, Home and End to switch panels. */
export function useTabs(count: number) {
    const [selected, select] = useState(0);
    const tabs = useRef<Array<HTMLButtonElement | null>>([]);
    const id = useId();
    const onKeyDown = (event: KeyboardEvent) => {
        const last = count - 1;
        const next = {
            ArrowDown: selected === last ? 0 : selected + 1,
            ArrowRight: selected === last ? 0 : selected + 1,
            ArrowUp: selected === 0 ? last : selected - 1,
            ArrowLeft: selected === 0 ? last : selected - 1,
            Home: 0,
            End: last,
        }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        select(next);
        tabs.current[next]?.focus();
    };
    return {
        selected,
        select,
        onKeyDown,
        tab: (i: number) => ({
            ref: (element: HTMLButtonElement | null) => {
                tabs.current[i] = element;
            },
            type: 'button' as const,
            role: 'tab',
            id: `${id}-tab-${i}`,
            'aria-selected': i === selected,
            'aria-controls': `${id}-panel-${i}`,
            tabIndex: i === selected ? 0 : -1,
            onClick: () => select(i),
        }),
        panel: (i: number) => ({
            role: 'tabpanel',
            id: `${id}-panel-${i}`,
            'aria-labelledby': `${id}-tab-${i}`,
        }),
    };
}
