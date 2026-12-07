// The Browser pane's sums and words, apart from its view so they can be tested: how the page's
// picture fits the pane, the page size that fills it, what's under a point (asked of the page), and
// the elements you picked, written for sedge.

export type Size = { width: number; height: number };
export type Box = { x: number; y: number; width: number; height: number };

/** What's under a point of the page, as the page says. */
export interface Picked {
    tag: string;
    selector: string;
    text: string;
    html: string;
    box: Box;
}

/** How the picture sits in the pane: scaled to fit, centred. */
export const fitIn = (pane: Size, frame: Size) => {
    const scale = Math.min(pane.width / frame.width, pane.height / frame.height);
    return {
        scale,
        left: (pane.width - frame.width * scale) / 2,
        top: (pane.height - frame.height * scale) / 2,
    };
};

/** A point of the pane as a point of the page, or null off the picture. */
export function paneToPage(pane: Size, frame: Size, x: number, y: number) {
    const { scale, left, top } = fitIn(pane, frame);
    const px = (x - left) / scale;
    const py = (y - top) / scale;
    if (px < 0 || py < 0 || px > frame.width || py > frame.height) return null;
    return { x: Math.round(px), y: Math.round(py) };
}

/** A box of the page as a box of the pane, to draw over the picture. */
export function pageToPane(pane: Size, frame: Size, box: Box): Box {
    const { scale, left, top } = fitIn(pane, frame);
    return {
        x: left + box.x * scale,
        y: top + box.y * scale,
        width: box.width * scale,
        height: box.height * scale,
    };
}

/** The page size that fills the pane: whole points, never smaller than a small phone. */
export const viewportFor = (pane: Size): Size => ({
    width: Math.max(320, Math.round(pane.width)),
    height: Math.max(240, Math.round(pane.height)),
});

/**
 * The script that asks the page what's at a point: the element, a selector that finds it again
 * (its id; else a path of tags with their place among their kind, from the nearest id or the body),
 * its text and HTML, cut short, and its box.
 */
export const pickScript = (x: number, y: number) => `(() => {
    const el = document.elementFromPoint(${Math.round(x)}, ${Math.round(y)});
    if (!el) return null;
    const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s);
    const path = (node) => {
        const parts = [];
        while (node && node.nodeType === 1 && node !== document.body && parts.length < 6) {
            if (node.id) { parts.unshift('#' + esc(node.id)); break; }
            const tag = node.tagName.toLowerCase();
            const same = node.parentElement
                ? Array.from(node.parentElement.children).filter((c) => c.tagName === node.tagName)
                : [];
            parts.unshift(same.length > 1 ? tag + ':nth-of-type(' + (same.indexOf(node) + 1) + ')' : tag);
            node = node.parentElement;
        }
        return parts.join(' > ');
    };
    const r = el.getBoundingClientRect();
    const text = (el.innerText || '').replace(/\\s+/g, ' ').trim();
    const html = el.outerHTML.replace(/\\s+/g, ' ');
    return JSON.stringify({
        tag: el.tagName.toLowerCase(),
        selector: path(el),
        text: text.length > 160 ? text.slice(0, 160) + '…' : text,
        html: html.length > 600 ? html.slice(0, 600) + '…' : html,
        box: { x: r.left, y: r.top, width: r.width, height: r.height },
    });
})()`;

/** agent-browser's arguments to run a script on the page: base64 of its UTF-8, so any text goes. */
export function evalArgs(script: string) {
    let binary = '';
    for (const byte of new TextEncoder().encode(script)) binary += String.fromCharCode(byte);
    return ['eval', '--json', '-b', btoa(binary)];
}

/** What `agent-browser eval --json` printed, as the element it found (or null). */
export function readPicked(output: string): Picked | null {
    try {
        let value: unknown = JSON.parse(output);
        if (value && typeof value === 'object' && 'data' in value)
            value = (value as { data?: { result?: unknown } }).data?.result ?? null;
        if (typeof value === 'string') value = JSON.parse(value);
        const p = value as Picked | null;
        return p && typeof p.selector === 'string' && p.box ? p : null;
    } catch {
        return null;
    }
}

/** The picked elements and your comments, as a message to sedge about the page. */
export function pickedMessage(
    page: { url: string; title?: string },
    picks: ReadonlyArray<Picked & { comment?: string }>,
    overall?: string,
) {
    const lines: string[] = [];
    if (overall?.trim()) lines.push(overall.trim(), '');
    lines.push(
        `On ${page.title ? `“${page.title}” (${page.url})` : page.url}, I picked ${
            picks.length === 1 ? 'this element' : `these ${picks.length} elements`
        }:`,
        '',
    );
    picks.forEach((p, i) => {
        lines.push(`${i + 1}. \`${p.selector || p.tag}\`${p.text ? `: “${p.text}”` : ''}`);
        if (p.comment?.trim()) lines.push(`   ${p.comment.trim()}`);
        lines.push('   ```html', `   ${p.html}`, '   ```');
    });
    return lines.join('\n');
}
