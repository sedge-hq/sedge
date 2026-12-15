---
title: Apps and dashboards
description: Ask sedge for a board, a form or a tile, and it builds one you can use, on dashboards you lay out.
---

Ask sedge for an interface and it builds one: "a to-do board for what my emails ask of me", "a tile
with my open pull requests, refreshed every 5 minutes", "a form for the release checklist". Each
is an **app**: a small page with its own data, shown in the [desktop app](./desktop.md). Put apps
side by side on **dashboards**, as many as you like.

Apps are part of sedge, not just pictures of it. What you change in one can start a
[workflow](./workflows.md) or wake an agent, and sedge and workflows can write into one, so an app
can be where a workflow hands you work and waits until it's done.

## Make one

Say what you want, in any chat or in **Ask sedge** beside an app or a dashboard. To start from
something sedge has made well (a Cover Flow, a chord pad, a floor plan, a race car console…, or a
dashboard: a money cockpit, a trip planner, mission control for your agents…), pick it under
**New app** or **New dashboard** on the Apps page or in the **+** beside Pinned, in ⌘K, or with
`/sedge starters` in the terminal: its prompt goes in a new chat's box to change before you send it. Sedge works out
where the data comes from, sets up what's missing (it can install a package, connect a signal or
[add an MCP server](./mcp-and-skills.md#add-mcp-servers)) and builds the page. In **Ask first**
or **Auto** you review what the app reads, what it may do and whether changes become events.
**Run freely** saves the app or dashboard without an approval prompt. Build errors go back to
sedge with the file and line so it can fix them.

If you're starting from scratch, look through the examples on **Apps**. Pick an app or dashboard
to open an editable draft. Nothing runs until you send it.

![The Apps gallery with examples you can adapt, including a habit tracker and a weekly planner](./screenshots/desktop-gallery.png)

Once it's saved and open beside the chat, sedge looks at it the way you would: at the width it has,
then as if it were 700 and 400 points wide. Anything past the edge, text cut off, labels that spill outside a button, a title out of line with its menu, blocks that
overlap or sit a few points off one line, text too small to read, a script error or an empty page
goes back to the chat, and sedge fixes it and saves again (at most twice in a row; after that it's
yours to judge). You can ask for the same look any time ("check the spending app's layout"):
it's `app_page` with `check`. When a page is still opening, sedge waits for its first data before
checking or reading it. Clicks and typing only run on a page that’s already ready.

Keep the tab open to return to the same page, including unsent form entries, scroll position
and navigation history. Switching tabs pauses the data feed. When you come back, the page
gets any updates. Moving from beside a chat to a full app tab keeps the same view.
A dashboard tile keeps its own view. A page can use `sedge.on('visibility', visible => …)`
to pause animations or polling while hidden. Background views cannot start bridge calls.
Closing the tab, reloading the page, replacing its HTML or quitting starts a new view.
Save important data in records.

In the desktop app, an app sedge makes in a chat opens beside the chat as soon as it's saved, and
the chat shows a card for it: **Open** shows it beside the chat again, the other button opens it in
a tab of its own. The button with the app's name at the top of the chat shows or hides it from
anywhere in a long chat; when the chat has made or asked about several apps, it lists them to pick
from. It stays live there, so each change sedge saves shows as it's made. Dashboards and
workflows a chat saves get a card too, which opens them in their own tab. In the terminal you get a
line naming what was saved; open it from the desktop app.

To change an app, open it and use **Ask sedge** on the right ("add a due date to the cards",
"make it denser"), or ask in any chat. Ask sedge carries on from the last conversation that worked
on the app (one asked there, or the chat that made it); the button at its top lists the others and
starts a new one. If a page shows an error, **Ask sedge to fix it** puts the
error in the box for you. Drag the panel's left edge to make it wider or narrower; it keeps its
width. What you ask there is a chat like any other: it's in your chat history, and opening it from
there opens it as a chat, with the app beside it (a dashboard or a workflow gets a card at the top
that opens it). Any chat can work on any app, so an app made
in one chat, or in a [project](./desktop.md#what-it-does), can be changed from another.

Apps can go a long way past lists and forms: instruments that make sound, practice rooms that keep
your scores, boards you drag on. The [app gallery](./app-gallery.md) shows some, with the prompts
that made them.

Apps are on the **Apps** page (in the row of places at the top of the sidebar), and the ones you pin
are under **Pinned** in the sidebar; each opens in a tab of its own. Right-click one (or a
dashboard) to rename it in place, put it on a dashboard, ask sedge about it, reload it or remove it.

![A release board in Open and the Today in the garden tile in Pinned](./screenshots/desktop-app.png)

## What an app is

Each app is a small React app that sedge writes and builds: [shadcn/ui](https://ui.shadcn.com)'s
components on [ui-sdk](https://ui-sdk.dev), Tailwind, TanStack Router and Table, Recharts and
lucide icons, plus sedge's own parts for what every data page needs (a header, stats in a row that
divides evenly, cards side by side, a table with filters, search and sorting, "Updated 3 min. ago").
Sedge writes only the app's own files; everything else is there already, the same for every app,
which is why apps come out tidy and aligned whichever model writes them. It's built with Bun (which
sedge is) when it's saved, in about a tenth of a second; the parts it's built from (the app SDK) are
installed into sedge's home the first time, which needs the internet once. A small tile or an app
from before can also be a single page of HTML. Either way it's in sedge's look (light and dark) or a
look of its own when you ask for one. In sedge's look, as in a Mac app, you can select what's there to read or copy (text, code, fields) but not buttons, labels or tables. It runs in a web view that can load anything from
the web (a library from a CDN, fonts, a chess engine built for the web) but can't navigate away,
and it reaches sedge only through a bridge, for what you allowed when it was made. The card you
approve names the hosts a page loads code from. A page can send what it shows anywhere it can
reach, so say no to one that loads from somewhere you don't trust.

- **Records**: its own data, kept by sedge (the cards of a board, the rows of a table). You change
  them on the page; sedge changes them with `post_to_app`, workflows with the App step.
- **Sources**: what it reads, kept current while it's open: a signal's latest events, what sedge
  sent you, what came in, workflow runs, named values, another app's records, or an MCP tool asked
  as often as it says (every 30 seconds, every hour…; never more than every 10 seconds).
- **A signal**: when it says so, every change to its records is an event of the signal
  `app:<name>`: a workflow can start from it, or it wakes an agent. "When I move a card to Doing,
  ask sedge to draft it" works this way, and it doesn't matter who moved the card: you dragging
  it, sedge asked on Telegram or in a chat, or another workflow. Each event says who (`by` in its
  details: `page`, `sedge` with what it came from, or `workflow`), for a workflow to read or show.
  A workflow that keeps changing the records it starts from is stopped after five starts in a
  minute.
- **What it may do**: ask sedge a question, start workflows, call MCP tools, each by name. You
  see all of it before it's made in Ask first and Auto.

Records the page and sedge both use have a `title` and a `status` (`todo`, `doing`, `done`); a
workflow waiting on an app goes on once each of its records is `done`.

## Finding them

Each app and dashboard has an emoji and a colour of its own. Sedge picks them; **Icon and colour**
in its menu takes any emoji (search them by name; the ones you used lately come first) and any
colour (a few to start from, or the colour area, the hue, a hex or the eyedropper). Projects take
the same.
**Apps**, in the row of places at the top of the sidebar, opens the Apps page: every dashboard and
app as a card, the ones that only live on dashboards after them, and a search field (with nothing
there yet, the starters). Pinned ones are also under **Pinned** in the sidebar, and the sidebar's
Filter finds other standalone apps. Right-click a card for the same menu as in the sidebar. An open app or
dashboard has ‹ at the top to go back to the Apps page.

## Dashboards

A dashboard is a page of apps: your apps laid out as tiles. It has no data of its own; each tile is
an app, so one app can be on several dashboards. Make one with **New** on the Apps page
(**New dashboard**), then **Add tile** (one of your apps, or ask sedge for a new one), or ask sedge
for the whole thing ("a dashboard of my CI, my open PRs and today's calendar"). If you'd rather have
one page that lays everything out its own way, ask for an app instead ("a dashboard page of my CI
and my PRs"): an app can read several sources.

The grid is made of square cells, 48 columns wide (about 25 points each). Dashboards made when it was 24 columns wide are moved onto it once, every tile doubled, so they look as they did. Drag a tile by its top to move it and by its
corner to resize it; the others make room, and the grid shows where it will land. A tile's menu
opens it in a tab, refreshes it, sets how often it asks for new data, or takes it off the
dashboard (the app stays). An app can be on several dashboards: change it once and every tile
changes. Open a tile in its own tab and it appears under **Open**. Pin it from the tab or the
Apps page to keep it under **Pinned** even when the tab closes. Unpinned tiles stay on their
dashboards and in Apps.

In a narrow window, tiles stack so each app can use the full width. Your saved layout stays the
same. Widen the window to see the grid again, or use **More › Arrange tiles** when there is room
to edit the grid. Choose **Stack tiles** to return to the reading view.

![A kitchen garden dashboard with greenhouse temperature, soil moisture, the monthly harvest and a checklist](./screenshots/desktop-dashboard.png)

Each tile is the app itself, live, drawn smaller: a board shows its columns, a tile of a number
shows the number. **Open in a tab** shows the whole app.

**Background** in a dashboard's menu sets what's behind its tiles: plain, a colour (sage, sky,
sand, rose, violet, slate), a gradient (dawn, dusk, aurora, ocean), your own (**Custom**: a
solid colour, or a linear, radial or conic gradient of two to four colours, with its direction or
its centre; pick each colour, type its hex or take it from anywhere on screen with the eyedropper), a picture of yours,
and a pattern over it (the grid's own cells, dots or lines). sedge's colours and gradients have a
light and a dark version; yours are the same in both, with the pattern drawn to show on them. Sedge can
set the fill and the pattern when you ask; the picture is yours to choose, and sedge changing the
dashboard keeps it.

## Its bar

The toolbar at the top of an app's tab includes the following controls. When space is tight,
open **More** to find **Sources** and **History**.

- **Updated 3 min. ago**: when anything it shows last changed (a record, a source, its page).
- **Sources**: where its data comes from. Its records, and each source: what it is (an MCP tool, a
  signal, workflow runs…), how it stays current (asked every 5 minutes while it's open, or live as
  events come in), when it last did or why it couldn't, and what it holds now. An MCP source has a
  button to ask it now. To read something else, or on another schedule, or when a signal fires, ask
  sedge.
- **History**: every version sedge saved, newest first, with who saved it (sedge, another agent, or
  you going back) and when. **Go back** makes an older version the current one again; its records
  stay as they are, and what it was stays in the history. The last 50 versions are kept.
- **Point** (the pointer in a dashed box): click a part of the page to ask about it. See
  [Point at a part](#point-at-a-part).
- **Ask sedge**, and **More**: put it on a dashboard, its icon and colour, **Export** (its records as
  CSV or JSON, or a copy of the page as HTML that opens in any browser with what it showed, and
  changes nothing), and remove it. Exports go to your Downloads folder.

## Point at a part

To ask about one part of an app ("make this chart taller", "why is this empty?"), click **Point** in
its bar, or in the bar of an app open beside a chat. The part under the pointer is outlined with what
it is (`chart "Spending by month"`, `stat "Picked with changes"`); **↑** widens it to the part around
it and **↓** goes back. Click to pick it: Ask sedge opens with the part above your message (beside a
chat, it goes in the chat's box), and it keeps a dashed outline until you send. Shift-click picks
more than one, and **Esc** stops pointing.

Sedge gets what you pointed at with your message: what it is and where, its text, its classes and the
start of its HTML, enough to find it in the app's files. Your message shows the parts as chips.

## Keeping current

What an app shows updates as it changes, without reloading: its records, a signal's new events,
an MCP tool's latest answer, a workflow's runs. When sedge (or a workflow, or you) saves the app, the
open page loads again with the new code, in its tab and on every dashboard. The reload button in an
app's or a dashboard's header starts the page (or every tile) again from scratch and asks its MCP
sources now.

## Sedge using your apps

Sedge reads and uses an app you have open the way you do: through
[ui-sdk's agent bridge](https://ui-sdk.dev/docs/agents), which lists every control by name, its
state and what it can do (`app_page`). That's quicker and cheaper than looking at the screen, and
whatever needs a person (a button marked as deleting something, say) asks you first. When the
app isn't open, sedge works with its records instead (`app_records`, `post_to_app`).

## In the terminal

Apps and dashboards are drawn by the desktop app; a terminal can't show them. In the TUI, `apps`
lists them, and everything else (making, changing, writing into them, workflows that use them)
works the same.

## Where they live

An app's entry is in `config.json` under [`apps`](./configuration.md), its files in
`apps/<name>/src` and its built page in `apps/<name>.html` in sedge's home, its versions in
`apps/.history/<name>`, and its records in sedge's database. The app SDK is installed in
`app-sdk/` there. Dashboards are under `dashboards`. Agents'
file tools can't write into the apps folder: apps are made through `save_app`, following your [setup permissions](./security.md#setting-sedge-up).
