// An app's page as its web view shows it: the page sedge wrote, inside a document that brings
// ui-sdk, sedge's look (light and dark), a content policy that lets it load anything from the web
// but not navigate away, and the `sedge` bridge, its only way to reach sedge. No imports from nsh: it's plain text, tested as such.
import { PAGE_KIT_CSS, PAGE_KIT_JS } from './page-kit.gen';
import { DANGER, DARK, LIGHT, RADIUS, SEDGE_DIM, SPACE, TYPE } from './tokens';

/**
 * Sedge's colours for each appearance, from tokens.ts (what the app itself uses), plus what only
 * pages need: a deeper green and red that read on white, a warning, an overlay and a shadow.
 */
const TOKENS = {
    dark: {
        bg: DARK.bg,
        raised: DARK.raised,
        sunken: DARK.sunken,
        fg: DARK.fg,
        fg2: DARK.fg2,
        fg3: DARK.fg3,
        border: DARK.border,
        hover: DARK.hover,
        selected: DARK.selected,
        accent: DARK.accent,
        'accent-dim': SEDGE_DIM,
        'on-accent': DARK.onAccent,
        danger: DANGER,
        warning: '#d29922',
        overlay: 'rgba(0,0,0,0.5)',
        shadow: '0 8px 24px rgba(0,0,0,0.4)',
    },
    light: {
        bg: LIGHT.bg,
        raised: LIGHT.raised,
        sunken: LIGHT.sunken,
        fg: LIGHT.fg,
        fg2: LIGHT.fg2,
        fg3: LIGHT.fg3,
        border: LIGHT.border,
        hover: LIGHT.hover,
        selected: LIGHT.selected,
        accent: LIGHT.accent,
        'accent-dim': 'rgba(26,127,55,0.12)',
        'on-accent': LIGHT.onAccent,
        danger: '#cf222e',
        warning: '#9a6700',
        overlay: 'rgba(0,0,0,0.3)',
        shadow: '0 8px 24px rgba(0,0,0,0.12)',
    },
} as const;

/** `--sedge-<group>-<name>: <n>px;` for each of a scale's steps. */
const px = (group: string, scale: Record<string, number>) =>
    Object.entries(scale)
        .map(([name, n]) => `--sedge-${group}-${name}: ${n}px;`)
        .join(' ');

const vars = (tokens: Record<string, string>) =>
    Object.entries(tokens)
        .map(([name, value]) => `--sedge-${name}: ${value};`)
        .join(' ');

/**
 * Sedge's look: the tokens for both appearances (the page's `data-theme` picks), sizes, and
 * ui-sdk's `--ui-*` tokens mapped onto them. An app with its own look gets the tokens and the base
 * but not the mapping or the body's defaults.
 */
export const themeCss = (own: boolean) => `
:root { color-scheme: light dark; ${vars(TOKENS.dark)}
  --sedge-font: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
  --sedge-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  ${px('text', TYPE)}
  ${px('radius', RADIUS)}
  ${Object.values(SPACE)
      .map((n, i) => `--sedge-space-${i + 1}: ${n}px;`)
      .join(' ')} }
:root[data-theme="light"] { color-scheme: light; ${vars(TOKENS.light)} }
:root[data-theme="dark"] { color-scheme: dark; }
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
${
    own
        ? ''
        : `:root {
  --ui-background: var(--sedge-bg); --ui-foreground: var(--sedge-fg);
  --ui-muted: var(--sedge-hover); --ui-muted-foreground: var(--sedge-fg2);
  --ui-border: var(--sedge-border); --ui-input: var(--sedge-border);
  --ui-primary: var(--sedge-accent); --ui-primary-foreground: var(--sedge-on-accent);
  --ui-destructive: var(--sedge-danger); --ui-ring: var(--sedge-accent); --ui-ring-border: var(--sedge-accent);
  --ui-overlay: var(--sedge-overlay); --ui-shadow: var(--sedge-shadow);
  --ui-radius: var(--sedge-radius-sm); --ui-spacing: 4px;
  --ui-font-size: var(--sedge-text-ui); --ui-line-height: 1.4;
  --ui-font-sans: var(--sedge-font); --ui-font-mono: var(--sedge-mono); }
body { background: var(--sedge-bg); color: var(--sedge-fg); font: var(--sedge-text-body)/1.45 var(--sedge-font);
  -webkit-font-smoothing: antialiased; }
:root[data-view="tile"] body { background: transparent; }
::selection { background: var(--sedge-accent-dim); }
a { color: var(--sedge-accent); }
/* As in a Mac app, what's there to read or copy can be selected (prose, code, fields) and the rest
   (controls, labels, tables) can't. A drag across a table otherwise lights each cell's whole box in
   WebKit, padding gaps and all. In the base layer, so an app's own select-text or select-none wins. */
@layer base {
  :where(body) { -webkit-user-select: none; user-select: none; }
  :where(p, li:not([data-slot]), dd, dt, blockquote, pre, code, figcaption, input, textarea,
    [contenteditable]:not([contenteditable="false"]), [data-slot="message-content"], [data-slot="code-block"]) {
    -webkit-user-select: text; user-select: text; }
}
/* Recharts' own tooltip (a ChartTooltip without ChartTooltipContent) is white with inline styles;
   this makes it look like ChartTooltipContent: the page's colours, a swatch, the value in front. */
.recharts-default-tooltip { background: var(--sedge-bg) !important; border: 1px solid var(--sedge-border) !important;
  border-radius: var(--sedge-radius-sm); box-shadow: var(--sedge-shadow); padding: 6px 10px !important;
  font-size: var(--sedge-text-meta); line-height: 1.4; }
.recharts-default-tooltip .recharts-tooltip-label { color: var(--sedge-fg); font-weight: 500; margin-bottom: 2px !important; }
.recharts-default-tooltip .recharts-tooltip-item { display: flex !important; align-items: center; gap: 6px; padding: 1px 0 !important; }
.recharts-default-tooltip .recharts-tooltip-item::before { content: ""; width: 8px; height: 8px; border-radius: 2px; background: currentColor; }
.recharts-default-tooltip .recharts-tooltip-item-name { color: var(--sedge-fg2); }
.recharts-default-tooltip .recharts-tooltip-item-separator { display: none; }
.recharts-default-tooltip .recharts-tooltip-item-value { color: var(--sedge-fg); margin-left: auto; padding-left: 12px;
  font-variant-numeric: tabular-nums; font-weight: 500; }`
}`;

/**
 * Anything from the web: scripts and imports from a CDN, styles, fonts, pictures, WebAssembly,
 * workers, fetches and sockets, frames. What it can't do is leave: no plugins, no <base>, and no form
 * that posts the window somewhere else (the web view allows no navigation either), so the page
 * stays the one sedge's bridge talks to.
 */
const ANY = '* data: blob:';
export const CONTENT_POLICY = [
    `default-src ${ANY}`,
    `script-src ${ANY} 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'`,
    `style-src ${ANY} 'unsafe-inline'`,
    `connect-src ${ANY} ws: wss:`,
    `worker-src ${ANY}`,
    `frame-src ${ANY}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
].join('; ');

/**
 * The `sedge` object pages use, and the side of ui-sdk's agent bridge sedge talks to. Calls go to
 * the app as `window.nsh.postMessage(JSON)`; answers and pushes come back as `message` events.
 */
export const BRIDGE = `(() => {
  // A page isn't a secure context, and WebKit keeps crypto.randomUUID for those; pages reach for it.
  if (window.crypto && !crypto.randomUUID) crypto.randomUUID = () => {
    const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
    return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
  };
  // Routing in the page. It's about:blank in a web view that allows no navigation, so a change of
  // its # is reported as a refused navigation, and back and forward go nowhere. This keeps the
  // page's own history instead: # links and pushState add to it, back and forward walk it, and each
  // move fires popstate and hashchange as a browser does. A hash set by script is kept in it too.
  let setHistoryActive = () => {};
  if (typeof history === 'object' && typeof location === 'object') (() => {
    const push = history.pushState.bind(history), replace = history.replaceState.bind(history);
    const base = () => location.href.split('#')[0];
    const stack = [{ state: history.state, hash: location.hash }]; let at = 0;
    const record = (state) => { stack.splice(at + 1); stack.push({ state, hash: location.hash }); at = stack.length - 1; };
    const hashed = (from) => {
      if (from !== location.hash)
        dispatchEvent(new HashChangeEvent('hashchange', { oldURL: base() + from, newURL: location.href }));
    };
    history.pushState = (state, title, url) => { push(state, title, url); record(state); };
    history.replaceState = (state, title, url) => { replace(state, title, url); stack[at] = { state, hash: location.hash }; };
    history.go = (n = 0) => {
      const to = at + n; if (!n || to < 0 || to >= stack.length) return;
      const from = location.hash; at = to;
      replace(stack[at].state, '', base() + stack[at].hash);
      dispatchEvent(new PopStateEvent('popstate', { state: stack[at].state }));
      hashed(from);
    };
    history.back = () => history.go(-1);
    history.forward = () => history.go(1);
    addEventListener('click', (e) => {
      const a = e.target instanceof Element ? e.target.closest('a[href^="#"]') : null;
      if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      const from = location.hash; history.pushState(null, '', a.getAttribute('href')); hashed(from);
    }, true);
    // location.hash = '#/x': the web view changes it and may or may not say so.
    addEventListener('hashchange', (e) => { if (e.isTrusted && location.hash !== stack[at].hash) record(null); });
    const checkHash = () => {
      if (location.hash === stack[at].hash) return;
      const from = stack[at].hash; record(null); hashed(from);
    };
    let watching = setInterval(checkHash, 100);
    setHistoryActive = (active) => {
      if (active) watching = setInterval(checkHash, 100);
      else clearInterval(watching);
    };
  })();
  const pending = new Map(); let next = 1;
  const listeners = { change: new Set(), theme: new Set(), view: new Set(), visibility: new Set() };
  let visible = true;
  let madeInert = false;
  const post = (message) => window.nsh.postMessage(JSON.stringify(message));
  const call = (method, args) => new Promise((resolve, reject) => {
    const id = next++; pending.set(id, { resolve, reject }); post({ kind: 'call', id, method, args });
  });
  const now = { app: null, view: 'page', theme: 'dark', size: { width: 0, height: 0 }, state: { records: [], sources: {} } };
  let ready; const whenReady = new Promise((resolve) => { ready = resolve; });
  const sedge = {
    /** { name, title } of this app. */
    get app() { return now.app; },
    /** 'page' (a tab of its own) or 'tile' (on a dashboard). */
    get view() { return now.view; },
    get size() { return now.size; },
    /** 'light' or 'dark'. */
    get theme() { return now.theme; },
    /** The latest records and sources, as on('change') last had them. */
    get state() { return now.state; },
    /** Resolves with the first state, once the app has sent it. */
    ready: whenReady,
    records: () => call('records', {}),
    put: (data, options = {}) => call('put', { data, id: options.id, merge: options.merge }),
    remove: (id) => call('remove', { id }),
    source: (id) => call('source', { id }),
    refresh: (id) => call('refresh', { id }),
    emit: (text, details) => call('emit', { text, details }),
    ask: (text) => call('ask', { text }),
    run: (workflow, text) => call('run', { workflow, text }),
    tool: (tool, args) => call('tool', { tool, args }),
    /** Opens this app in a tab of its own (from a tile). */
    open: () => post({ kind: 'open' }),
    /** Asks the person yes or no, in the app; resolves true or false. */
    confirm: (text) => call('confirm', { text }),
    on: (event, listener) => { listeners[event]?.add(listener); return () => listeners[event]?.delete(listener); },
  };
  let agent = null;
  const agentOf = () => agent ??= window.ui.createAgent({
    allow: (step) => step.confirm ? sedge.confirm(step.confirm) : true,
  });
  window.addEventListener('message', async (event) => {
    let message; try { message = JSON.parse(event.data); } catch { return; }
    if (message.kind === 'answer') {
      const waiting = pending.get(message.id); if (!waiting) return; pending.delete(message.id);
      if (message.error !== undefined) waiting.reject(new Error(message.error)); else waiting.resolve(message.value);
    } else if (message.kind === 'hello') {
      now.app = message.app;
    } else if (message.kind === 'state') {
      now.state = message.state; ready(message.state); for (const l of listeners.change) l(message.state);
    } else if (message.kind === 'theme') {
      now.theme = message.theme; document.documentElement.dataset.theme = message.theme;
      for (const l of listeners.theme) l(message.theme);
    } else if (message.kind === 'view') {
      now.view = message.view; now.size = message.size; document.documentElement.dataset.view = message.view;
      for (const l of listeners.view) l({ view: message.view, size: message.size });
    } else if (message.kind === 'visibility') {
      if (message.visible === visible) return;
      visible = message.visible;
      setHistoryActive(visible);
      if (!visible && !document.documentElement.inert) {
        document.documentElement.inert = true;
        madeInert = true;
      } else if (visible && madeInert) {
        document.documentElement.inert = false;
        madeInert = false;
      }
      for (const l of listeners.visibility) l(visible);
    } else if (message.kind === 'point') {
      window.__sedgePoint({ on: message.on, keep: message.keep });
    } else if (message.kind === 'agent') {
      try {
        const a = agentOf();
        const value = message.op === 'check' ? await window.__sedgeCheck() : message.op === 'snapshot' ? a.snapshot() : message.op === 'query' ? await a.query(message.input ?? {}) : await a.act(message.input ?? { steps: [] });
        post({ kind: 'agent', id: message.id, value });
      } catch (error) { post({ kind: 'agent', id: message.id, error: String(error && error.message || error) }); }
    }
  });
  window.addEventListener('error', (event) => post({ kind: 'error', text: String(event.message), line: event.lineno }));
  window.addEventListener('unhandledrejection', (event) => post({ kind: 'error', text: String(event.reason && event.reason.message || event.reason) }));
  Object.defineProperty(window, 'sedge', { value: Object.freeze(sedge), configurable: false });
  queueMicrotask(agentOf);
})();`;

/** `</script>` inside a script ends it: written so it can't. */
const inline = (script: string) => script.replace(/<\/script/gi, '<\\/script');

/** The whole document a web view shows for an app. */
export const pageDocument = (options: {
    readonly html: string;
    readonly app: { readonly name: string; readonly title: string };
    readonly theme: 'light' | 'dark';
    readonly view: 'page' | 'tile';
    readonly own: boolean;
    readonly uiSdk: { readonly js: string; readonly css: string };
}) => {
    const page = options.html.trim();
    // A whole document of its own: its head and body, inside ours.
    const head = /<head[^>]*>([\s\S]*?)<\/head>/i.exec(page)?.[1] ?? '';
    const body = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(page)?.[1] ?? (head ? '' : page);
    return `<!doctype html>
<html lang="en" data-theme="${options.theme}" data-view="${options.view}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CONTENT_POLICY}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${options.app.title.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))}</title>
<style>${options.uiSdk.css}</style>
<style>${themeCss(options.own)}</style>
<style>${PAGE_KIT_CSS}</style>
<script>${inline(options.uiSdk.js)}</script>
<script>${inline(BRIDGE)}</script>
<script>${inline(PAGE_KIT_JS)}</script>
${head.replace(/<meta[^>]+Content-Security-Policy[^>]*>/gi, '')}
</head>
<body>
${body}
</body>
</html>`;
};
