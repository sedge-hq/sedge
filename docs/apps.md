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

Say what you want, in any chat or in **Ask sedge** beside an app or a dashboard. Sedge works out
where the data comes from, sets up what's missing (it can install a package, connect a signal or
[add an MCP server](./mcp-and-skills.md#add-mcp-servers)), builds the page and shows you what it
will make: what the app reads, what it may do, and whether your changes become events. It's made
when you say yes. A page that can't work (buttons with no script behind them, a call `sedge` doesn't
have, something loaded from the network) goes back to sedge with what's wrong before you're asked.

To change an app, open it and use **Ask sedge** on the right ("add a due date to the cards",
"make it denser"), or ask in any chat. If a page shows an error, **Ask sedge to fix it** puts the
error in the box for you. Drag the panel's left edge to make it wider or narrower; it keeps its
width.

Apps are listed under **Apps** in the sidebar; each opens in a tab of its own. Right-click one (or a
dashboard) to rename it in place, put it on a dashboard, ask sedge about it, reload it or remove it.

![An app in its tab: a release board with To do, Doing and Done, made by sedge](./screenshots/desktop-app.png)

## What an app is

Each app is a page built with [ui-sdk](https://ui-sdk.dev)'s components, in sedge's look (light and
dark) or a look of its own when you ask for one. It runs in a web view with no network: it reaches
sedge only through a bridge, for what you allowed when it was made.

- **Records**: its own data, kept by sedge (the cards of a board, the rows of a table). You change
  them on the page; sedge changes them with `post_to_app`, workflows with the App step.
- **Sources**: what it reads, kept current while it's open: a signal's latest events, what sedge
  sent you, what came in, workflow runs, named values, another app's records, or an MCP tool asked
  as often as it says (every 30 seconds, every hour…; never more than every 10 seconds).
- **A signal**: when it says so, your changes are events of the signal `app:<name>`: a workflow
  can start from it, or it wakes an agent. "When I move a card to Doing, ask sedge to draft it"
  works this way.
- **What it may do**: ask sedge a question, start workflows, call MCP tools, each by name. You
  see all of it before it's made.

Records the page and sedge both use have a `title` and a `status` (`todo`, `doing`, `done`); a
workflow waiting on an app goes on once each of its records is `done`.

## Dashboards

A dashboard is a page of apps: your apps laid out as tiles. It has no data of its own; each tile is
an app, so one app can be on several dashboards. Make one with **+** beside Apps in the sidebar
(**New dashboard**), then **Add tile** (one of your apps, or ask sedge for a new one), or ask sedge
for the whole thing ("a dashboard of my CI, my open PRs and today's calendar"). If you'd rather have
one page that lays everything out its own way, ask for an app instead ("a dashboard page of my CI
and my PRs"): an app can read several sources.

The grid is made of square cells, 24 columns wide (about 50 points each). Drag a tile by its top to move it and by its
corner to resize it; the others make room, and the grid shows where it will land. A tile's menu
opens it in a tab, refreshes it, sets how often it asks for new data, or takes it off the
dashboard (the app stays). An app can be on several dashboards: change it once and every tile
changes. Apps made only for dashboards stay out of the sidebar.

![A dashboard: the release board and a tile of the ci signal's latest failures, side by side](./screenshots/desktop-dashboard.png)

Each tile is the app itself, live, drawn smaller: a board shows its columns, a tile of a number
shows the number. **Open in a tab** shows the whole app.

**Background…** in a dashboard's menu sets what's behind its tiles: plain, a colour (sage, sky,
sand, rose, violet, slate), a gradient (dawn, dusk, aurora, ocean), your own (**Custom**: a
solid colour, or a linear, radial or conic gradient of two to four colours, with its direction or
its centre; pick each colour, type its hex or take it from anywhere on screen with the eyedropper), a picture of yours,
and a pattern over it (the grid's own cells, dots or lines). sedge's colours and gradients have a
light and a dark version; yours are the same in both, with the pattern drawn to show on them. Sedge can
set the fill and the pattern when you ask; the picture is yours to choose, and sedge changing the
dashboard keeps it.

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

An app's entry is in `config.json` under [`apps`](./configuration.md), its page in `apps/<name>.html`
in sedge's home, and its records in sedge's database. Dashboards are under `dashboards`. Agents'
file tools can't write into the apps folder: apps are made through `save_app`, which asks you.
