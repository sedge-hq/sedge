---
title: Logs and runs
description: See what sedge did, how long it took, and what went wrong, on your machine only.
---

sedge keeps these records locally. It has no telemetry exporter. The requests that produce
these records can involve your model provider or the services you connect. See [Privacy](./privacy.md).

## Inbox and Outbox

Open **Inbox** in the desktop sidebar, or use `sedge dash inbox`. Alerts from signals and
workflows appear beside the tasks sent to your agents. An alert by itself uses no model.

Open **Outbox** or run `sedge dash outbox` to check delivery. **Saved in Inbox** (`local` in
the terminal) means there was no messaging channel to contact. Connecting one later won’t
forward those alerts. If a configured channel fails, sedge retries delivery. You can read
the alert in **Inbox** while it tries.

## Runs

Every run is recorded when it ends (events [triage](./channels-and-signals.md#filtering-throttling-and-triage)
skipped never started one; they show in the inbox as skipped):

- which agent ran, and what woke it (a Telegram message, a signal, a timer);
- how long it took, and whether it worked; if not, why;
- each tool call, with how long it took and whether it failed;
- the tokens it used, how many of them the provider read from its prompt cache (cheaper, and
  shown as a share: "82% from cache"), and their cost at the model's listed price, when it lists
  one (see [Limits and costs](./limits.md)).

`sedge dash runs` (or `/sedge runs` in the TUI) lists them, newest first. Select one for its tool
calls on a timeline.

![sedge dash: runs, with the tool calls of the selected one](./screenshots/dash-runs.svg)

## Logs

Everything the daemon logs is kept: its own lines, and whatever pi, MCP servers, channels and
signals print. `sedge dash logs` shows them, newest first; `l` steps through levels (all, info,
warn, error).

When a cheap model's answer can't be read (the judge in auto mode, triage, a workflow's Decide
node), sedge takes the safe side (it asks you, wakes the agent, or decides `unsure`) and logs a
warning naming the model. If that keeps happening, pick another `triageModel` or `judgeModel`.

![sedge dash: the log, at warn and above](./screenshots/dash-logs.svg)

## Numbers

The dashboard's header counts, since the daemon started:

- runs, and how many failed;
- how long runs take on average, and the slowest;

and what the agents used today: tokens and their cost, against your
[daily limits](./limits.md) when you set them.

These are Effect metrics, kept in memory. The daemon also counts tool calls, events by source, and
deliveries.

## Where it's kept

| File                        | What                                              |
| --------------------------- | ------------------------------------------------- |
| `~/.sedge/logs/runs.jsonl`  | One line per finished run.                        |
| `~/.sedge/logs/sedge.jsonl` | One line per log line, with its level and source. |
| `~/.sedge/logs/daemon.log`  | The daemon's plain output, as before.             |

Each moves aside past 10 MB, keeping one previous file. They're plain JSON lines: read them with
`jq`, or delete them whenever you like.
