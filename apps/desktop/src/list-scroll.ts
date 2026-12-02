// A popup list's scroll view, kept on its highlighted row: where it is scrolled to, and a way to
// bring a row (its top and height in the list) into view.
import type { ScrollEvent, ScrollRef } from 'nsh';

export function listScroller(height: () => number) {
    const state: { ref?: ScrollRef; offset: number; size: number } = { offset: 0, size: 0 };
    return {
        // A list that opens again starts at its top.
        ref: (r: ScrollRef) => ((state.ref = r), (state.offset = 0), (state.size = 0)),
        onScroll: (e: ScrollEvent) => ((state.offset = e.offset.y), (state.size = e.size.height)),
        /** Rows that fit in the view, for Page Up and Page Down. */
        rows: (rowHeight: number) =>
            Math.max(1, Math.floor((state.size || height()) / rowHeight) - 1),
        /** Scrolls just enough to show the row at `top` (`row` tall). */
        show(top: number, row: number) {
            if (top < state.offset) state.ref?.scrollTo({ y: Math.max(0, top), animated: false });
            // Before it has scrolled, its height is the one it was given.
            else if (top + row > state.offset + (state.size || height()))
                state.ref?.scrollTo({
                    y: top + row - (state.size || height()),
                    animated: false,
                });
        },
        top: () => state.ref?.scrollTo({ y: 0 }),
    };
}
