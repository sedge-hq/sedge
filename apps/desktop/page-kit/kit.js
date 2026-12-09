// Sedge's page blocks (see kit.css): elements a page composes instead of laying itself out.
// Each takes its words as attributes and its data as a property (`table.rows = [...]`), renders
// with textContent (never the data as HTML), and redraws when either changes.
(() => {
    if (window.customElements.get('sedge-page')) return;

    const NS = 'http://www.w3.org/2000/svg';
    const el = (tag, className, text) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined && text !== null) node.textContent = String(text);
        return node;
    };
    const svg = (tag, attrs = {}) => {
        const node = document.createElementNS(NS, tag);
        for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
        return node;
    };
    const ICON_REFRESH =
        '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9"/><path d="M13.5 2.5v3h-3"/></svg>';

    // ── Numbers, dates and values ───────────────────────────────────────────────────────

    const asDate = (value) => {
        if (value instanceof Date) return value;
        if (typeof value === 'number') return new Date(value);
        if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return new Date(value);
        return null;
    };
    /** A value as people read it: `format` is number, percent, compact, currency:EUR, date, datetime, ago, or bytes. */
    const formatValue = (value, format) => {
        if (value === null || value === undefined || value === '') return '';
        const n = typeof value === 'number' ? value : Number(value);
        switch (format) {
            case 'percent':
                return Number.isFinite(n)
                    ? `${(Math.abs(n) <= 1 ? n * 100 : n).toLocaleString(undefined, { maximumFractionDigits: 1 })}%`
                    : String(value);
            case 'compact':
                return Number.isFinite(n)
                    ? n.toLocaleString(undefined, { notation: 'compact', maximumFractionDigits: 1 })
                    : String(value);
            case 'bytes': {
                if (!Number.isFinite(n)) return String(value);
                const units = ['B', 'KB', 'MB', 'GB', 'TB'];
                let i = 0;
                let v = n;
                while (Math.abs(v) >= 1024 && i < units.length - 1) {
                    v /= 1024;
                    i++;
                }
                return `${v.toLocaleString(undefined, { maximumFractionDigits: 1 })} ${units[i]}`;
            }
            case 'date': {
                const d = asDate(value);
                return d && !Number.isNaN(d.getTime())
                    ? d.toLocaleDateString(undefined, {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                      })
                    : String(value);
            }
            case 'datetime': {
                const d = asDate(value);
                return d && !Number.isNaN(d.getTime())
                    ? d.toLocaleString(undefined, {
                          month: 'short',
                          day: 'numeric',
                          hour: 'numeric',
                          minute: '2-digit',
                      })
                    : String(value);
            }
            case 'ago': {
                const d = asDate(value);
                return d ? ago(d.getTime()) : String(value);
            }
            default:
                if (format && format.startsWith('currency:'))
                    return Number.isFinite(n)
                        ? n.toLocaleString(undefined, {
                              style: 'currency',
                              currency: format.slice(9),
                          })
                        : String(value);
                if (typeof value === 'number' || format === 'number')
                    return Number.isFinite(n)
                        ? n.toLocaleString(undefined, { maximumFractionDigits: 2 })
                        : String(value);
                return String(value);
        }
    };
    const ago = (at) => {
        const s = Math.round((Date.now() - at) / 1000);
        if (s < 45) return 'just now';
        const m = Math.round(s / 60);
        if (m < 60) return `${m} min. ago`;
        const h = Math.round(m / 60);
        if (h < 24) return `${h} hr. ago`;
        const d = Math.round(h / 24);
        return d === 1 ? 'yesterday' : `${d} days ago`;
    };
    /** Round steps for an axis from 0 (or the lowest value) to about `max`. */
    const ticks = (min, max, count = 4, whole = false) => {
        if (min === max) max = min + 1;
        // Counts get whole steps: no 0.5 of a commit.
        const raw = whole ? Math.max(1, (max - min) / count) : (max - min) / count;
        const mag = 10 ** Math.floor(Math.log10(raw));
        const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw) ?? raw;
        const start = Math.floor(min / step) * step;
        const out = [];
        for (let v = start; v <= max + step * 0.5; v += step) out.push(+v.toFixed(10));
        return out;
    };
    const data = (element, name) => {
        const own = element[`_${name}`];
        if (own !== undefined) return own;
        const attr = element.getAttribute(name);
        if (!attr) return undefined;
        try {
            return JSON.parse(attr);
        } catch {
            return undefined;
        }
    };

    /** An element that redraws, once per frame, when its attributes or data change. */
    class Block extends HTMLElement {
        static get observedAttributes() {
            return this.watched ?? [];
        }
        connectedCallback() {
            this.update();
        }
        attributeChangedCallback() {
            this.update();
        }
        update() {
            if (this._queued) return;
            this._queued = true;
            queueMicrotask(() => {
                this._queued = false;
                if (this.isConnected) this.draw();
            });
        }
        draw() {}
    }
    const dataProperty = (cls, ...names) => {
        for (const name of names)
            Object.defineProperty(cls.prototype, name, {
                get() {
                    return data(this, name);
                },
                set(value) {
                    this[`_${name}`] = value;
                    this.update();
                },
            });
    };

    // ── The page ────────────────────────────────────────────────────────────────────────

    customElements.define('sedge-page', class extends HTMLElement {});
    /**
     * A row of stats: as many columns as fit (each at least 160px), but a count that divides the
     * stats evenly, so four go 4, 2 × 2 or 1 × 4, never 3 + 1.
     */
    customElements.define(
        'sedge-stats',
        class extends HTMLElement {
            connectedCallback() {
                this._fit ??= new ResizeObserver(() => this.fit());
                this._fit.observe(this);
                this._kids ??= new MutationObserver(() => this.fit());
                this._kids.observe(this, { childList: true });
                this.fit();
            }
            disconnectedCallback() {
                this._fit?.disconnect();
                this._kids?.disconnect();
            }
            fit() {
                const count = this.childElementCount;
                const width = this.clientWidth;
                if (!count || !width) return;
                const room = Math.max(1, Math.floor((width + 12) / (160 + 12)));
                let columns = Math.min(count, room);
                while (columns > 1 && count % columns !== 0 && columns * 2 > room) columns--;
                if (count % columns !== 0) columns = Math.min(count, room);
                this.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
            }
        },
    );
    customElements.define(
        'sedge-grid',
        class extends Block {
            static watched = ['columns'];
            draw() {
                const n = Number(this.getAttribute('columns'));
                if (n > 0) this.style.setProperty('--sedge-columns', String(n));
                else this.style.removeProperty('--sedge-columns');
            }
        },
    );

    /** Keeps the children a page wrote, and the ones a block made, apart. */
    const ownChildren = (host) => [...host.childNodes].filter((n) => !n._sedgeMade);
    const made = (node) => {
        node._sedgeMade = true;
        return node;
    };

    customElements.define(
        'sedge-header',
        class extends Block {
            static watched = ['title', 'subtitle'];
            draw() {
                this._head?.remove();
                const actions = ownChildren(this);
                const head = made(el('div', 'sedge-heading'));
                head.append(el('h1', '', this.getAttribute('title') ?? ''));
                if (this.getAttribute('subtitle'))
                    head.append(el('p', '', this.getAttribute('subtitle')));
                this._head = head;
                this.prepend(head);
                if (actions.length && !this._actions) {
                    this._actions = made(el('div', 'sedge-actions'));
                    this.append(this._actions);
                }
                if (this._actions) for (const node of actions) this._actions.append(node);
            }
        },
    );

    customElements.define(
        'sedge-card',
        class extends Block {
            static watched = ['title', 'subtitle'];
            draw() {
                const title = this.getAttribute('title');
                const subtitle = this.getAttribute('subtitle');
                if (!this._head) {
                    this._head = made(el('div', 'sedge-card-head'));
                    this._titles = el('div', 'sedge-card-title');
                    this._actionBox = el('div', 'sedge-card-actions');
                    this._head.append(this._titles, this._actionBox);
                    this.prepend(this._head);
                }
                // A copy: moving a child changes the live list.
                for (const node of Array.from(this.children))
                    if (node.getAttribute('slot') === 'actions') this._actionBox.append(node);
                this._titles.replaceChildren();
                if (title) this._titles.append(el('h2', '', title));
                if (subtitle) this._titles.append(el('p', '', subtitle));
                this._head.hidden = !title && !subtitle && !this._actionBox.childElementCount;
                if (title && !this.hasAttribute('aria-label')) this.setAttribute('role', 'region');
                if (title) this.setAttribute('aria-label', title);
            }
        },
    );

    // ── Stats ───────────────────────────────────────────────────────────────────────────

    const stat = class extends Block {
        static watched = ['label', 'value', 'note', 'change', 'format', 'good'];
        draw() {
            const format = this.getAttribute('format');
            const value = this._value ?? this.getAttribute('value');
            const change = this.getAttribute('change');
            this.replaceChildren();
            this.append(el('div', 'sedge-stat-label', this.getAttribute('label') ?? ''));
            const line = el('div', 'sedge-stat-value');
            line.append(
                el(
                    'span',
                    '',
                    value === null || value === undefined || value === ''
                        ? '–'
                        : formatValue(
                              typeof value === 'string' &&
                                  value.trim() !== '' &&
                                  !Number.isNaN(Number(value)) &&
                                  format
                                  ? Number(value)
                                  : value,
                              format,
                          ),
                ),
            );
            if (change) {
                const up = !change.trim().startsWith('-');
                // `good="down"`: falling is the good direction (errors, costs).
                const good = (this.getAttribute('good') ?? 'up') === 'down' ? !up : up;
                line.append(
                    el('span', `sedge-stat-change ${good ? 'sedge-up' : 'sedge-down'}`, change),
                );
            }
            this.append(line);
            if (this.getAttribute('note'))
                this.append(el('div', 'sedge-stat-note', this.getAttribute('note')));
        }
    };
    Object.defineProperty(stat.prototype, 'value', {
        get() {
            return this._value ?? this.getAttribute('value');
        },
        set(v) {
            this._value = v;
            this.update();
        },
    });
    customElements.define('sedge-stat', stat);

    // ── Badges ──────────────────────────────────────────────────────────────────────────

    const badge = (text, tone) => {
        const node = el('span', 'sedge-badge', text);
        if (tone) node.dataset.tone = tone;
        return node;
    };
    customElements.define(
        'sedge-badge',
        class extends Block {
            static watched = ['tone'];
            draw() {
                this.className = 'sedge-badge';
                const tone = this.getAttribute('tone');
                if (tone) this.dataset.tone = tone;
            }
        },
    );

    // ── Table ───────────────────────────────────────────────────────────────────────────

    const NUMERIC = new Set(['number', 'percent', 'compact', 'bytes']);
    const cellOf = (row, col) =>
        typeof col.value === 'function' ? col.value(row) : row?.[col.key];
    const sortKey = (v) => {
        if (v === null || v === undefined) return '';
        if (typeof v === 'number') return v;
        const d = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? Date.parse(v) : NaN;
        return Number.isNaN(d) ? String(v).toLowerCase() : d;
    };

    customElements.define(
        'sedge-table',
        class extends Block {
            static watched = ['search', 'filters', 'empty', 'numbered', 'height', 'sort', 'label'];
            constructor() {
                super();
                this._picked = {};
                this._query = '';
            }
            columnsOf(rows) {
                const given = this.columns;
                if (Array.isArray(given) && given.length)
                    return given.map((c) => (typeof c === 'string' ? { key: c, label: c } : c));
                const first = rows.find((r) => r && typeof r === 'object');
                return first
                    ? Object.keys(first)
                          .filter((k) => k !== 'id')
                          .map((key) => ({ key, label: key }))
                    : [];
            }
            draw() {
                const rows = Array.isArray(this.rows) ? this.rows : [];
                const cols = this.columnsOf(rows).map((c) => ({
                    ...c,
                    label: c.label ?? c.key,
                    numeric:
                        c.align === 'right' ||
                        NUMERIC.has(c.type) ||
                        (c.type === undefined &&
                            c.format &&
                            (NUMERIC.has(c.format) || c.format.startsWith('currency:'))),
                }));
                const filterKeys = (this.getAttribute('filters') ?? '')
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);
                const height = this.getAttribute('height');
                if (height)
                    this.style.setProperty(
                        '--sedge-table-height',
                        /^\d+$/.test(height) ? `${height}px` : height,
                    );

                // What's shown: filtered, searched, sorted.
                let shown = rows.filter((row) =>
                    filterKeys.every((key) => {
                        const want = this._picked[key];
                        return (
                            want === undefined || want === '' || String(row?.[key] ?? '') === want
                        );
                    }),
                );
                const query = this._query.trim().toLowerCase();
                if (query)
                    shown = shown.filter((row) =>
                        cols.some((c) =>
                            String(cellOf(row, c) ?? '')
                                .toLowerCase()
                                .includes(query),
                        ),
                    );
                const sortAttr = this._sort ?? this.getAttribute('sort');
                if (sortAttr) {
                    const desc = sortAttr.startsWith('-');
                    const key = desc ? sortAttr.slice(1) : sortAttr;
                    const col = cols.find((c) => c.key === key) ?? { key };
                    shown = [...shown].sort((a, b) => {
                        const x = sortKey(cellOf(a, col));
                        const y = sortKey(cellOf(b, col));
                        return (x < y ? -1 : x > y ? 1 : 0) * (desc ? -1 : 1);
                    });
                }

                // Keep the search box (and its focus) across redraws.
                const searchHad = this._searchBox && document.activeElement === this._searchBox;
                this.replaceChildren();
                const bar = el('div', 'sedge-toolbar');
                for (const key of filterKeys) {
                    const col = cols.find((c) => c.key === key);
                    const label = el('label', 'sedge-filter');
                    label.append(el('span', '', col?.label ?? key));
                    const select = el('select');
                    select.append(el('option', '', 'All'));
                    select.options[0].value = '';
                    const values = [
                        ...new Set(
                            rows
                                .map((r) => r?.[key])
                                .filter((v) => v !== undefined && v !== null && v !== ''),
                        ),
                    ]
                        .map(String)
                        .sort((a, b) => a.localeCompare(b));
                    for (const v of values) {
                        const option = el('option', '', v);
                        option.value = v;
                        select.append(option);
                    }
                    select.value = this._picked[key] ?? '';
                    select.addEventListener('change', () => {
                        this._picked[key] = select.value;
                        this.update();
                    });
                    label.append(select);
                    bar.append(label);
                }
                if (this.hasAttribute('search')) {
                    const box = el('input');
                    box.type = 'search';
                    box.placeholder = this.getAttribute('search') || 'Search';
                    box.setAttribute('aria-label', box.placeholder);
                    box.value = this._query;
                    box.addEventListener('input', () => {
                        this._query = box.value;
                        this.update();
                    });
                    this._searchBox = box;
                    bar.append(box);
                }
                if (filterKeys.length || this.hasAttribute('search'))
                    bar.append(el('span', 'sedge-count', `${shown.length} shown`));
                this.append(bar);

                const scroll = el('div', 'sedge-scroll');
                const table = el('table');
                const label =
                    this.getAttribute('label') ?? this.closest('sedge-card')?.getAttribute('title');
                if (label) table.setAttribute('aria-label', label);
                const head = el('thead');
                const headRow = el('tr');
                const numbered = this.hasAttribute('numbered');
                if (numbered) headRow.append(el('th', 'sedge-num', '#'));
                for (const col of cols) {
                    const th = el('th', col.numeric ? 'sedge-num' : '');
                    if (col.width)
                        th.style.width =
                            typeof col.width === 'number' ? `${col.width}px` : col.width;
                    const button = el('button', '', col.label);
                    const current = this._sort ?? this.getAttribute('sort') ?? '';
                    if (current === col.key || current === `-${col.key}`) {
                        th.setAttribute(
                            'aria-sort',
                            current.startsWith('-') ? 'descending' : 'ascending',
                        );
                        button.append(el('span', '', current.startsWith('-') ? '↓' : '↑'));
                    }
                    button.addEventListener('click', () => {
                        const now = this._sort ?? this.getAttribute('sort') ?? '';
                        this._sort = now === col.key ? `-${col.key}` : col.key;
                        this.update();
                    });
                    th.append(button);
                    headRow.append(th);
                }
                head.append(headRow);
                const body = el('tbody');
                const clickable = this.hasAttribute('clickable');
                if (!shown.length) {
                    const tr = el('tr', 'sedge-empty-row');
                    const td = el('td', '', this.getAttribute('empty') || 'Nothing here yet.');
                    td.colSpan = cols.length + (numbered ? 1 : 0) || 1;
                    tr.append(td);
                    body.append(tr);
                }
                shown.forEach((row, i) => {
                    const tr = el('tr');
                    if (clickable) {
                        tr.dataset.clickable = '';
                        tr.addEventListener('click', () =>
                            this.dispatchEvent(
                                new CustomEvent('select', { detail: row, bubbles: true }),
                            ),
                        );
                    }
                    if (numbered) tr.append(el('td', 'sedge-num sedge-muted', i + 1));
                    for (const col of cols) tr.append(this.cell(row, col));
                    body.append(tr);
                });
                table.append(head, body);
                scroll.append(table);
                this.append(scroll);
                if (searchHad) {
                    this._searchBox.focus();
                    this._searchBox.setSelectionRange(this._query.length, this._query.length);
                }
            }
            cell(row, col) {
                const value = cellOf(row, col);
                const td = el('td');
                if (col.numeric) td.className = 'sedge-num';
                if (
                    col.nowrap ||
                    ['date', 'datetime', 'ago', 'code'].includes(col.type ?? col.format)
                )
                    td.classList.add('sedge-nowrap');
                // Text columns wrap within a sensible width; the rest keep to one line.
                else if (!col.numeric && col.type !== 'badge') td.classList.add('sedge-wide');
                if (value === null || value === undefined || value === '') {
                    td.append(el('span', 'sedge-muted', '–'));
                    return td;
                }
                const text = formatValue(
                    value,
                    col.format ?? (col.type !== 'text' ? col.type : undefined),
                );
                const href =
                    typeof col.href === 'function'
                        ? col.href(row)
                        : col.href
                          ? row?.[col.href]
                          : undefined;
                let inner;
                if (col.type === 'badge') {
                    const tone =
                        typeof col.tone === 'function' ? col.tone(row) : col.tones?.[value];
                    inner = badge(text, tone);
                } else if (col.type === 'code') inner = el('span', 'sedge-code', text);
                else inner = document.createTextNode(text);
                if (href) {
                    const a = el('a');
                    a.href = href;
                    a.target = '_blank';
                    a.rel = 'noreferrer';
                    a.append(inner);
                    td.append(a);
                } else td.append(inner);
                return td;
            }
        },
    );
    dataProperty(customElements.get('sedge-table'), 'rows', 'columns');

    // ── Bars ────────────────────────────────────────────────────────────────────────────

    customElements.define(
        'sedge-bars',
        class extends Block {
            static watched = ['format', 'sort', 'max', 'label'];
            draw() {
                const items = (Array.isArray(this.data) ? this.data : []).map((d) =>
                    Array.isArray(d) ? { label: d[0], value: d[1] } : d,
                );
                const sorted =
                    this.getAttribute('sort') === 'none'
                        ? items
                        : [...items].sort(
                              (a, b) => (Number(b.value) || 0) - (Number(a.value) || 0),
                          );
                const max =
                    Number(this.getAttribute('max')) ||
                    Math.max(0, ...sorted.map((d) => Number(d.value) || 0)) ||
                    1;
                const format = this.getAttribute('format');
                this.replaceChildren();
                if (!sorted.length) {
                    this.append(
                        el('sedge-empty', '', this.getAttribute('empty') || 'Nothing to show yet.'),
                    );
                    return;
                }
                const grid = el('div', 'sedge-bars');
                grid.setAttribute('role', 'list');
                if (this.getAttribute('label'))
                    grid.setAttribute('aria-label', this.getAttribute('label'));
                sorted.forEach((d, i) => {
                    const label = el('div', 'sedge-bar-label', d.label);
                    label.title = String(d.label ?? '');
                    const track = el('div', 'sedge-bar-track');
                    const fill = el('div', 'sedge-bar-fill');
                    fill.style.width = `${Math.max(0, Math.min(100, ((Number(d.value) || 0) / max) * 100))}%`;
                    if (d.color) fill.style.background = d.color;
                    else if (this.hasAttribute('colors'))
                        fill.style.background = `var(--sedge-chart-${(i % 6) + 1})`;
                    track.append(fill);
                    const value = el('div', 'sedge-bar-value', formatValue(d.value, format));
                    for (const cell of [label, track, value])
                        cell.setAttribute('role', 'presentation');
                    label.setAttribute('role', 'listitem');
                    label.setAttribute('aria-label', `${d.label}: ${formatValue(d.value, format)}`);
                    grid.append(label, track, value);
                });
                this.append(grid);
            }
        },
    );
    dataProperty(customElements.get('sedge-bars'), 'data');

    // ── Progress ────────────────────────────────────────────────────────────────────────

    customElements.define(
        'sedge-progress',
        class extends Block {
            static watched = ['label', 'value', 'max', 'format'];
            draw() {
                const value = Number(this.getAttribute('value')) || 0;
                const max = Number(this.getAttribute('max')) || 100;
                const share = Math.max(0, Math.min(1, value / max));
                this.replaceChildren();
                this.setAttribute('role', 'progressbar');
                this.setAttribute('aria-valuenow', String(value));
                this.setAttribute('aria-valuemax', String(max));
                if (this.getAttribute('label'))
                    this.setAttribute('aria-label', this.getAttribute('label'));
                this.append(
                    el('span', 'sedge-progress-label', this.getAttribute('label') ?? ''),
                    el(
                        'span',
                        'sedge-progress-value',
                        this.getAttribute('format')
                            ? formatValue(value, this.getAttribute('format'))
                            : `${Math.round(share * 100)}%`,
                    ),
                );
                const track = el('div', 'sedge-progress-track');
                const fill = el('div', 'sedge-progress-fill');
                fill.style.width = `${share * 100}%`;
                track.append(fill);
                this.append(track);
            }
        },
    );

    // ── Charts ──────────────────────────────────────────────────────────────────────────

    /**
     * A line, area or column chart. `data` is points (`[{ x, y }]`, or `[x, y]` pairs) for one
     * series, or `[{ name, points }]` for several. x may be dates (ISO strings or ms), numbers or
     * labels.
     */
    customElements.define(
        'sedge-chart',
        class extends Block {
            static watched = ['type', 'height', 'format', 'label', 'x-format'];
            connectedCallback() {
                super.connectedCallback();
                this._resize ??= new ResizeObserver(() => {
                    if (this.clientWidth !== this._width) this.update();
                });
                this._resize.observe(this);
            }
            disconnectedCallback() {
                this._resize?.disconnect();
            }
            series() {
                const raw = Array.isArray(this.data) ? this.data : [];
                const point = (p) =>
                    Array.isArray(p)
                        ? { x: p[0], y: Number(p[1]) }
                        : { x: p.x ?? p.label ?? p.date, y: Number(p.y ?? p.value) };
                if (
                    raw.length &&
                    raw[0] &&
                    typeof raw[0] === 'object' &&
                    Array.isArray(raw[0].points)
                )
                    return raw.map((s, i) => ({
                        name: s.name ?? `Series ${i + 1}`,
                        color: s.color,
                        points: s.points.map(point),
                    }));
                return raw.length
                    ? [{ name: this.getAttribute('label') ?? '', points: raw.map(point) }]
                    : [];
            }
            draw() {
                const series = this.series();
                const type = this.getAttribute('type') || 'line';
                const format = this.getAttribute('format');
                const height =
                    Number(this.getAttribute('height')) ||
                    (document.documentElement.dataset.view === 'tile' ? 120 : 200);
                const width = Math.max(120, this.clientWidth || 480);
                this._width = this.clientWidth;
                this.replaceChildren();
                if (!series.length || !series.some((s) => s.points.length)) {
                    this.append(
                        el(
                            'sedge-empty',
                            '',
                            this.getAttribute('empty') || 'Nothing to chart yet.',
                        ),
                    );
                    return;
                }
                // x: dates, numbers, or labels (one slot each).
                const xs = series[0].points.map((p) => p.x);
                const dates = xs.every((x) => asDate(x) && !Number.isNaN(asDate(x).getTime()));
                const numbers = !dates && xs.every((x) => typeof x === 'number');
                const labels = [
                    ...new Set(series.flatMap((s) => s.points.map((p) => String(p.x)))),
                ];
                const xOf = (x) =>
                    dates ? asDate(x).getTime() : numbers ? x : labels.indexOf(String(x));
                const allX = series.flatMap((s) => s.points.map((p) => xOf(p.x)));
                const ys = series.flatMap((s) => s.points.map((p) => p.y)).filter(Number.isFinite);
                const yTicks = ticks(
                    Math.min(0, ...ys),
                    Math.max(...ys),
                    4,
                    ys.every(Number.isInteger),
                );
                const y0 = yTicks[0];
                const y1 = yTicks[yTicks.length - 1];
                const yLabels = yTicks.map((t) =>
                    formatValue(t, format === 'percent' ? 'percent' : format || 'compact'),
                );
                const left = Math.max(...yLabels.map((l) => l.length)) * 6.2 + 10;
                const pad = { top: 8, right: 8, bottom: 22, left };
                const w = width - pad.left - pad.right;
                const h = height - pad.top - pad.bottom;
                const columns = type === 'bar' || type === 'column';
                const xMin = columns ? -0.5 : Math.min(...allX);
                const xMax = columns ? labels.length - 0.5 : Math.max(...allX);
                const sx = (x) =>
                    pad.left + (xMax === xMin ? w / 2 : ((x - xMin) / (xMax - xMin)) * w);
                const sy = (y) => pad.top + h - ((y - y0) / (y1 - y0 || 1)) * h;
                const root = svg('svg', { viewBox: `0 0 ${width} ${height}`, height, role: 'img' });
                root.setAttribute('aria-label', this.getAttribute('label') ?? 'Chart');
                const axis = svg('g', { class: 'sedge-axis' });
                for (const [i, t] of yTicks.entries()) {
                    axis.append(
                        svg('line', {
                            class: 'sedge-grid-line',
                            x1: pad.left,
                            x2: pad.left + w,
                            y1: sy(t),
                            y2: sy(t),
                        }),
                    );
                    const label = svg('text', {
                        x: pad.left - 8,
                        y: sy(t) + 3.5,
                        'text-anchor': 'end',
                    });
                    label.textContent = yLabels[i];
                    axis.append(label);
                }
                // x labels: a handful, never overlapping.
                const xFormat = this.getAttribute('x-format');
                const xText = (x) =>
                    dates
                        ? asDate(x).toLocaleDateString(
                              undefined,
                              xFormat === 'time'
                                  ? { hour: 'numeric', minute: '2-digit' }
                                  : { month: 'short', day: 'numeric' },
                          )
                        : formatValue(x, xFormat);
                const slots =
                    columns || !numbers
                        ? labels.map((l, i) => ({
                              at: columns ? i : xOf(series[0].points[i]?.x ?? l),
                              text: columns
                                  ? xText(series[0].points[i]?.x ?? l)
                                  : xText(series[0].points[i]?.x ?? l),
                          }))
                        : ticks(xMin, xMax, 5).map((t) => ({ at: t, text: xText(t) }));
                const room = Math.max(1, Math.floor(w / 70));
                const every = Math.max(1, Math.ceil(slots.length / room));
                slots.forEach((slot, i) => {
                    if (i % every !== 0 || slot.at < xMin || slot.at > xMax) return;
                    const label = svg('text', {
                        x: sx(slot.at),
                        y: height - 6,
                        'text-anchor': 'middle',
                    });
                    label.textContent = slot.text;
                    axis.append(label);
                });
                root.append(axis);
                const colorOf = (s, i) => s.color ?? `var(--sedge-chart-${(i % 6) + 1})`;
                if (columns) {
                    const band = w / labels.length;
                    const inner = Math.min(band * 0.7, 48);
                    const each = inner / series.length;
                    series.forEach((s, si) =>
                        s.points.forEach((p) => {
                            const i = labels.indexOf(String(p.x));
                            const x = sx(i) - inner / 2 + si * each;
                            const top = sy(Math.max(0, p.y));
                            root.append(
                                svg('rect', {
                                    x,
                                    y: top,
                                    width: Math.max(1, each - 2),
                                    height: Math.max(0, sy(Math.min(0, p.y)) - top),
                                    rx: 2,
                                    fill: colorOf(s, si),
                                }),
                            );
                        }),
                    );
                } else {
                    series.forEach((s, si) => {
                        const pts = s.points
                            .filter((p) => Number.isFinite(p.y))
                            .map((p) => [sx(xOf(p.x)), sy(p.y)])
                            .sort((a, b) => a[0] - b[0]);
                        if (!pts.length) return;
                        const d = pts
                            .map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`)
                            .join('');
                        if (type === 'area') {
                            const base = sy(Math.max(y0, 0));
                            root.append(
                                svg('path', {
                                    d: `${d}L${pts.at(-1)[0]},${base}L${pts[0][0]},${base}Z`,
                                    fill: colorOf(s, si),
                                    'fill-opacity': 0.14,
                                }),
                            );
                        }
                        root.append(
                            svg('path', {
                                d,
                                fill: 'none',
                                stroke: colorOf(s, si),
                                'stroke-width': 1.75,
                                'stroke-linejoin': 'round',
                                'stroke-linecap': 'round',
                            }),
                        );
                        if (pts.length === 1)
                            root.append(
                                svg('circle', {
                                    cx: pts[0][0],
                                    cy: pts[0][1],
                                    r: 3,
                                    fill: colorOf(s, si),
                                }),
                            );
                    });
                }
                // Hover: the nearest x, each series' value there.
                const tip = el('div', 'sedge-tip');
                tip.hidden = true;
                const guide = svg('line', {
                    x1: 0,
                    x2: 0,
                    y1: pad.top,
                    y2: pad.top + h,
                    stroke: 'var(--sedge-fg3)',
                    'stroke-dasharray': '2 3',
                    visibility: 'hidden',
                });
                root.append(guide);
                root.addEventListener('pointermove', (e) => {
                    const box = root.getBoundingClientRect();
                    const px = ((e.clientX - box.left) / box.width) * width;
                    let best = null;
                    for (const p of series[0].points) {
                        const x = sx(columns ? labels.indexOf(String(p.x)) : xOf(p.x));
                        if (!best || Math.abs(x - px) < Math.abs(best.x - px)) best = { x, p };
                    }
                    if (!best) return;
                    guide.setAttribute('x1', best.x);
                    guide.setAttribute('x2', best.x);
                    guide.setAttribute('visibility', columns ? 'hidden' : 'visible');
                    tip.replaceChildren(
                        el(
                            'div',
                            '',
                            dates
                                ? asDate(best.p.x).toLocaleString(undefined, {
                                      month: 'short',
                                      day: 'numeric',
                                      ...(xFormat === 'time'
                                          ? { hour: 'numeric', minute: '2-digit' }
                                          : {}),
                                  })
                                : String(best.p.x),
                        ),
                    );
                    series.forEach((s) => {
                        const at = s.points.find((q) => String(q.x) === String(best.p.x));
                        if (!at) return;
                        const line = el('div');
                        if (s.name && series.length > 1) line.append(`${s.name}: `);
                        line.append(el('b', '', formatValue(at.y, format)));
                        tip.append(line);
                    });
                    tip.hidden = false;
                    tip.style.left = `${(best.x / width) * 100}%`;
                    tip.style.top = `${pad.top}px`;
                });
                root.addEventListener('pointerleave', () => {
                    tip.hidden = true;
                    guide.setAttribute('visibility', 'hidden');
                });
                this.append(root, tip);
                if (series.length > 1) {
                    const legend = el('div', 'sedge-legend');
                    series.forEach((s, i) => {
                        const item = el('span', '', s.name);
                        item.style.setProperty('--swatch', colorOf(s, i));
                        legend.append(item);
                    });
                    this.append(legend);
                }
            }
        },
    );
    dataProperty(customElements.get('sedge-chart'), 'data');

    // ── Lists ───────────────────────────────────────────────────────────────────────────

    customElements.define(
        'sedge-list',
        class extends Block {
            static watched = ['empty', 'format', 'limit'];
            draw() {
                const items = Array.isArray(this.items) ? this.items : [];
                const limit = Number(this.getAttribute('limit')) || items.length;
                this.replaceChildren();
                if (!items.length) {
                    this.append(
                        el('sedge-empty', '', this.getAttribute('empty') || 'Nothing here yet.'),
                    );
                    return;
                }
                const list = el('ul');
                for (const item of items.slice(0, limit)) {
                    const li = el('li');
                    const main = el('div');
                    const title = el(
                        'span',
                        `sedge-item-title${item.code ? ' sedge-code' : ''}`,
                        item.title ?? '',
                    );
                    title.title = String(item.title ?? '');
                    if (item.href) {
                        const a = el('a');
                        a.href = item.href;
                        a.target = '_blank';
                        a.rel = 'noreferrer';
                        a.append(title);
                        main.append(a);
                    } else main.append(title);
                    if (item.meta) main.append(el('span', 'sedge-item-meta', item.meta));
                    li.append(main);
                    const side = el('span', 'sedge-item-value');
                    if (item.badge) side.append(badge(item.badge, item.tone));
                    else if (item.value !== undefined)
                        side.textContent = formatValue(item.value, this.getAttribute('format'));
                    li.append(side);
                    list.append(li);
                }
                this.append(list);
            }
        },
    );
    dataProperty(customElements.get('sedge-list'), 'items');

    customElements.define('sedge-empty', class extends HTMLElement {});

    // ── Updated ─────────────────────────────────────────────────────────────────────────

    /**
     * "Updated 3 min. ago", kept current. With `source`, it follows that source (its time, its
     * error) and a click asks it again.
     */
    customElements.define(
        'sedge-updated',
        class extends Block {
            static watched = ['at', 'source'];
            connectedCallback() {
                super.connectedCallback();
                this._tick = setInterval(() => this.update(), 30_000);
                const source = this.getAttribute('source');
                if (source && window.sedge && !this._off)
                    this._off = window.sedge.on('change', () => this.update());
            }
            disconnectedCallback() {
                clearInterval(this._tick);
                this._off?.();
                this._off = undefined;
            }
            draw() {
                const id = this.getAttribute('source');
                const state = id ? window.sedge?.state?.sources?.[id] : undefined;
                const at = state?.at ?? asDate(this._at ?? this.getAttribute('at'))?.getTime();
                const error = state?.error;
                const text = error
                    ? `Couldn't refresh: ${error}`
                    : at
                      ? `Updated ${ago(at)}`
                      : 'Loading…';
                this.toggleAttribute('data-error', Boolean(error));
                this.replaceChildren();
                if (id && window.sedge) {
                    const button = el('button');
                    button.type = 'button';
                    button.setAttribute('aria-label', `${text}. Refresh`);
                    button.innerHTML = ICON_REFRESH;
                    button.append(el('span', '', text));
                    button.addEventListener('click', () => {
                        this.setAttribute('data-busy', '');
                        window.sedge
                            .refresh(id)
                            .catch(() => undefined)
                            .finally(() => this.removeAttribute('data-busy'));
                    });
                    this.append(button);
                } else this.append(el('span', '', text));
            }
        },
    );
    Object.defineProperty(customElements.get('sedge-updated').prototype, 'at', {
        get() {
            return this._at ?? this.getAttribute('at');
        },
        set(v) {
            this._at = v;
            this.update();
        },
    });

    /** Helpers for pages: `sedgeKit.format(1234.5, 'compact')`, `sedgeKit.ago(ms)`. */
    window.sedgeKit = Object.freeze({ format: formatValue, ago, ticks });
})();
