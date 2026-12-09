// Point at part of a page, to ask sedge about it: the app turns it on (`{ kind: 'point', on }`),
// the part under the pointer is outlined with what it is, and a click picks it and tells the app
// (`{ kind: 'point', part }`, or `part: null` when Escape ends it). Shift-click picks more than one;
// ↑ and ↓ widen to the part around it and back. A picked part keeps a dashed outline until the app
// lets it go (`keep`, the ids it still has).
(() => {
    const post = (message) => window.nsh && window.nsh.postMessage(JSON.stringify(message));
    const z = '2147483646';
    const box = (dashed) => {
        const el = document.createElement('div');
        el.setAttribute('data-sedge-point', '');
        Object.assign(el.style, {
            position: 'fixed',
            pointerEvents: 'none',
            zIndex: z,
            borderRadius: '4px',
            border: `${dashed ? '1.5px dashed' : '2px solid'} var(--sedge-accent, #2da44e)`,
            background: dashed ? 'transparent' : 'var(--sedge-accent-dim, rgba(45,164,78,.12))',
            display: 'none',
        });
        return el;
    };
    const tag = document.createElement('div');
    tag.setAttribute('data-sedge-point', '');
    Object.assign(tag.style, {
        position: 'fixed',
        pointerEvents: 'none',
        zIndex: z,
        display: 'none',
        padding: '2px 6px',
        borderRadius: '4px',
        font: '500 11px/16px -apple-system, BlinkMacSystemFont, system-ui, sans-serif',
        background: 'var(--sedge-accent, #2da44e)',
        color: 'var(--sedge-on-accent, #fff)',
        whiteSpace: 'nowrap',
        maxWidth: '60vw',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
    });
    const hover = box(false);

    const clean = (text, n) => {
        const t = String(text || '')
            .replace(/\s+/g, ' ')
            .trim();
        return t.length > n ? `${t.slice(0, n - 1)}…` : t;
    };
    const TAGS = {
        h1: 'heading',
        h2: 'heading',
        h3: 'heading',
        h4: 'heading',
        h5: 'heading',
        h6: 'heading',
        button: 'button',
        a: 'link',
        input: 'field',
        select: 'field',
        textarea: 'field',
        label: 'label',
        table: 'table',
        thead: 'table header',
        tr: 'row',
        td: 'cell',
        th: 'column',
        ul: 'list',
        ol: 'list',
        li: 'item',
        img: 'picture',
        canvas: 'drawing',
        svg: 'drawing',
        section: 'section',
        article: 'section',
        aside: 'side panel',
        nav: 'navigation',
        header: 'header',
        footer: 'footer',
        main: 'page',
        form: 'form',
        p: 'text',
        dialog: 'dialog',
        video: 'video',
        pre: 'code',
        code: 'code',
    };
    /** What a person would call it: a card, a chart, a row. */
    const kindOf = (el) => {
        const slot = el.getAttribute('data-slot');
        if (slot) return slot.replace(/^sedge-/, '').replace(/-/g, ' ');
        if (el.classList.contains('recharts-wrapper') || el.closest('[data-slot="chart"]'))
            return 'chart';
        const role = el.getAttribute('role');
        if (role && role !== 'presentation' && role !== 'none') return role;
        const t = el.tagName.toLowerCase();
        if (t.startsWith('sedge-')) return t.slice(6).replace(/-/g, ' ');
        if (TAGS[t]) return TAGS[t];
        // Only words in it: text, not a box.
        return el.children.length === 0 && clean(el.textContent, 2) ? 'text' : 'block';
    };
    const TITLE =
        '[data-slot$="title"], [data-slot$="label"], h1, h2, h3, h4, h5, h6, legend, caption, th';
    /** Its name: a label, the title inside it, or (when it's small) its own text. */
    const nameOf = (el) => {
        const label = el.getAttribute('aria-label') || el.getAttribute('title');
        if (label) return clean(label, 48);
        // A grid or a list of things isn't named after the first of them.
        if (/(grid|list)$/.test(kindOf(el))) return '';
        if (!el.matches(TITLE)) {
            const title = el.querySelector(TITLE);
            if (title && clean(title.innerText, 60)) return clean(title.innerText, 48);
        }
        if (el.matches('input, select, textarea'))
            return clean(el.getAttribute('placeholder') || el.getAttribute('name') || '', 48);
        const own = clean(el.innerText, 49);
        if (own.length <= 48) return own;
        // Else the first words in it that are short enough to be a name (a stat's label).
        for (const leaf of el.querySelectorAll('*')) {
            if (leaf.children.length) continue;
            const words = clean(leaf.textContent, 49);
            if (/[a-z]{2}/i.test(words) && words.length <= 48) return words;
        }
        return '';
    };
    /** A chart or a table with no title of its own goes by the title of the card it's in. */
    const titleAround = (el) => {
        for (let up = el.parentElement; up && !roots().includes(up); up = up.parentElement) {
            const title = up.querySelector(TITLE);
            if (title && !el.contains(title) && clean(title.innerText, 49).length <= 48)
                return clean(title.innerText, 48);
            if (
                up.hasAttribute('data-slot') &&
                /^(card|section|dialog|sheet)$/.test(up.getAttribute('data-slot'))
            )
                return '';
        }
        return '';
    };
    /** Pictures and charts: their words are labels on an axis, not a name. */
    const VISUAL = /^(chart|drawing|picture|video)$/;
    const fullName = (el) => {
        const kind = kindOf(el);
        if (VISUAL.test(kind))
            return (
                clean(el.getAttribute('aria-label') || el.getAttribute('alt') || '', 48) ||
                titleAround(el)
            );
        return nameOf(el) || (/^(table|list|data table)$/.test(kind) ? titleAround(el) : '');
    };
    const said = (el) => {
        const kind = kindOf(el);
        const name = fullName(el);
        return name ? `${kind} "${name}"` : kind;
    };

    const INLINE = /^(span|b|i|em|strong|small|code|kbd|mark|sub|sup|abbr|s|u|br|wbr)$/;
    const SVG = 'http://www.w3.org/2000/svg';
    const roots = () => [document.documentElement, document.body, document.getElementById('root')];
    /** The part a person means by the element under the pointer: not a word in a button, not one bar of a chart. */
    const partOf = (start) => {
        let el = start;
        if (!(el instanceof Element) || el.hasAttribute('data-sedge-point')) return null;
        // Inside a drawing: the drawing, or the chart around it.
        if (el.namespaceURI === SVG) {
            while (el.parentElement && el.parentElement.namespaceURI === SVG) el = el.parentElement;
            el = el.parentElement || el;
        }
        // A chart is its whole box, not one of the layers inside it.
        el = el.closest('[data-slot="chart"]') || el.closest('.recharts-wrapper') || el;
        while (el.parentElement && !roots().includes(el.parentElement)) {
            if (
                el.hasAttribute('data-slot') ||
                /^(button|a|input|select|textarea|label|td|th|li|tr|h[1-6]|img)$/i.test(el.tagName)
            )
                break;
            const r = el.getBoundingClientRect();
            if (!INLINE.test(el.tagName.toLowerCase()) && r.width >= 24 && r.height >= 16) break;
            el = el.parentElement;
        }
        return roots().includes(el) ? null : el;
    };

    const place = (el, target, label) => {
        const r = target.getBoundingClientRect();
        Object.assign(el.style, {
            display: 'block',
            left: `${r.left - 2}px`,
            top: `${r.top - 2}px`,
            width: `${r.width + 4}px`,
            height: `${r.height + 4}px`,
        });
        if (label === undefined) return;
        tag.textContent = label;
        tag.style.display = 'block';
        const above = r.top - 22;
        tag.style.left = `${Math.max(4, Math.min(r.left - 2, innerWidth - tag.offsetWidth - 4))}px`;
        tag.style.top = `${above >= 4 ? above : Math.min(r.bottom + 4, innerHeight - 22)}px`;
    };

    let on = false;
    /** The part outlined now, and the ones ↑ widened from (↓ goes back). */
    let current = null;
    let narrower = [];
    const show = (el) => {
        current = el;
        if (!el) {
            hover.style.display = 'none';
            tag.style.display = 'none';
            return;
        }
        place(hover, el, said(el));
    };

    /** The parts picked, by id, each with its outline: until the app lets go of them. */
    const picked = new Map();
    let ids = 0;
    const redraw = () => {
        for (const { el, mark } of picked.values())
            if (el.isConnected) place(mark, el);
            else mark.style.display = 'none';
        if (current && on) place(hover, current, said(current));
    };

    /** Where it is, among the parts around it: `card "Spending" › page "Money"`. */
    const within = (el) => {
        const out = [];
        for (
            let up = el.parentElement;
            up && !roots().includes(up) && out.length < 3;
            up = up.parentElement
        )
            if (
                (up.hasAttribute('data-slot') &&
                    !up.getAttribute('data-slot').endsWith('content')) ||
                /^(section|article|form|table|nav|aside|dialog|header|footer)$/i.test(up.tagName)
            )
                out.push(said(up));
        return out.join(' › ');
    };
    const describe = (el) => {
        const r = el.getBoundingClientRect();
        const html = el.outerHTML.replace(/\s+/g, ' ');
        return {
            id: ++ids,
            kind: kindOf(el),
            name: fullName(el),
            within: within(el),
            text: clean(el.innerText, 300),
            classes: clean(
                typeof el.className === 'string' ? el.className : el.getAttribute('class'),
                240,
            ),
            html: html.length > 600 ? `${html.slice(0, 599)}…` : html,
            box: {
                x: Math.round(r.left + scrollX),
                y: Math.round(r.top + scrollY),
                width: Math.round(r.width),
                height: Math.round(r.height),
            },
            page: { width: innerWidth, height: innerHeight },
            screen: location.hash || '',
        };
    };

    const stop = (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
    };
    const onMove = (e) => {
        const el = partOf(e.target);
        narrower = [];
        if (el !== current) show(el);
    };
    const onClick = (e) => {
        stop(e);
        const el = current || partOf(e.target);
        if (!el) return;
        const part = describe(el);
        const mark = box(true);
        document.documentElement.append(mark);
        picked.set(part.id, { el, mark });
        place(mark, el);
        post({ kind: 'point', part, more: e.shiftKey });
        if (!e.shiftKey) set(false);
    };
    const onKey = (e) => {
        if (e.key === 'Escape') {
            stop(e);
            set(false);
            post({ kind: 'point', part: null });
        } else if (e.key === 'ArrowUp' && current) {
            stop(e);
            let up = current.parentElement;
            while (
                up &&
                !roots().includes(up) &&
                up.getBoundingClientRect().width <= current.getBoundingClientRect().width &&
                up.getBoundingClientRect().height <= current.getBoundingClientRect().height
            )
                up = up.parentElement;
            if (up && !roots().includes(up)) {
                const from = narrower.concat(current);
                show(up);
                narrower = from;
            }
        } else if (e.key === 'ArrowDown' && narrower.length) {
            stop(e);
            const back = narrower.pop();
            const keep = narrower;
            show(back);
            narrower = keep;
        }
    };
    const PRESSES = [
        'pointerdown',
        'pointerup',
        'mousedown',
        'mouseup',
        'dblclick',
        'contextmenu',
        'submit',
    ];
    const set = (next) => {
        if (next === on) return;
        on = next;
        const root = document.documentElement;
        if (on) {
            root.append(hover, tag);
            root.style.cursor = 'crosshair';
            addEventListener('mousemove', onMove, true);
            addEventListener('click', onClick, true);
            addEventListener('keydown', onKey, true);
            for (const type of PRESSES) addEventListener(type, stop, true);
        } else {
            show(null);
            narrower = [];
            root.style.cursor = '';
            removeEventListener('mousemove', onMove, true);
            removeEventListener('click', onClick, true);
            removeEventListener('keydown', onKey, true);
            for (const type of PRESSES) removeEventListener(type, stop, true);
        }
    };
    addEventListener('scroll', redraw, true);
    addEventListener('resize', redraw);

    /** `{ on, keep }`: point or stop, and the ids of picked parts still outlined. */
    window.__sedgePoint = (options) => {
        if (Array.isArray(options.keep))
            for (const [id, { mark }] of picked)
                if (!options.keep.includes(id)) {
                    mark.remove();
                    picked.delete(id);
                }
        if (typeof options.on === 'boolean') set(options.on);
        return { on, picked: Array.from(picked.keys()) };
    };
})();
