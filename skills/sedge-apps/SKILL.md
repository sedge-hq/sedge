---
name: sedge-apps
description: Make and change sedge's apps and dashboards. An app is a small interface sedge builds for the user (a to-do or Kanban board, a form, a table, a chart of a value, a status tile) as one HTML page with ui-sdk's web components, shown in the desktop app as a page in a tab or as a tile on dashboards, live from its records and sources (a signal's events, MCP tools polled on a schedule, what sedge sent, workflow runs). It's also a signal (the user's changes start workflows) and a channel (sedge and workflows write into it). Use whenever the user asks for an app, a board, a widget, a tile, a dashboard, a form, or "a page that shows…", or to put something on a dashboard, or when a workflow needs a step the user (or agents) work through in an app.
---

# Sedge's apps

An app is three things you save with `save_app` (the user approves it):

- **A name**: lowercase letters, digits and dashes (`todo`, `open-prs`).
- **An entry**: what it is, what it reads, what it may do (below).
- **A page**: HTML that the desktop app shows in a web view, with ui-sdk's web components already loaded and the `sedge` object to reach everything else.

Its **records** (the cards of a board, the rows of a table) live in sedge, not in the page: the page reads and writes them through `sedge`, and so can you (`app_records`, `post_to_app`) and workflows (the App step).

Every app can be shown two ways, and the page should look right in both:

- **page**: a tab of its own (listed under Apps in the sidebar unless `sidebar: false`);
- **tile**: on dashboards, as many as the user wants. A dashboard is a grid of square cells 24 columns wide (each about 50 points on a usual window), so a tile can be any size: half the width is `w: 12`, a third `w: 8`, a small number `w: 4, h: 3`, a tall list `h: 12`. `size: { w, h }` is the tile it starts as (default 8 × 6); the user drags and resizes it from there.

A **dashboard** is only a layout of apps: `save_dashboard` with `{ title, tiles: [{ app, x, y, w, h }] }` on that 24-column grid. An app can be on several. "Make me a dashboard of X, Y and Z" is three apps (often `sidebar: false`) and one dashboard. Always read the current dashboard with `apps` first and keep its tiles.

## Steps

1. **Find out what it needs.** What does the user want to see and do? Where does the data come from: records the user and sedge add, a signal, an MCP tool, workflow runs, named values? If the data comes from a service sedge can't reach yet, set that up first: `add_mcp_server` (an npm package runs with sedge's own Bun, no node needed), or a signal (`signals`, `find_packages`, `connect`). Find an MCP tool's name and arguments with `mcp_servers` and `tool_search`, and try it once before you build on it.
2. **Read what's there** with `apps` (and `app <name>` to change one): keep what works, change what was asked.
3. **Write the entry and the page** as below. Start from the closest app in the [gallery](#gallery) (read its `page.html` and `app.json` with your file tool) or an example at the end of this skill, and make it the user's: their data, their words, their look.
4. **Save** with `save_app` (and for a tile, then `save_dashboard`): never by writing files, which is refused. If you don't have `save_app`, load it with `tool_search`. It asks the user; the app exists only once it says it was made. Then say in a line what it shows and where to find it.
5. **Check it** when the user has the desktop app open: `app_page` with `op: "snapshot"` lists the controls the page rendered. An empty snapshot, or an error the user reports, means the page failed: read it again with `app`, fix it, save again.

## The entry

```json
{
    "title": "To do",
    "description": "What's left, by status",
    "sidebar": true,
    "size": { "w": 12, "h": 8 },
    "sources": [
        {
            "id": "prs",
            "kind": "mcp",
            "server": "github",
            "tool": "list_pull_requests",
            "arguments": "{\"state\":\"open\"}",
            "every": "5m"
        }
    ],
    "signal": { "wake": false },
    "allow": { "ask": true, "workflows": ["triage"], "tools": ["github/merge_pull_request"] },
    "theme": "sedge"
}
```

- **sources**: what the page reads, each with an `id`. The daemon keeps each current and pushes it to the page as it changes.
    - `{ id, kind: "mcp", server, tool, arguments?, every }`: an MCP tool asked `every` (`30s`, `5m`, `1h`; not under 10 s) while the app is open somewhere. Its value is the tool's answer, parsed when it's JSON.
    - `{ id, kind: "signal", signal, keep? }`: a signal's latest events (newest first), live.
    - `{ id, kind: "outbox", thread?, keep? }`: what sedge sent the user.
    - `{ id, kind: "inbox", source?, keep? }`: what came in.
    - `{ id, kind: "runs", workflow?, keep? }`: workflow runs with their steps.
    - `{ id, kind: "state", names? }`: named values.
    - `{ id, kind: "records", app }`: another app's records.
- **signal**: present, the user's changes on the page are events of the signal `app:<name>`. A workflow whose Start has `"signal": "app:<name>"` takes them; otherwise `wake: true` wakes `agent` (sedge by default) with them. Leave it out when nobody needs to hear.
- **allow**: what the page may ask beyond its own records and sources: `ask` (ask sedge a question, answered as text), `workflows` it may start, MCP `tools` it may call (`server/tool`). Ask for only what the page uses; the user sees all of it before saying yes.
- **theme**: `"sedge"` (default) or `"own"` (below).
- **sidebar**: `false` for an app that only lives on dashboards.
- **icon** and **color**: always give one emoji that stands for it (`"🎹"`, `"📊"`, `"♟️"`) and a `#rrggbb` for its tile on the Apps page, so it's easy to find among many. Dashboards take them too.

## The page

Write the page's body: markup, a `<style>`, and a `<script type="module">`. (A whole document works too; its head and body are used.)

- **Load what you need from the web.** A library from a CDN at a fixed version (`<script src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js">`, `import … from "https://esm.sh/chess.js@1.0.0"`), its styles and fonts, WebAssembly, a worker, `fetch` of public data: the page reaches anything. A worker from another site starts from a `blob:` of its code (`new Worker(URL.createObjectURL(new Blob([await (await fetch(url)).text()])))`), since workers must be the page's own. Show a clear message when something can't load (the computer is offline). The user's own data still comes through `sedge`: records, sources, tools.
- **ui-sdk's elements are all there.** Write the tags (`<ui-select>`, `<ui-dialog>`, `<ui-menu>`…) and don't import them. The helpers that would be imports are on `window.ui`: `ui.definePrimitive`, `ui.createParts`, every behavior (`ui.createSelection`, `ui.createReorder`, `ui.createViewport`, `ui.createResize`, `ui.bindDrag`…), `ui.createAgent`, and by area `ui.number` (`stepFromKey`, `stepBy`, `scrubTo`, `formatNumber`…: arrow keys, Page Up/Down and Home/End on a custom control in one call), `ui.gesture` (`solveSpring`, `createVelocityTracker`, `rubberBand`: motion that feels physical), `ui.color` and `ui.date`.
- **The platform is yours.** Canvas, SVG, CSS animation, Web Audio and WebAssembly all work. Sound starts silent: create the `AudioContext` (or `resume()` it) inside the first `pointerdown` or `keydown` handler, since WebKit keeps it suspended until a gesture, and check `state === 'running'` before you say it plays. A popover or menu opens at what opened it: use ui-sdk's `<ui-popover>` or `<ui-menu>` with that button as its trigger (they place, flip and keep it on screen), never a panel at a fixed spot. A knob turns like hardware: the value follows the drag's right and up movement together (`value += (dx - dy) * step`, so right or up raises it and turns it clockwise, left or down lowers it; never the angle around its centre), and the up and right arrows raise it, its pointer going from about 7 o'clock at the minimum to 5 o'clock at the maximum (270 degrees, 0 at the top). `crypto.randomUUID()` and `crypto.getRandomValues()` work; `crypto.subtle` doesn't (a page isn't a secure context), and `localStorage` is forgotten when the page reloads: keep what lasts in records. Several screens route in the page: `#/posts/7` links, `location.hash`, `history.pushState`, with back and forward working (listen for `hashchange` or `popstate`). Typeset maths with KaTeX from a CDN, or MathML (`<math>`, drawn natively). A chess engine runs in the page (Stockfish's web build in a worker); something that needs the computer itself runs as an MCP server (`add_mcp_server`) that the page calls through `sedge.tool`.
- **ui-sdk's docs** are the ui-sdk skill's `docs/` folder: `docs/components.md` is every web component in one file (composition, attributes, events); read the component's own page for more, and the ui-sdk skill for how to build one it doesn't ship. Don't hand-roll a listbox, menu, dialog, tabs or select: ui-sdk has them.
- **Name every control** (`aria-label`, or the component's label part): people with screen readers and sedge (through `app_page`) find controls by name. Put `data-agent-confirm="what it does"` on anything that deletes, sends, pays or can't be undone.

### `sedge`

```js
await sedge.ready; // the first records and sources have arrived
sedge.state; // { records: [{ id, ...data, createdAt, updatedAt }], sources: { <id>: { value, at, error? } } }
sedge.on('change', (state) => render(state)); // every time records or sources change
sedge.view; // 'page' or 'tile'; sedge.on('view', ({ view, size }) => …)
sedge.theme; // 'light' or 'dark'; sedge.on('theme', …)
sedge.app; // { name, title }

await sedge.put({ title: 'Buy milk', status: 'todo' }); // a new record; returns it with its id
await sedge.put({ status: 'done' }, { id, merge: true }); // change one, keeping its other fields
await sedge.remove(id);
await sedge.refresh('prs'); // ask an MCP source now
await sedge.emit('Asked for a review', { pr: 12 }); // an event of app:<name> (needs `signal`)
await sedge.ask('Summarise these cards'); // needs allow.ask; resolves with sedge's answer
await sedge.run('triage', 'text for the run'); // needs allow.workflows
await sedge.tool('github/merge_pull_request', { number: 12 }); // needs allow.tools
await sedge.confirm('Delete all done cards?'); // the user answers yes (true) or no
sedge.open(); // from a tile: open the app in its own tab
```

Every call can fail (a refused permission, a tool's error): catch it and show it on the page.

**Records** are yours to shape, with these conventions so the rest of sedge understands them: `title` (what it is, in a line), `status` (`todo`, `doing`, `done`; a workflow waiting on records goes on once each one's `status` is `done` or `failed`), and whatever else the page needs (`due`, `owner`, `notes`). Render from `sedge.state` on every `change` (the records may change from elsewhere at any time): never keep a copy that goes stale.

### Looks

- With `theme: "sedge"`, the page is already in sedge's look, light and dark, and ui-sdk's components follow it. Use the tokens for your own parts: colors `--sedge-bg`, `--sedge-raised` (cards), `--sedge-sunken` (wells, inputs), `--sedge-fg`, `--sedge-fg2` (secondary), `--sedge-fg3` (hints), `--sedge-border`, `--sedge-hover`, `--sedge-selected`, `--sedge-accent` (sedge's green: primary actions, focus, the one thing that matters), `--sedge-accent-dim`, `--sedge-on-accent`, `--sedge-danger`, `--sedge-warning`; type `--sedge-font`, `--sedge-mono`, sizes `--sedge-text-meta` (11px), `--sedge-text-ui` (12.5px), `--sedge-text-body` (13.5px), `--sedge-text-title` (15px); corners `--sedge-radius-xs|sm|md|lg` (3, 6, 10, 14px: marks inside something, controls, cards and notices, panels; half the height for something fully round), spacing `--sedge-space-1…6` (4, 8, 12, 16, 24, 32px). Never hard-code a color: the tokens change with light and dark.
- Sedge's look is quiet: neutral greys, one accent, compact type, 1px borders, no gradients or shadows on flat surfaces, no emoji as icons (inline SVG strokes). Dense like a desktop app, not a landing page.
- With `theme: "own"` (when the user asks for a look of their own, or a brand's), style everything yourself, starting from ui-sdk's `--ui-*` tokens on `:root`. Still follow light and dark: `:root[data-theme="dark"]` and `[data-theme="light"]`.
- **Tiles**: `:root[data-view="tile"]` is set on a dashboard. A tile is small: show the one number, the short list, the chart; leave out headers the tile already has (its title is above it), and keep secondary controls for the page. `sedge.open()` from a "More" link opens the full app. Make it fit `sedge.size` without scrolling where you can.

## Workflows and apps

- **Into an app**: an App step `{ type: "app", app, action: "add", record: "{\"title\": \"{{event.text}}\", \"status\": \"todo\"}" }` puts a record in (through the outbox; the page shows it).
- **Wait on an app**: `action: "wait"` puts its records in with `status: "todo"` (and `workflow`, `run`, `step` fields) and the run waits until each is `done` (or `failed`). With `agent`, each record goes to that agent and its answer marks it done (`result`); without, the user works them in the app. The step's output is the records, for the next steps' `{{…}}`. A form for the user is this: one record with the questions, a page that shows the run's records as a form and puts the answers in with `status: "done"`.
- **From an app**: with `signal`, every change to its records is an event, whoever made it: the user on the page, you (`post_to_app`, from a chat or a channel such as Telegram), or a workflow (`text`: "changed "Login bug" (by sedge, from telegram)", `details`: `{ app, change: "added"|"changed"|"removed", record, before?, by }`). `by` says who: `{ kind: "page" }`, `{ kind: "sedge", agent, from }` or `{ kind: "workflow", workflow, run }`. Start a workflow from `app:<name>` and filter on what changed (`details.change`, `details.record.status`), not on `by`, so a card moved for the user starts the same work as one they dragged. A workflow that keeps changing the record that started it is stopped after a few rounds.
- **Labels change, values stay.** Workflows and other apps filter on stored values (`status: "doing"`), not on what the page shows. To rename a column or a state ("Doing" to "In progress"), change the label in the page and keep the value; if the value really must change, change every workflow that filters on it (`workflows`, `save_workflow`) and the records that have it, in the same turn.

## Checklist

- Renders from `sedge.state` and on `change`; no copy of records kept elsewhere.
- Every control named; destructive ones marked `data-agent-confirm`.
- Light and dark both readable (tokens, never hard-coded colors).
- Looks right as a tile and as a page.
- Libraries from the web at fixed versions, with a message when they can't load; ui-sdk tags not re-implemented.
- Errors from `sedge` calls shown on the page, not swallowed.
- The entry asks for only what the page uses.

## Make it remarkable

People ask sedge for an app because they want something better than a form. Aim for what a good product team would ship:

- **Pick the right object.** A week is a calendar of blocks you drag, not a table of times. A beat is a grid of pads, a mix is a row of knobs, an edit is a timeline, a status is a gauge. Ask what the thing _is_, and draw that.
- **Make it direct.** Drag to move, drag an edge to resize, scrub to seek, turn a knob; and the same with the keyboard (`ui.number.stepFromKey`). Every change lands in records at once, so sedge and workflows see it.
- **Drag the thing itself.** Follow the pointer with `pointerdown`, `setPointerCapture` and `pointermove` (or `ui.bindDrag`), and move the card, the piece or the block under it, lifted with a shadow, while its old place shows it's gone. Never HTML's `draggable`: it drags a faded snapshot of the whole element, its background and labels included, and leaves the original where it was. On a board, drag like lichess: the piece alone, full size and opaque, centred under the pointer from the first move; its square tinted and empty; dots on the squares it may go to; the square under it outlined; a drop elsewhere sends it back, and a click on the piece then on a square still works.
- **Give it a point of view.** One idea in large type (the hours booked, the tasks done, the current frame), the rest quiet. Mono labels in small caps, hairline borders, hatching for "away" or "unknown", one accent for the thing that matters. With `theme: "own"`, go further: a cockpit's glow, a drum machine's lit pads, in light and dark.
- **Let it move.** Needles on a spring, cards that arrive, a shimmer while sedge answers, a playhead that runs. Keep it purposeful and honour `prefers-reduced-motion`.
- **Use sedge.** A sheet whose cells sedge fills (`sedge.ask`), a board of what sedge is doing (an `inbox` source), a beat sedge writes into records. The app is sedge's surface, not a static page.

## Gallery

Complete apps to start from, each a folder beside this file: `gallery/<name>/app.json` (what it is, its entry and sample records) and `gallery/<name>/page.html`. Read the closest one before you write, and borrow freely: layout, controls, motion, how it renders from `sedge.state`.

- **`cockpit`**: an instrument cluster of sedge itself. SVG gauges with needles on a spring, warning lamps, an LCD ticker; reads `inbox`, `outbox` and `runs`. Its own look. Start here for gauges, meters, a status display, anything "dashboard-y".
- **`week`**: a week planner. Blocks you drag across days and stretch from their bottom edge, snapping to quarter hours; arrow keys; hatched time away; the hours booked in large type. Start here for calendars, schedules, rosters, bookings.
- **`sheet`**: a spreadsheet sedge fills in. Cells you select (Shift for a range, arrows to move), edit on Enter, and a Fill that asks sedge row by row (`sedge.ask`) while the cells shimmer. Start here for tables, triage, enrichment, anything sedge should complete.
- **`timeline`**: an editing timeline. Tracks, clips you drag, waveforms drawn on canvas, a playhead you scrub or play, a preview of what's under it. Start here for timelines, roadmaps, Gantt charts, media.
- **`beats`**: a drum machine. Web Audio voices synthesized in the page, 16-step pads, a tempo knob (drag and arrow keys), swing on a `ui-slider`, a playhead. Its own look. Start here for instruments, mixers, knobs, anything playful and tactile.
- **`canvas`**: shapes on a canvas. Select, drag, resize from the corner, a layers `ui-listbox`, fills (solid, outline, hatched), opacity on a `ui-slider`, typed position. Start here for whiteboards, diagrams, mood boards, floor plans.
- **`agents`**: a live board of what sedge is doing, from the `inbox` source: queued, running (with a running bar), done, failed, and the count in large type. Start here for live status, queues, pipelines.

## Examples

### A Kanban board

Entry: `{ "title": "To do", "signal": {}, "size": { "w": 16, "h": 10 } }`

```html
<style>
    .board {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: var(--sedge-space-3);
        padding: var(--sedge-space-4);
        height: 100%;
    }
    :root[data-view='tile'] .board {
        padding: var(--sedge-space-2);
        gap: var(--sedge-space-2);
    }
    .column {
        display: flex;
        flex-direction: column;
        gap: var(--sedge-space-2);
        min-height: 0;
    }
    .column h2 {
        margin: 0;
        font-size: var(--sedge-text-meta);
        font-weight: 600;
        color: var(--sedge-fg2);
        text-transform: uppercase;
        letter-spacing: 0.04em;
    }
    .cards {
        display: flex;
        flex-direction: column;
        gap: var(--sedge-space-2);
        overflow: auto;
        flex: 1;
        border-radius: var(--sedge-radius-md);
    }
    .cards.over {
        background: var(--sedge-accent-dim);
    }
    .card {
        display: flex;
        align-items: start;
        gap: var(--sedge-space-2);
        padding: var(--sedge-space-2) var(--sedge-space-3);
        background: var(--sedge-raised);
        border: 1px solid var(--sedge-border);
        border-radius: var(--sedge-radius-sm);
        cursor: grab;
        touch-action: none;
    }
    .card.lifted {
        position: fixed;
        z-index: 10;
        margin: 0;
        cursor: grabbing;
        box-shadow: var(--sedge-shadow);
        rotate: 1.5deg;
    }
    .slot {
        border: 1px dashed var(--sedge-border);
        border-radius: var(--sedge-radius-sm);
    }
    .card p {
        margin: 0;
        flex: 1;
        font-size: var(--sedge-text-ui);
    }
    .add {
        display: flex;
        gap: var(--sedge-space-2);
    }
    .add ui-input {
        flex: 1;
    }
    .error {
        color: var(--sedge-danger);
        font-size: var(--sedge-text-meta);
    }
    :root[data-view='tile'] .add {
        display: none;
    }
</style>
<div class="board" id="board"></div>
<p class="error" id="error" hidden></p>
<script type="module">
    const COLUMNS = [
        ['todo', 'To do'],
        ['doing', 'Doing'],
        ['done', 'Done'],
    ];
    const board = document.getElementById('board');
    const error = document.getElementById('error');
    const fail = (e) => {
        error.hidden = false;
        error.textContent = e.message;
    };
    const esc = (s) =>
        String(s ?? '').replace(
            /[&<>"]/g,
            (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
        );
    const move = (id, status) => sedge.put({ status }, { id, merge: true }).catch(fail);

    function render({ records }) {
        board.innerHTML = COLUMNS.map(
            ([status, label]) => `
      <section class="column" aria-label="${label}">
        <h2>${label} · ${records.filter((r) => (r.status ?? 'todo') === status).length}</h2>
        ${status === 'todo' ? `<form class="add"><ui-input><input name="title" aria-label="New card" placeholder="Add a card"></ui-input><ui-button><button type="submit">Add</button></ui-button></form>` : ''}
        <div class="cards" data-status="${status}">
          ${records
              .filter((r) => (r.status ?? 'todo') === status)
              .map(
                  (r) => `
            <article class="card" data-id="${r.id}">
              <p>${esc(r.title)}</p>
              <ui-menu>
                <ui-menu-trigger><button aria-label="Card actions for ${esc(r.title)}">⋯</button></ui-menu-trigger>
                <ui-menu-content>
                  ${COLUMNS.filter(([s]) => s !== status)
                      .map(([s, l]) => `<ui-menu-item value="${s}">Move to ${l}</ui-menu-item>`)
                      .join('')}
                  <ui-menu-item value="delete" destructive data-agent-confirm="Deletes this card">Delete</ui-menu-item>
                </ui-menu-content>
              </ui-menu>
            </article>`,
              )
              .join('')}
        </div>
      </section>`,
        ).join('');

        board.querySelector('.add')?.addEventListener('submit', (event) => {
            event.preventDefault();
            const input = event.target.querySelector('input');
            const title = input.value.trim();
            if (title) sedge.put({ title, status: 'todo' }).catch(fail);
            input.value = '';
        });
        for (const menu of board.querySelectorAll('ui-menu')) {
            const id = menu.closest('.card').dataset.id;
            menu.addEventListener('action', (event) => {
                const value = event.detail.value;
                if (value === 'delete') sedge.remove(id).catch(fail);
                else move(id, value);
            });
        }
        for (const card of board.querySelectorAll('.card'))
            card.addEventListener('pointerdown', (down) => drag(down, card));
    }

    // The card itself follows the pointer, lifted above the board, with a dashed slot where it was;
    // the column under the pointer lights up, and the card lands there when it's let go.
    function drag(down, card) {
        if (down.button !== 0 || down.target.closest('button, ui-menu')) return;
        const from = card.closest('.cards');
        const box = card.getBoundingClientRect();
        let slot = null;
        let over = null;
        card.setPointerCapture(down.pointerId);
        const columnAt = (x, y) =>
            [...board.querySelectorAll('.column')]
                .find((c) => {
                    const r = c.getBoundingClientRect();
                    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
                })
                ?.querySelector('.cards');
        const follow = (e) => {
            const dx = e.clientX - down.clientX;
            const dy = e.clientY - down.clientY;
            if (!slot) {
                if (Math.hypot(dx, dy) < 4) return; // a press that barely moves is still a click
                slot = document.createElement('div');
                slot.className = 'slot';
                slot.style.height = `${box.height}px`;
                card.before(slot);
                card.classList.add('lifted');
                card.style.width = `${box.width}px`;
                card.style.left = `${box.left}px`;
                card.style.top = `${box.top}px`;
            }
            card.style.translate = `${dx}px ${dy}px`;
            const column = columnAt(e.clientX, e.clientY);
            if (column !== over) {
                over?.classList.remove('over');
                over = column;
                over?.classList.add('over');
            }
        };
        const drop = (e) => {
            card.removeEventListener('pointermove', follow);
            card.removeEventListener('pointerup', drop);
            card.removeEventListener('pointercancel', drop);
            over?.classList.remove('over');
            if (!slot) return;
            slot.remove();
            card.classList.remove('lifted');
            card.style.cssText = '';
            if (e.type === 'pointerup' && over && over !== from)
                move(card.dataset.id, over.dataset.status);
        };
        card.addEventListener('pointermove', follow);
        card.addEventListener('pointerup', drop);
        card.addEventListener('pointercancel', drop);
    }

    sedge.on('change', render);
    render(await sedge.ready);
</script>
```

### A tile from an MCP tool

Entry: `{ "title": "Open PRs", "sidebar": false, "size": { "w": 4, "h": 3 }, "sources": [{ "id": "prs", "kind": "mcp", "server": "github", "tool": "list_pull_requests", "arguments": "{\"owner\":\"acme\",\"repo\":\"web\",\"state\":\"open\"}", "every": "5m" }] }`

```html
<style>
    .tile {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        height: 100%;
        padding: var(--sedge-space-3);
    }
    .count {
        font-size: 32px;
        font-weight: 600;
        letter-spacing: -0.02em;
    }
    .meta {
        font-size: var(--sedge-text-meta);
        color: var(--sedge-fg3);
    }
    .stale {
        color: var(--sedge-warning);
    }
    ul {
        margin: 0;
        padding: 0;
        list-style: none;
        font-size: var(--sedge-text-ui);
    }
    :root[data-view='tile'] ul {
        display: none;
    }
</style>
<div class="tile">
    <div>
        <div class="count" id="count">…</div>
        <div class="meta">open pull requests</div>
    </div>
    <ul id="list"></ul>
    <div class="meta" id="when"></div>
</div>
<script type="module">
    const ago = (t) => {
        const m = Math.round((Date.now() - t) / 60000);
        return m < 1 ? 'just now' : `${m} min ago`;
    };
    function render({ sources }) {
        const prs = sources.prs;
        const list = Array.isArray(prs?.value) ? prs.value : (prs?.value?.items ?? []);
        document.getElementById('count').textContent = prs?.at ? String(list.length) : '…';
        document.getElementById('list').innerHTML = list
            .slice(0, 8)
            .map((p) => `<li>#${p.number} ${String(p.title).replace(/</g, '&lt;')}</li>`)
            .join('');
        const when = document.getElementById('when');
        when.textContent = prs?.error
            ? `Couldn't refresh: ${prs.error}`
            : prs?.at
              ? `Updated ${ago(prs.at)}`
              : 'Loading…';
        when.classList.toggle('stale', Boolean(prs?.error));
    }
    sedge.on('change', render);
    render(await sedge.ready);
</script>
```

### A form a workflow waits on

The workflow's App step: `{ "type": "app", "app": "approvals-form", "action": "wait", "record": "{\"title\": \"Release {{event.details.version}}?\", \"question\": \"Ship it, and to whom?\"}" }`. The page shows the records still `todo` as forms; answering puts the answers in and marks it `done`, and the run goes on with them.

```html
<style>
    form {
        display: grid;
        gap: var(--sedge-space-3);
        padding: var(--sedge-space-4);
        max-width: 520px;
    }
    h2 {
        margin: 0;
        font-size: var(--sedge-text-title);
    }
    .empty {
        padding: var(--sedge-space-4);
        color: var(--sedge-fg3);
    }
</style>
<div id="forms"></div>
<script type="module">
    const esc = (s) =>
        String(s ?? '').replace(
            /[&<>"]/g,
            (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
        );
    function render({ records }) {
        const open = records.filter((r) => r.status !== 'done');
        document.getElementById('forms').innerHTML = open.length
            ? open
                  .map(
                      (r) => `
      <form data-id="${r.id}">
        <h2>${esc(r.title)}</h2>
        <ui-field><ui-field-label>${esc(r.question ?? 'Your answer')}</ui-field-label><ui-input><input name="answer" required></ui-input></ui-field>
        <ui-segmented-control name="decision" default-value="yes" aria-label="Decision">
          <ui-segmented-control-indicator></ui-segmented-control-indicator>
          <ui-segmented-control-item value="yes">Yes</ui-segmented-control-item>
          <ui-segmented-control-item value="no">No</ui-segmented-control-item>
        </ui-segmented-control>
        <ui-button><button type="submit" data-variant="solid">Send</button></ui-button>
      </form>`,
                  )
                  .join('')
            : '<p class="empty">Nothing to answer.</p>';
        for (const form of document.querySelectorAll('form'))
            form.addEventListener('submit', (event) => {
                event.preventDefault();
                const data = Object.fromEntries(new FormData(form));
                sedge.put({ ...data, status: 'done' }, { id: form.dataset.id, merge: true });
            });
    }
    sedge.on('change', render);
    render(await sedge.ready);
</script>
```
