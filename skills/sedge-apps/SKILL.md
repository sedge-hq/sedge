---
name: sedge-apps
description: Make and change sedge's apps and dashboards. An app is a small interface sedge builds for the user (a dashboard of numbers and charts, a to-do or Kanban board, a form, a table, a status tile) as a React app with shadcn/ui, Tailwind and sedge's own parts, shown in the desktop app as a page in a tab or as a tile on dashboards, live from its records and sources (a signal's events, MCP tools polled on a schedule, what sedge sent, workflow runs). It's also a signal (the user's changes start workflows) and a channel (sedge and workflows write into it). Use whenever the user asks for an app, a board, a widget, a tile, a dashboard, a form, or "a page that shows…", or to put something on a dashboard, or when a workflow needs a step the user (or agents) work through in an app.
---

# Sedge's apps

An app is three things you save with `save_app` (sedge handles permissions):

- **A name**: lowercase letters, digits and dashes (`todo`, `open-prs`).
- **An entry**: what it is, what it reads, what it may do (below).
- **Its files**: a small React app, `app.tsx` and whatever it imports, that sedge builds with everything it needs already there: React 19, shadcn/ui (every component, on ui-sdk), Tailwind v4, TanStack Router and Table, Recharts, lucide icons, and sedge's parts and hooks. You write only the app.

Its **records** (the cards of a board, the rows of a table) live in sedge, not in the app: the app reads and writes them through sedge's hooks, and so can you (`app_records`, `post_to_app`) and workflows (the App step).

Every app can be shown two ways, and it should look right in both:

- **page**: a tab of its own, listed under Open or Pinned in the sidebar;
- **tile**: on dashboards, as many as the user wants. A dashboard is a grid of square cells 48 columns wide (each about 25 points on a usual window), so a tile can be any size: half the width is `w: 24`, a third `w: 16`, a small number `w: 8, h: 6`, a tall list `h: 24`. `size: { w, h }` is the tile it starts as (default 16 × 12); the user drags and resizes it from there.

A **dashboard** is only a layout of apps: `save_dashboard` with `{ title, tiles: [{ app, x, y, w, h }] }` on that 48-column grid. An app can be on several. "Make me a dashboard of X, Y and Z" is three apps (often `sidebar: false`) and one dashboard, or one app with all three when they belong together. Always read the current dashboard with `apps` first and keep its tiles.

## Steps

1. **Find out what it needs.** What does the user want to see and do? Where does the data come from: records the user and sedge add, a signal, an MCP tool, workflow runs, named values? If the data comes from a service sedge can't reach yet, set that up first: `add_mcp_server` (an npm package runs with sedge's own Bun, no node needed), or a signal (`signals`, `find_packages`, `connect`). Find an MCP tool's name and arguments with `mcp_servers` and `tool_search`, and try it once before you build on it.
2. **Read what's there** with `apps` (and `app <name>` to change one: it gives every file): keep what works, change what was asked.
3. **Read the shadcn skill** (`shadcn`, shipped with sedge) for how its components compose, and its `rules/ui-sdk.md`: every component is installed; there is no CLI to run.
4. **Write the entry and the files** as below. Start from the closest app in the [gallery](#gallery) (`releases` for any data page or dashboard) and make it the user's: their data, their words.
5. **Save** with `save_app`, giving `files` (every file, every time: one left out is gone): never by writing files, which is refused. sedge builds it first: if it doesn't build, you get the errors (file, line and column) and the user isn't asked; fix them and save again. Do not ask for confirmation in chat. Wait for the tool to report that the app was saved. Say in a line what it shows and where to find it.
6. **Check it** when the user has the desktop app open: `app_page` with `op: "snapshot"` lists what the page rendered. An empty snapshot, or an error the user reports, means it failed: read it again with `app`, fix it, save again.

When a message starts with `[Pointing at …]`, the user clicked those parts of the app's page: each comes with what it is, where, its text, its classes and the start of its HTML. Find each in the files (search for its text and classes), change what they ask about it, and keep the rest as it is.

## The entry

```json
{
    "title": "To do",
    "description": "What's left, by status",
    "sidebar": true,
    "size": { "w": 24, "h": 16 },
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
- **allow**: what the page may ask beyond its own records and sources: `ask` (ask sedge a question, answered as text), `workflows` it may start, MCP `tools` it may call (`server/tool`). Request only what the page uses.
- **theme**: `"sedge"` (default: sedge's look, light and dark) or `"own"` when the user asks for a look of their own or a brand's: then give the app a `theme.css` that sets shadcn's variables (`--background`, `--primary`, `--chart-1`… on `:root` and `.dark`), imported from `app.tsx`, and still follow light and dark.
- **sidebar**: `false` for a dashboard tile. Opening it in a tab or pinning it still gives it a sidebar row.
- **icon** and **color**: always give one emoji that stands for it (`"🎹"`, `"📊"`, `"♟️"`) and a `#rrggbb` for its tile on the Apps page, so it's easy to find among many. Dashboards take them too.

## The app

`app.tsx` exports the app's component as its default. Other files sit beside it (`parts/chart.tsx`, `lib/sum.ts`) and are imported as `@app/parts/chart`. Everything else comes from sedge:

```tsx
import { useRecords, useSedge, useSource, useView, ago } from '@/sedge';
import {
    Page,
    PageHeader,
    StatGrid,
    Stat,
    CardGrid,
    DataTable,
    Updated,
    type ColumnDef,
} from '@/components/sedge';
import {
    Card,
    CardHeader,
    CardTitle,
    CardDescription,
    CardAction,
    CardContent,
} from '@/components/ui/card';
import {
    ChartContainer,
    ChartTooltip,
    ChartTooltipContent,
    type ChartConfig,
} from '@/components/ui/chart';
import {
    Bar,
    BarChart,
    Line,
    LineChart,
    Area,
    AreaChart,
    CartesianGrid,
    XAxis,
    YAxis,
} from 'recharts';
import { createAppRouter, RouterProvider } from '@/sedge/router';
import { createRootRoute, createRoute, Link, Outlet } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
```

### sedge's hooks

```tsx
const { records, sources, ready, put, remove, refresh, emit, ask, run, tool, confirm, open } =
    useSedge();
const cards = useRecords<{ title: string; status: string }>(); // each with id, createdAt, updatedAt
const prs = useSource<PullRequest[]>('prs'); // { value, at, error, loading, refresh() }
const { tile, view, size } = useView(); // tile: on a dashboard

await put({ title: 'Buy milk', status: 'todo' }); // a new record; resolves with it, id and all
await put({ status: 'done' }, { id, merge: true }); // change one, keeping its other fields
await remove(id);
await refresh('prs'); // ask an MCP source now
await emit('Asked for a review', { pr: 12 }); // an event of app:<name> (needs `signal`)
await ask('Summarise these cards'); // needs allow.ask; resolves with sedge's answer
await run('triage', 'text for the run'); // needs allow.workflows
await tool('github/merge_pull_request', { number: 12 }); // needs allow.tools
await confirm('Delete all done cards?'); // the user answers yes (true) or no
open(); // from a tile: open the app in its own tab
```

Every call can fail (a refused permission, a tool's error): catch it and show it with shadcn's `Alert`, never swallow it. Render from the hooks: they change whenever records or sources do, from anywhere; never keep a copy that goes stale.

**Records** are yours to shape, with these conventions so the rest of sedge understands them: `title` (what it is, in a line), `status` (`todo`, `doing`, `done`; a workflow waiting on records goes on once each one's `status` is `done` or `failed`), and whatever else the app needs (`due`, `owner`, `notes`).

### sedge's parts

What every data page needs, already aligned, in shadcn's style. Use them before writing layout of your own:

- `<Page>`: the page's frame: width, gutters, rhythm; tight on a tile. Always the outermost element.
- `<PageHeader title description>`: the title and one line on what it shows; its children (filters, `<Updated>`, a button) sit on the right. Hidden on a tile, which has its title above it.
- `<StatGrid>` of `<Stat label value change? good? note?>`: the numbers that matter, in a row that divides evenly (never 3 + 1). `change="+12%"` is green going the good way (`good="down"` for errors and costs).
- `<CardGrid columns={2 | 3}>`: cards side by side on a wide page, stacked on a narrow one; they end together.
- `<DataTable rows columns filters search sort pageSize numbered empty onRowClick>`: sortable headings, a select per filtered column, search, "N shown", pages. Columns are TanStack Table's `ColumnDef`s (`accessorKey`, `header`, `cell`); `meta: { align: 'right' }` for numbers (tabular, right-aligned), `meta: { nowrap: true }` for dates and ids.
- `<Updated source="prs" />` (or `at={ms}`): "Updated 3 min. ago", kept current; for a source, its error, and a click refreshes it.

Text selects as in a Mac app: paragraphs, list items, code and fields can be selected, while controls, labels and tables can't (a drag across a table would light each cell's box). Add `select-text` to anything else people will want to copy (an id, an address).

### Charts

shadcn's `ChartContainer` with Recharts inside, its colours from a `ChartConfig` (`color: 'var(--chart-1)'` … `--chart-5`), its height set with a class (`className="aspect-auto h-56 w-full"`). Named things get horizontal bars (`layout="vertical"`, the names on the `YAxis`); time gets a line, an area or columns with dates on the `XAxis` (`tickFormatter` to a short date, `minTickGap` so labels never collide). Counts take `allowDecimals={false}`. One series in the accent, others quiet; a tooltip (`ChartTooltip` with `content={<ChartTooltipContent />}`; without it Recharts draws its own, which sedge only restyles); a legend only with two or more series. The card's title states the finding when there is one ("Most waiting work is Ana's").

### Screens

One screen is one component. Several (a list and a detail) use TanStack Router, its place kept in the page's `#`:

```tsx
const root = createRootRoute({ component: () => <Outlet /> });
const list = createRoute({ getParentRoute: () => root, path: '/', component: List });
const item = createRoute({ getParentRoute: () => root, path: '/items/$id', component: Item });
const router = createAppRouter(root.addChildren([list, item]));
export default function App() {
    return <RouterProvider router={router} />;
}
```

### Layout and looks

- **The app is in sedge's look, light and dark**: neutral greys, one green accent, the system font. Use shadcn's semantic classes (`bg-card`, `text-muted-foreground`, `border`), never raw colours (`bg-blue-500`, `#hex`) or `dark:` overrides: the theme switches them. Follow the shadcn skill's rules: `className` for layout, `gap` not `space-*`, full Card composition, `Badge` for statuses, `Empty` for nothing-yet, `Skeleton` while loading, icons from lucide with no sizing classes inside components.
- **The finding first.** The page opens with its title, the numbers that matter, and the main chart or list, complete, in the first screen. Reference tables go below.
- **Exact alignment.** One left edge and one width system: `Page` and the grids give it; don't add margins or fixed widths around them. Side-by-side cards end together. A row of stats divides evenly. In a task row, center the text block and its menu button vertically, including when the title wraps.
- **Nothing sideways.** It must work at 400px wide, beside a chat at about 700, and on a wide window: tables scroll inside their card, long words wrap, grids stack. Use the page's container sizes (`@xl/page:`, `@3xl/page:`) rather than the window's (`md:`), since a page can be narrow in a wide window.
- **Tiles.** On a dashboard (`useView().tile`) show the one number, the short list, the chart; `PageHeader` hides itself and filters stay on the page. Make it fit the tile without scrolling where you can, and put a "More" link that calls `open()`.
- **Words.** Sentence case, short labels in the user's words; no emoji as icons, no tracked capitals, no "Dashboard" as a title.
- **Name every control** (`aria-label` where it has no visible label): people with screen readers and sedge (through `app_page`) find controls by name. Put `data-agent-confirm="what it does"` on anything that deletes, sends, pays or can't be undone.
- **Not here**: `fetch` of the user's data (it comes through the hooks), `localStorage` (forgotten on reload: keep what lasts in records), new packages (only what's listed is there), `crypto.subtle` (a page isn't a secure context; `crypto.randomUUID()` works).

### A page of HTML

For a very small tile, or an app made before sedge built React apps, `save_app` also takes `html` instead of `files`: a page's body with ui-sdk's web components, sedge's page blocks (`<sedge-page>`, `<sedge-stats>`, `<sedge-stat>`, `<sedge-card>`, `<sedge-table>`, `<sedge-bars>`, `<sedge-chart>`, `<sedge-updated>`) and the `window.sedge` object (`sedge.ready`, `sedge.state`, `sedge.on('change', …)`, `sedge.put`, …). Prefer files for anything new. The older gallery entries and the examples at the end are pages of HTML: borrow their ideas, write them as React.

## Workflows and apps

- **Into an app**: an App step `{ type: "app", app, action: "add", record: "{\"title\": \"{{event.text}}\", \"status\": \"todo\"}" }` puts a record in (through the outbox; the page shows it).
- **Wait on an app**: `action: "wait"` puts its records in with `status: "todo"` (and `workflow`, `run`, `step` fields) and the run waits until each is `done` (or `failed`). With `agent`, each record goes to that agent and its answer marks it done (`result`); without, the user works them in the app. The step's output is the records, for the next steps' `{{…}}`. A form for the user is this: one record with the questions, a page that shows the run's records as a form and puts the answers in with `status: "done"`.
- **From an app**: with `signal`, every change to its records is an event, whoever made it: the user on the page, you (`post_to_app`, from a chat or a channel such as Telegram), or a workflow (`text`: "changed "Login bug" (by sedge, from telegram)", `details`: `{ app, change: "added"|"changed"|"removed", record, before?, by }`). `by` says who: `{ kind: "page" }`, `{ kind: "sedge", agent, from }` or `{ kind: "workflow", workflow, run }`. Start a workflow from `app:<name>` and filter on what changed (`details.change`, `details.record.status`), not on `by`, so a card moved for the user starts the same work as one they dragged. A workflow that keeps changing the record that started it is stopped after a few rounds.
- **Labels change, values stay.** Workflows and other apps filter on stored values (`status: "doing"`), not on what the page shows. To rename a column or a state ("Doing" to "In progress"), change the label in the page and keep the value; if the value really must change, change every workflow that filters on it (`workflows`, `save_workflow`) and the records that have it, in the same turn.

## Checklist

- `app.tsx` default-exports the app; everything it needs is imported from `@/…`, `@app/…` or the packages listed above.
- It renders from sedge's hooks; no copy of records kept elsewhere.
- `Page` outermost; `PageHeader`, `StatGrid`, `CardGrid`, `DataTable` where they fit, rather than layout of its own.
- Every control named; destructive ones marked `data-agent-confirm`.
- Semantic colours only; light and dark both read.
- Looks right as a tile and as a page, at 400px and wide. Reserve icon sizes for icon-only buttons. Let text buttons, including their longest state (such as “Done · Undo”), keep their natural width. Wrap the action row before a label can run into its neighbor. Check both states.
- Errors from sedge's calls shown, not swallowed.
- The entry asks for only what the app uses.

## Make it remarkable

People ask sedge for an app because they want something better than a form. Aim for what a good product team would ship:

- **Pick the right object.** A week is a calendar of blocks you drag, not a table of times. A beat is a grid of pads, a mix is a row of knobs, an edit is a timeline, a status is a gauge. Ask what the thing _is_, and draw that.
- **Make it direct.** Drag to move, drag an edge to resize, scrub to seek, turn a knob; and the same with the keyboard (`ui.number.stepFromKey`). Every change lands in records at once, so sedge and workflows see it.
- **Drag the thing itself.** Follow the pointer with `pointerdown`, `setPointerCapture` and `pointermove` (or `ui.bindDrag`), and move the card, the piece or the block under it, lifted with a shadow, while its old place shows it's gone. Never HTML's `draggable`: it drags a faded snapshot of the whole element, its background and labels included, and leaves the original where it was. On a board, drag like lichess: the piece alone, full size and opaque, centred under the pointer from the first move; its square tinted and empty; dots on the squares it may go to; the square under it outlined; a drop elsewhere sends it back, and a click on the piece then on a square still works.
- **Give it a point of view.** One idea in large type (the hours booked, the tasks done, the current frame), the rest quiet. Mono labels in small caps, hairline borders, hatching for "away" or "unknown", one accent for the thing that matters. With `theme: "own"`, go further: a cockpit's glow, a drum machine's lit pads, in light and dark.
- **Let it move.** Needles on a spring, cards that arrive, a shimmer while sedge answers, a playhead that runs. Keep it purposeful and honour `prefers-reduced-motion`.
- **Use sedge.** A sheet whose cells sedge fills (`ask`), a board of what sedge is doing (an `inbox` source), a beat sedge writes into records. The app is sedge's surface, not a static page.

## Gallery

Complete apps to start from, each a folder beside this file with `gallery/<name>/app.json` (what it is, its entry and sample records) and either `src/` (a React app) or `page.html` (an older page of HTML: borrow its ideas, write it as React). Read the closest one before you write, and borrow freely.

- **`releases`** (React): what's on main but not shipped. A header with Updated, four stats, two charts side by side, a table with filters, search and sorting. Start here for any data page or dashboard: numbers, charts, tables, lists.

- **`cockpit`**: an instrument cluster of sedge itself. SVG gauges with needles on a spring, warning lamps, an LCD ticker; reads `inbox`, `outbox` and `runs`. Its own look. Start here for gauges, meters, a status display, anything "dashboard-y".
- **`week`**: a week planner. Blocks you drag across days and stretch from their bottom edge, snapping to quarter hours; arrow keys; hatched time away; the hours booked in large type. Start here for calendars, schedules, rosters, bookings.
- **`sheet`**: a spreadsheet sedge fills in. Cells you select (Shift for a range, arrows to move), edit on Enter, and a Fill that asks sedge row by row (`sedge.ask`) while the cells shimmer. Start here for tables, triage, enrichment, anything sedge should complete.
- **`timeline`**: an editing timeline. Tracks, clips you drag, waveforms drawn on canvas, a playhead you scrub or play, a preview of what's under it. Start here for timelines, roadmaps, Gantt charts, media.
- **`beats`**: a drum machine. Web Audio voices synthesized in the page, 16-step pads, a tempo knob (drag and arrow keys), swing on a `ui-slider`, a playhead. Its own look. Start here for instruments, mixers, knobs, anything playful and tactile.
- **`canvas`**: shapes on a canvas. Select, drag, resize from the corner, a layers `ui-listbox`, fills (solid, outline, hatched), opacity on a `ui-slider`, typed position. Start here for whiteboards, diagrams, mood boards, floor plans.
- **`agents`**: a live board of what sedge is doing, from the `inbox` source: queued, running (with a running bar), done, failed, and the count in large type. Start here for live status, queues, pipelines.

## Examples

These are pages of HTML, from before apps were React: read them for how an app behaves (dragging a card, a form a workflow waits on, a tile from a source) and write that as React with the parts above.

### A Kanban board

Entry: `{ "title": "To do", "signal": {}, "size": { "w": 32, "h": 20 } }`

```html
<style>
    body {
        container-type: inline-size;
    }
    .board {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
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
        border-radius: var(--sedge-radius-sm);
    }
    .cards.over {
        background: var(--sedge-accent-dim);
    }
    .card {
        display: flex;
        flex: none;
        align-items: center;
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
        flex: none;
        border: 1px dashed var(--sedge-border);
        border-radius: var(--sedge-radius-sm);
    }
    .card p {
        margin: 0;
        flex: 1;
        min-width: 0;
        overflow-wrap: anywhere;
        font-size: var(--sedge-text-ui);
    }
    .add {
        display: flex;
        gap: var(--sedge-space-2);
    }
    .add ui-input {
        flex: 1;
        min-width: 0;
    }
    @container (max-width: 600px) {
        .board {
            grid-template-columns: 1fr;
            height: auto;
        }
        .cards {
            flex: auto;
            min-height: 40px;
        }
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

Entry: `{ "title": "Open PRs", "sidebar": false, "size": { "w": 8, "h": 6 }, "sources": [{ "id": "prs", "kind": "mcp", "server": "github", "tool": "list_pull_requests", "arguments": "{\"owner\":\"acme\",\"repo\":\"web\",\"state\":\"open\"}", "every": "5m" }] }`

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
