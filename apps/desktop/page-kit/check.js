// sedge's look at a page, from inside it: what a person would see is wrong with its layout. Run
// after an app is saved (the chat that made it sends what it finds back to fix) and by app_page's
// "check". It measures the page as it is, then as if it were 700 and 400 points wide.
(() => {
    const errors = [];
    window.addEventListener('error', (event) => errors.push(String(event.message)));
    window.addEventListener('unhandledrejection', (event) =>
        errors.push(String((event.reason && event.reason.message) || event.reason)),
    );

    const frame = () =>
        new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

    /** How a person would point at an element: its role or label, and the start of its text. */
    const describe = (el) => {
        const label =
            el.getAttribute('aria-label') ||
            el.getAttribute('data-slot') ||
            (el.id ? `#${el.id}` : '') ||
            (typeof el.className === 'string' ? el.className.split(/\s+/)[0] : '');
        const text = (el.innerText || el.textContent || '')
            .trim()
            .replace(/\s+/g, ' ')
            .slice(0, 40);
        return `<${el.tagName.toLowerCase()}${label ? ` ${label}` : ''}>${text ? ` "${text}"` : ''}`;
    };
    const shown = (el) => {
        const style = getComputedStyle(el);
        return (
            style.display !== 'none' &&
            style.visibility !== 'hidden' &&
            el.getClientRects().length > 0
        );
    };
    /** Inside something that scrolls sideways on purpose (a wide table in its card): not overflow. */
    const scrollsSideways = (el) => {
        for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
            const x = getComputedStyle(up).overflowX;
            if (x === 'auto' || x === 'scroll') return true;
        }
        return false;
    };
    const elements = () =>
        [...document.body.querySelectorAll('*')].filter(
            (el) => !el.closest('svg, script, style, template, [aria-hidden="true"]') && shown(el),
        );

    /** Things wider than the page: they make it scroll sideways or run off its edge. */
    const overflow = (width) => {
        const found = [];
        for (const el of elements()) {
            const box = el.getBoundingClientRect();
            if (box.width === 0 || box.right <= width + 1 || scrollsSideways(el)) continue;
            // Only the outermost one: its children overflow because it does.
            if (found.some((outer) => outer.contains(el))) continue;
            found.push(el);
        }
        return found
            .slice(0, 3)
            .map(
                (el) =>
                    `${describe(el)} runs ${Math.round(el.getBoundingClientRect().right - width)}pt past the edge`,
            );
    };

    /** Text cut off by a box too small for it, with no ellipsis saying so. */
    const clipped = () => {
        const found = [];
        for (const el of elements()) {
            if (
                !el.childNodes.length ||
                ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
            )
                continue;
            const style = getComputedStyle(el);
            const hidesX = style.overflowX === 'hidden' || style.overflowX === 'clip';
            const hidesY = style.overflowY === 'hidden' || style.overflowY === 'clip';
            const wide =
                hidesX && el.scrollWidth > el.clientWidth + 1 && style.textOverflow !== 'ellipsis';
            const tall =
                hidesY && el.scrollHeight > el.clientHeight + 2 && style.webkitLineClamp === 'none';
            if (wide || tall) found.push(`${describe(el)} is cut off`);
            if (found.length >= 3) break;
        }
        return found;
    };

    /** Blocks laid out side by side that overlap, or sit a few points off each other's line. */
    const collisions = () => {
        const found = [];
        const placed = (el) => {
            const position = getComputedStyle(el).position;
            return position !== 'absolute' && position !== 'fixed' && position !== 'sticky';
        };
        for (const parent of elements()) {
            const kids = [...parent.children].filter((k) => shown(k) && placed(k)).slice(0, 40);
            if (kids.length < 2) continue;
            const display = getComputedStyle(parent).display;
            const laidOut = display.includes('grid') || display.includes('flex');
            const boxes = kids.map((k) => ({ el: k, box: k.getBoundingClientRect() }));
            for (let i = 0; i < boxes.length; i++) {
                for (let j = i + 1; j < boxes.length; j++) {
                    const a = boxes[i].box;
                    const b = boxes[j].box;
                    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                    const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                    if (w > 4 && h > 4)
                        found.push(`${describe(boxes[i].el)} and ${describe(boxes[j].el)} overlap`);
                    // Side by side in a grid or row, and nearly but not quite on one line.
                    else if (
                        laidOut &&
                        display.includes('grid') &&
                        h > Math.min(a.height, b.height) / 2 &&
                        Math.abs(a.top - b.top) > 1.5 &&
                        Math.abs(a.top - b.top) < 12
                    )
                        found.push(
                            `${describe(boxes[i].el)} and ${describe(boxes[j].el)} are ${Math.round(Math.abs(a.top - b.top))}pt off one line`,
                        );
                    if (found.length >= 4) return found;
                }
            }
        }
        return found;
    };

    const tiny = () => {
        for (const el of elements()) {
            if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
            const size = parseFloat(getComputedStyle(el).fontSize);
            if (size < 10) return [`${describe(el)} is ${size}pt text, too small to read`];
        }
        return [];
    };

    /** What's wrong, in words, each saying where; empty when nothing is. */
    window.__sedgeCheck = async () => {
        await frame();
        const problems = errors.slice(0, 3).map((e) => `A script error: ${e}`);
        const words = (document.body.innerText || '').trim();
        if (words.length < 2 && !document.querySelector('svg, canvas, img, video'))
            return {
                problems: [...problems, 'It shows nothing: the page rendered no content.'],
                widths: [],
            };
        const at = (width) => (list) => list.map((p) => `${p} (${width}pt wide)`);
        const now = Math.round(document.documentElement.clientWidth);
        problems.push(...at(now)([...overflow(now), ...clipped(), ...collisions()]), ...tiny());
        // Narrower: the page's own width, as beside a chat and on a phone.
        const body = document.body.style;
        const was = { width: body.width, maxWidth: body.maxWidth, overflow: body.overflow };
        const widths = [now];
        for (const width of [700, 400].filter((w) => w < now - 40)) {
            body.width = `${width}px`;
            body.maxWidth = `${width}px`;
            body.overflow = 'visible';
            await frame();
            await frame();
            problems.push(...at(width)([...overflow(width), ...clipped(), ...collisions()]));
            widths.push(width);
        }
        Object.assign(body, was);
        await frame();
        // The same problem at several widths says so once, at the widest.
        const seen = new Set();
        const unique = problems.filter((p) => {
            const key = p.replace(/ \(\d+pt wide\)$/, '');
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        });
        return { problems: unique.slice(0, 12), widths };
    };
})();
