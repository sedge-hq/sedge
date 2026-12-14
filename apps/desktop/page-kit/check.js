// sedge's look at a page, from inside it: what a person would see is wrong with its layout. Run
// after an app is saved (the chat that made it sends what it finds back to fix) and by app_page's
// "check". It measures the page as it is, then as if it were 700 and 400 points wide.
(() => {
    const errors = [];
    window.addEventListener('error', (event) => errors.push(String(event.message)));
    window.addEventListener('unhandledrejection', (event) =>
        errors.push(String((event.reason && event.reason.message) || event.reason)),
    );

    // A web view behind another window can suspend animation frames. The layout reads
    // below still flush styles, and a window can become hidden halfway through the check.
    const frame = () => {
        if (document.hidden) return Promise.resolve();
        return new Promise((resolve) => {
            const fallback = setTimeout(() => {
                cancelAnimationFrame(id);
                resolve();
            }, 250);
            const id = requestAnimationFrame(() => {
                clearTimeout(fallback);
                resolve();
            });
        });
    };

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
    const overflow = (width, visible) => {
        const found = [];
        for (const el of visible) {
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

    const outsideButton = (el, button) => {
        // The buttons themselves may line up perfectly while the text of a
        // check-in button has spilled over the icon beside it. Measure the text
        // on each line, excluding floating badges and deliberately cropped labels.
        for (let up = el; up !== button; up = up.parentElement) {
            const style = getComputedStyle(up);
            if (
                style.position === 'absolute' ||
                style.position === 'fixed' ||
                style.overflowX !== 'visible'
            )
                return false;
        }
        const box = button.getBoundingClientRect();
        const range = document.createRange();
        for (const node of el.childNodes) {
            if (node.nodeType !== 3 || !node.textContent.trim()) continue;
            range.selectNodeContents(node);
            for (const line of range.getClientRects()) {
                if (line.width && (line.left < box.left - 2 || line.right > box.right + 2))
                    return true;
            }
        }
        return false;
    };

    const clipped = (visible) => {
        const found = [];
        for (const el of visible) {
            if (
                !el.childNodes.length ||
                ![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
            )
                continue;
            const style = getComputedStyle(el);
            const hidesX = style.overflowX === 'hidden' || style.overflowX === 'clip';
            const hidesY = style.overflowY === 'hidden' || style.overflowY === 'clip';
            // Visually hidden names for assistive technology.
            if (hidesX && hidesY && el.offsetWidth <= 1 && el.offsetHeight <= 1) continue;
            const wide =
                hidesX && el.scrollWidth > el.clientWidth + 1 && style.textOverflow !== 'ellipsis';
            const tall =
                hidesY && el.scrollHeight > el.clientHeight + 2 && style.webkitLineClamp === 'none';
            if (wide || tall) found.push(`${describe(el)} is cut off`);
            else {
                const button = el.closest('button, [role="button"]');
                if (
                    button &&
                    getComputedStyle(button).overflowX === 'visible' &&
                    outsideButton(el, button)
                )
                    found.push(
                        `${describe(button)} has a label outside the button. Give the label room or wrap the row`,
                    );
            }
            if (found.length >= 3) break;
        }
        return found;
    };

    // A short title next to a menu should sit on the same center line.
    // Longer text and cards with subtitles can put the menu at the top.
    const checkMenu = (parent) => {
        if (parent.children.length !== 2) return;
        const [label, action] = parent.children;
        if (!label.matches('p, span, label') || label.children.length || !label.textContent.trim())
            return;
        const trigger = action.matches('ui-menu, ui-menu-trigger')
            ? action.querySelector('button')
            : action.matches('button[aria-haspopup="menu"]')
              ? action
              : null;
        if (!trigger || !shown(trigger) || !shown(label)) return;
        const style = getComputedStyle(parent);
        if (!style.display.includes('flex') || !style.flexDirection.startsWith('row')) return;
        const a = label.getBoundingClientRect();
        const b = trigger.getBoundingClientRect();
        if (
            a.height > parseFloat(getComputedStyle(label).fontSize) * 1.8 ||
            a.height > b.height ||
            a.height < 2
        )
            return;
        const delta = Math.abs((a.top + a.bottom - b.top - b.bottom) / 2);
        if (delta > 3 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1)
            return `${describe(label)} is ${Math.round(delta)}pt off center beside its menu button`;
    };

    /** Blocks laid out side by side that overlap, or sit a few points off each other's line. */
    const collisions = (visible) => {
        const found = [];
        const placed = (el) => {
            const position = getComputedStyle(el).position;
            return position !== 'absolute' && position !== 'fixed' && position !== 'sticky';
        };
        for (const parent of visible) {
            const menu = checkMenu(parent);
            if (menu) found.push(menu);
            if (found.length >= 4) return found;
            const kids = [...parent.children].filter((k) => shown(k) && placed(k)).slice(0, 40);
            if (kids.length < 2) continue;
            const display = getComputedStyle(parent).display;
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

    const tiny = (visible) => {
        for (const el of visible) {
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
        const measure = (width) => {
            const visible = elements();
            problems.push(
                ...at(width)([
                    ...overflow(width, visible),
                    ...clipped(visible),
                    ...collisions(visible),
                ]),
            );
            if (width === now) problems.push(...tiny(visible));
        };
        measure(now);
        // Narrower: the page's own width, as beside a chat and on a phone.
        const body = document.body.style;
        const was = { width: body.width, maxWidth: body.maxWidth, overflow: body.overflow };
        const widths = [now];
        try {
            for (const width of [700, 400].filter((w) => w < now - 40)) {
                body.width = `${width}px`;
                body.maxWidth = `${width}px`;
                body.overflow = 'visible';
                await frame();
                await frame();
                measure(width);
                widths.push(width);
            }
        } finally {
            Object.assign(body, was);
        }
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
