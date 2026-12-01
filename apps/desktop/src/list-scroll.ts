// A popup list's scroll view, kept on its highlighted row: where it is scrolled to, and a way to
// bring a row (its top and height in the list) into view.
import type { ScrollEvent, ScrollRef } from 'nsh';

export function listScroller() {
    const state: { ref?: ScrollRef; offset: number; size: number } = { offset: 0, size: 0 };
    return {
        ref: (r: ScrollRef) => (state.ref = r),
        onScroll: (e: ScrollEvent) => ((state.offset = e.offset.y), (state.size = e.size.height)),
        /** Rows that fit in the view, for Page Up and Page Down. */
        rows: (rowHeight: number) =>
            Math.max(1, Math.floor((state.size || rowHeight * 8) / rowHeight) - 1),
        /** Scrolls just enough to show the row at `top` (`height` tall). */
        show(top: number, height: number) {
            if (top < state.offset) state.ref?.scrollTo({ y: Math.max(0, top), animated: false });
            else if (top + height > state.offset + state.size && state.size > 0)
                state.ref?.scrollTo({ y: top + height - state.size, animated: false });
        },
        top: () => state.ref?.scrollTo({ y: 0 }),
    };
}
