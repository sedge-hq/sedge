---
title: Workflows
description: Draw what happens to an event, step by step, and sedge runs it.
---

A signal on its own wakes an agent with your instruction. A **workflow** lets you say what happens
in between, step by step: let only some events through, have a model decide, ask an agent, call a
tool, ask you yes or no, tell you, wait. Each step's outputs are wires to the next steps, so a
path can branch, skip steps, or meet another.

```
new-issues' events
  Only crashes: Filter: matching crash
    Ask me: A crash was reported: {{event.text}}. Tell the team?
      yes → Tell me: Told the team about {{event.text}}
      no → Tell me: Kept it to myself.
```

## Draw one

![A workflow sorts garden notes into tasks and harvest records, and asks for help when unsure](./screenshots/desktop-workflows.png)

In the desktop app, **Workflows** in the sidebar shows them all as tiles, each with its emoji,
colour and title, and how its last run went (or that it's off, needs fixing, or has questions
waiting for you). Search finds one by its title or what it's for; ⌘K finds them too. Right-click a
tile (or **More** on an open workflow) to open, pin, rename, change its icon and colour, run it
now or test it, turn it off or on, export, archive or delete it. Pinned ones come first. Open one to draw it; ‹ goes back to
all of them, and its title and icon at the top change it there.

When you're new to workflows, choose an example on the Workflows page or use
`/sedge starters` in the terminal. The example opens as an editable message.

In a narrow window, the canvas gets the full width. Select a step to edit it, then choose
**Canvas** to return to the same spot. **Runs** and **Ask sedge** open beside **Step**.
In a wider window you can see the canvas and the settings side by side.

- **New workflow** asks for a name and what starts it: a signal, or a schedule.
- **Add step**, or right-click empty space › Add step here, adds a step. Drag a step by its
  header to move it; drag the dot of one of its outputs onto another step to wire them, or let go
  on empty space to choose a step to add there, already wired. If you drop near the edge, the
  canvas moves just enough to show the new step. The dot on a step's left edge is
  its input: it fills in once a wire leads to it, and dragging from it onto another step wires that
  step into it (from the output dot you drop on, or the step's first unwired output), which is the
  easy way to loop a Repeat's `again` back. Drag empty
  space or scroll to move around. Pinch or hold ⌘/Ctrl and scroll to zoom.
  **Fit** centers the workflow in the available space and keeps the steps where you put them.
  Right-click empty space and choose **Tidy up** to arrange the steps in columns with room for
  every answer. Right-click a step to edit, duplicate, unwire or remove it.
- Hover over the summary on a step to see the full details, including the record an app step adds.
  Select a step to change it on the right (**Step**): what it's set to, its name, its model where
  it has one, and the wires it has. A step's pickers list what you have and end with a way to
  get more: a Start's signals end with **Connect a signal**, a Tool's MCP servers with **Add an MCP
  server** (Connectors, where you also sign in to one), a Tell me's channels with **Connect a
  channel**, and an Agent step's agents with **New agent**. A Tool step then lists that server's
  tools; an **Action** step lists what its channel or signal can do, and a field for each thing
  the action takes (a Slack channel and the message), each taking `{{…}}`. Every list to pick from takes typing to search, ↑ ↓ and Return. Text a step takes has
  **Insert value**, which lists what it can use there: the event, the step before, each earlier
  step's output by name, and your named values.
- **Save** checks it first and says what's wrong, if anything. **On** turns it off and on; off,
  no new runs start. **Fully automatic** has a model answer every Ask me for you.
- **Run now** starts a run as its schedule would. **Test run** starts one with an event you write
  (its text, and its fields as JSON), as its signal would send one, to try a path before the real
  events come; its steps do what they do. **Write one** fills it in for you: a model writes an
  event that fits the workflow, shaped like its signal's latest events.
- **Runs** lists its runs. Pick one to light the steps it went through on the canvas, green where
  it went on, red where it stopped; a run waiting for you has Yes and No.
- **Ask sedge** is a chat beside the canvas: say what should happen ("when a CI run fails on main,
  ask me whether to page the team"), and sedge drafts or changes the workflow you have open. It
  saves immediately with Run freely, and asks first in Ask first or Auto. The canvas shows
  what it saved, and you can go on
  editing by hand. If you had changes of your own, you choose whose to keep. Its composer is a
  chat's: attach files or images, and pick its model, thinking and permissions (or `/model` and
  the other commands); while it works, the button stops it.
- **More** › Export writes the workflow to `<name>.sflow` in your Downloads folder, to send to
  anyone with sedge. **More** › Import opens one (or drop a `.sflow` file on the page) on the canvas, not
  saved: look at what it does, change what you need (a signal it names that you don't have), and
  Save. **More** › Remove workflow deletes it.
- On **Signals**, **Open as workflow** opens a signal's path (its triage or labels, then its
  agent) as a workflow to change and save.

In the terminal, ask sedge to make a workflow. Saving follows the same chat permissions. `/workflows` lists yours as outlines; `/workflows <name>` shows its
latest runs step by step. `export_workflow` and `import_workflow` write and read `.sflow` files. A
terminal can't draw the graph, so it shows outlines instead.

## From a package

Packages can ship workflows ([`defineWorkflow`](./kit.md#a-workflow)). Once installed
(`sedge install <package>`), New workflow in the app lists them under "Or one from a package": pick
one, answer what it asks, and it opens on the canvas to look over and Save. In the terminal,
sedge lists them (`workflow_templates`) and adds one (`add_workflow`) after showing you its
outline. A workflow added this way says which package it came from, and is yours to change.

## Steps

| Step     | What it does                                                                                                                                                            | Outputs                   |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| Start    | A signal's events start runs, or a run starts every `15m`, `1h`, `1d`.                                                                                                  | next                      |
| Filter   | Goes on only when the event matches: `match`, `ignore`, `when`, as a signal's.                                                                                          | next                      |
| If       | A condition (`when`), as a signal's.                                                                                                                                    | yes, no                   |
| Decide   | A model picks one of your answers to a question about the event.                                                                                                        | each answer, and `unsure` |
| Agent    | An agent does what you say, with the event, with its model or the step's.                                                                                               | next, failed              |
| Tool     | Calls a tool of one of your [MCP servers](./mcp-and-skills.md#mcp-servers).                                                                                             | next, failed              |
| Action   | A channel or signal does one of its actions: Slack posts in a channel, a mailbox sends an email, MQTT publishes.                                                        | next, failed              |
| Ask me   | Asks you yes or no on your channels (and in the app's runs), or a model does.                                                                                           | yes, no                   |
| Tell me  | Sends you a message: where sedge reaches you, or on the channel it names.                                                                                               | next                      |
| Wait     | Goes on after `30s`, `5m`, `2h`.                                                                                                                                        | next                      |
| Throttle | One run gets through per `10m`; the others stop here.                                                                                                                   | next                      |
| Repeat   | Goes back round: `again` wires back to the steps to repeat, up to `times` (1 to 100), with a pause `every` round if you like, stopping early `until` a condition holds. | again, done               |
| Remember | Sets a [named value](./channels-and-signals.md#named-values) (`state.<name>`).                                                                                          | next                      |
| App      | Puts records in an [app](./apps.md); or puts them in and waits until each is done.                                                                                      | next, failed              |

Text in a step can use what the run has so far: `{{event.text}}`, `{{event.details.status}}`,
`{{last}}` (the step before's output), `{{<step id>}}` (a step's output; `{{<step id>.field}}`
reads into a JSON one) and `{{state.mode}}`.

**App** puts records into one of your [apps](./apps.md) (a card on your board, a row in a
table), written as JSON with `{{…}}` filled in; an array puts in one each, and plain text is a
record with that title. With **Wait until done**, the run waits until every one of them has
`status: "done"`: you work them in the app, or, when the step names an agent, each goes to that
agent and its answer marks it done. The step's output is the records, for the steps after it. An
app is also a signal of its own (`app:<name>`) when it says so: a Start can take every change to
its records ("when a card moves to Doing"), whether you made it on the page or sedge or another
workflow did; `{{event.details.by}}` says who. Filter on what changed, not on who, and keep to the
values the records hold (`record.status = doing`), not what the page shows: a column renamed
"In progress" still stores `doing` unless you change both. When sedge changes an app, it's told
which workflows use it and what they filter on, so it fixes them in the same turn.

**Decide** uses the step's model, else the [judge](./security.md#ask-auto-or-yolo), else the cheap
model triage uses. A decision model (Jev, Microsoft Decision) answers fastest and says how sure it
is; under 60 % it's `unsure`. An **Agent** step can have a model of its own (a chat model); without
one it uses its agent's.

**Ask me** can be answered by a model instead of you (Answered by: A model, or the workflow's
**Fully automatic**): the step's model or the judge answers as you would, and when it isn't sure
the run asks you after all, so nothing goes ahead on a guess. The run's steps say which answered,
and why. Agent steps follow your [permission mode](./security.md#ask-auto-or-yolo): with auto or
YOLO, nothing in a fully automatic workflow waits for you.

## How runs go

- A signal that a workflow starts from hands it its events instead of waking its agent: after the
  signal's own `match`, `ignore`, `when`, `changes` and `throttle`. Its `debounce`, `batch`,
  `triage` and `reaction` are for when it wakes its agent; in a workflow, use Wait, Throttle and
  Decide.
- A run goes path by path: everything after one output, then the next. A wire that loops back is
  stopped after 1000 steps.
- Every step is kept as it happens, so a restart picks a run up where it was: one waiting for an
  agent, for you, or for a time goes on when that comes.
- **Agent** steps go to the agent's inbox like any event, with the same limits and permissions.
  Events from a signal are outside content, so those runs get the
  [stricter permissions](./channels-and-signals.md#permissions-for-what-signals-bring).
- **Tool** and **Action** steps do what you set up, without asking: choose ones you'd let run.
  Tell me is for you; an Action posts where others read it (a team's Slack channel).

## In config.json

Workflows are in `~/.sedge/config.json` under `workflows`, by name, as the app saves them:

```json
{
    "workflows": {
        "crash-alerts": {
            "title": "Crash alerts",
            "icon": "🚨",
            "color": "#f85149",
            "description": "Crashes ask me first.",
            "nodes": {
                "start": { "type": "start", "signal": "new-issues", "x": 40, "y": 80 },
                "crash": { "type": "filter", "match": "crash", "x": 330, "y": 80 },
                "ask": { "type": "approve", "question": "Tell the team about {{event.text}}?" },
                "tell": {
                    "type": "notify",
                    "text": "Told the team: {{event.text}}",
                    "channel": "telegram"
                }
            },
            "edges": [
                { "from": "start", "to": "crash" },
                { "from": "crash", "to": "ask" },
                { "from": "ask", "out": "yes", "to": "tell" }
            ]
        }
    }
}
```

`x` and `y` are where a step sits on the canvas; one without them is placed for you. `enabled:
false` turns a workflow off.
