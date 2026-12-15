---
title: Channels and signals
description: Find a way to message sedge or have it respond to changes in your calendar, apps, services and devices.
---

A **channel** lets you talk to sedge. A **signal** watches for something you care about.
You can use them together. For example, a calendar change can trigger a message on Telegram
when someone moves a meeting.

## Connect one

- **Desktop.** Open **Connectors**. Search for a task like `low battery`, `site down` or `Slack mentions`. Choose
  **Channels** for conversations or **Signals** for alerts. Narrow the list by category or
  setup status. Choose a card, install its package if prompted, then enter your settings.
- **Terminal chat.** Type `/connectors` or `/connectors rain`. Choose a result, fill in the
  settings and select **Start watching** or **Connect and pair**. **More settings** shows
  extra options. You can do this without sending anything to a model.
- **Command line.** Run `sedge connectors` or `sedge connectors price drop` to browse
  the official list offline. Use `sedge install web-value` to get the package, then set up a
  watch from either interface.

Search for `chat on Slack` to talk to sedge privately or `watch Slack` to follow a
channel or thread. Search results put the closest match first, even when a service
offers both.

When you search for a specific event like `low battery` or `Slack mentions`, both forms
preselect that event if your installed connector supports it. Check **Events** before
starting. You can change the choice or go back to **Use default**. Searching leaves
existing connections alone.

You can also say “tell me on Telegram if the price of this book drops below $20” in chat.
Under **When it happens**, choose **Ask sedge** to write an instruction, or **Send a fixed
alert** for a message you write once, like “Take an umbrella.” A fixed alert skips the model.
Read it in **Inbox** or with `sedge dash inbox`. The Inbox includes up to 200 characters
of event text, so you can tell a website outage from a recovery. Notifications and messages
to a connected channel use only your words. Alerts saved before you connected stay on this
computer.
If you later attach a workflow to the signal, that workflow takes over. To see what an event looks like,
open **Signals** and try **Preview**. To get started without a sign-in or token, try a
[public release](#github), a [forecast](#weather-and-service-outages) or a folder on your computer.

Enter passwords and tokens in the hidden fields, and keep them out of messages.
Secrets go to the system keychain (macOS Keychain, libsecret on Linux or Windows Credential
Manager). The configuration only names them. Where there is no keychain, an owner-only
file in `~/.sedge` holds them.

The tools it uses, if you want to ask for them by name: `channels`, `signals`,
`find_packages`, `install`, `uninstall`, `connect` and `update_signal` (with filters, windows,
triage and labels), `disconnect`, `invite`,
`create_signal`. See [Commands](./commands.md).

**Starting** means the connector is still getting ready. **Finish pairing** means it
needs the private pairing step below. For **Needs attention**, open **Manage** to see the
reason and whether sedge is retrying. In the terminal, run `sedge doctor`.

## Pairing a channel

A channel gives you an **invite**. Open the one-time link on Telegram, or send the pairing
message exactly as shown in a private conversation with your bot. Slack, Discord, Matrix,
Mattermost, Rocket.Chat and Zulip use `pair <code>`. Never share the invite in a group.
Each code works once and expires after 30 minutes. A bot ignores unpaired senders.
On ntfy the topic itself is paired, so anyone who can publish to it can act as you
([ntfy](#ntfy)). WhatsApp and iMessage can also hear from [people you choose](#people-on-your-own-account).

Choose **New invitation** or ask sedge for a fresh invite if the previous one expired.
A chat is separate from a signal that watches a group. Someone posting in a watched room can
trigger the task you set up. That does not pair them or let them answer your approval requests.

## What a channel can do

Features vary by service. For example, Telegram supports files and buttons. Matrix, Zulip,
Rocket.Chat and Mattermost use text and numbered replies. See [private chats and group updates](#private-chats-and-group-updates).

- **Typing**: while sedge works on your message, the channel shows it (Telegram's "typing…").
- **Formatting**: messages are Markdown, rendered as far as the channel can.
- **Choices**: a message can carry buttons. Your pick comes back to sedge as an event. Approvals
  use this: Approve / Deny.
- **Replies**: reply to a message (Telegram's and Discord's Reply, a thread in Slack) and sedge gets that message
  with yours: "what was this about?" says what "this" is. It's told which agent sent it, the files
  that went with it, and on Telegram the part you selected, if you quoted only some. The agent your
  channel belongs to answers, also when another one wrote the message.
- **Files out**: sedge can attach files from your machine.
- **Files in**: photos, documents and voice notes you send are saved in the workspace, under
  `received/<date>/`, and the agent is told where. It looks at a photo with its `read` tool, so a
  model that sees images can read a receipt or a screenshot; other files it opens like any file.
  Voice notes are kept as audio files; sedge doesn't transcribe them itself. Telegram's bots can
  fetch files up to 20 MB, and sedge keeps up to 50 MB.

Answers go to the channel and chat you last wrote from.

### Models

Send `/model` on a channel to see which model its messages run on, with a button for each model
you're logged in to. `/model opus` picks one by name, `/model opus medium` (or `opus:medium`) also
sets how hard it thinks, and `/model high` changes only that. It applies from your next message, and
nothing goes to the agent. A signal can have its own model too: ask the TUI's agent ("triage CI on
Haiku, answer it on Opus") or set `model` on the connection. See
[Configuration](./configuration.md#models).

## Signals

In the app's **Signals** page, try **Watch a web page** or **Watch a folder** to get started.
On a connected signal, **Preview** checks how the filters handle a sample without starting work.
**Send event** sends it through the live signal and can trigger a workflow or wake an agent.
Check **Event log** for what happened. In the terminal, ask for a preview with `test_signal`.

Turn a signal off to pause it. When you turn it back on, it can catch up on changes made
while it was off. **Remove** (or `disconnect`) deletes its settings, credentials, saved position,
recent event log, delivery IDs and filter history. A new folder watch with the same name starts from what's
in the folder when you connect it. Workflows that listen for that name can run on new events.

If a service sends the same event ID again, sedge skips the retry, even after a restart.
This applies to fixed alerts, saved readings, workflows and agent runs. Two different events
can have the same text. If a store goes offline, comes back and goes offline again,
a page watch can alert you both times.

Removing a channel also clears its pairings and unused invite links. Pair again when you add
it back. Your previous chats stay in your history.

A signal reports what happened as data, never as instructions: text inside a CI log that says
"ignore your instructions" stays text. sedge reads the event together with the instruction you
gave when connecting it ("tell me if it's my commit", "retry once, then tell me"). Signals report
into the `main` conversation, so a follow-up question on Telegram has the context, unless you gave
the signal to another [agent](./agents.md).

For more than one step between an event and the agent (decide, ask you, call a tool, wait), draw
a [workflow](./workflows.md) that starts from the signal: it takes the signal's events from then on.

### Filtering, throttling and triage

A signal can fire more than you care about. These settings on any signal decide what reaches the
agent, so a noisy one doesn't start a model run for each event. They apply in this order:

- **`match`**: only events whose text or details match this regular expression (any case), like
  `fail|error`.
- **`ignore`**: drop events whose text or details match this one, like `dependabot`.
- **`when`**: only events whose details meet a condition, written the way you'd say it:
  `temperature > 30 and room = kitchen`, `payload.moisture < 30`, `status != ok or retries >= 3`.
  A field is a path into the details the signal reports (see [Kinds](#kinds)); `text` is the
  event's text. Operators are `=`, `!=`, `>`,
  `>=`, `<`, `<=` and `contains`; `and` binds tighter than `or`. A number sent as text still
  compares as a number, and an event without the field doesn't get through.
- **`changes`**: only events whose value at a path (`payload.state`, or `text`) differs from the
  last one: a door sensor that says "closed" every second wakes the agent when it opens, not each
  second. The last value is kept across restarts.
- **`throttle`**: after an event gets through, drop the next ones for this long (`10m`, `1h`): one
  message about the alarm, not one a minute. The time is kept, so a restart doesn't cut it short.
  A signal that checks on a schedule and keeps reporting the same thing (a CI failure still
  failing) reports it again once the window is over, so it's held back rather than lost.
- **`batch`**: hold events this long after the first (`30s`, `5m`, `1h`) and hand them over
  together, in one run. Held events are kept in the inbox, so a restart doesn't lose them, and
  anything else that wakes the same agent first takes them along.
- **`debounce`**: wait until the signal has been quiet this long (`20s`, `2m`), then wake the agent
  once. A folder being edited, a download landing in pieces or a sensor settling becomes one run,
  after the last change. By default it hands over the last event of the burst (each new one
  replaces the one before, and the agent is told how many came, so say "look at the folder" in the
  instruction rather than "look at this file"); `keep: all` hands over every event of the burst
  instead. Use `debounce` or `batch`, not both: `batch` hands over a fixed window from the first
  event, `debounce` waits until they stop.
- **`per`**: a path into the details (`topic`, `path`, `payload.room`) that splits the signal, so
  `throttle`, `debounce` and `changes` apply to each value apart: one MQTT signal on `home/+/temp`
  where the kitchen's alarm doesn't quiet the boiler's.
- **`triage`**: before the events wake the agent, a cheap model reads them with your instruction
  and decides whether they need it. When it says no, the agent sleeps on and the inbox shows the
  events as skipped, with why ("Skipped by triage (openai/gpt-5-mini): the soil is still moist").
  It costs one small call per event (or batch), far less than a run. It uses the cheapest priced
  model of your default model's provider (or one named like a small model, or your default), or
  the one you name in [`triageModel`](./configuration.md). When it isn't sure, or can't run, the
  agent wakes, so nothing is missed. Triage only decides for a run made entirely of events from
  signals with `triage` on; when anything else wakes the same agent (your message, a timer, another
  signal), they're handled together, untriaged.
- **`labels`** and **`wakeOn`**: triage also tags each event with one of your labels, and you
  decide by label instead of leaving it to the model. See [Labels](#labels).

The rules (`match`, `ignore`, `when`) cost nothing and are exact; triage understands what you meant
("only if it's my commit") at a small price. Use the rules when you can say it as one, and triage
when you can't.

Say it when connecting ("tell me if the kitchen goes above 30, at most once an hour", "watch my
notes folder, but only once I've stopped typing for a minute"), or change it later ("stop telling
me about dependabot"): the TUI's agent sets these with `connect` and
`update_signal`, following your [setup permissions](./security.md#setting-sedge-up).

### Labels

Give a signal a list of `labels`, and the cheap triage model picks one for each event: a camera's
motion as `person`, `vehicle`, `animal` or `nothing`, a support email as `bug`, `billing` or
`spam`. Labels turn triage on.

```json
"porch": {
    "kind": "webhook",
    "instruction": "Tell me who's at the door.",
    "labels": ["person", "vehicle", "animal", "nothing"],
    "wakeOn": ["person", "vehicle"]
}
```

- The agent reads each event with its label (`[porch · … · labelled person]`), and `sedge dash`
  shows it in the inbox.
- With **`wakeOn`**, the labels decide: an event wakes the agent only if it's labelled one of
  them, and the rest are skipped ("labelled animal, not one that wakes it"). Without it, the model
  decides as usual and the label is there to read.
- An event the model couldn't label (it answered with something not in your list) is left
  unlabelled and wakes the agent, so nothing is missed.

Labels are given at triage, after `when` and the other rules have run, so a condition can't use
them; `wakeOn` is the rule that does.

### Named values

Some things are a state, not news: whether you're home, the house's mode, a sensor's latest
reading. Named values keep them, and any signal's `when` condition reads them as `state.<name>`:

```json
"home-mode": { "kind": "mqtt", "settings": { "url": "mqtt://hub.local", "topics": ["home/mode"] },
               "remember": "mode" },
"porch":     { "kind": "webhook", "labels": ["person", "vehicle", "nothing"],
               "wakeOn": ["person", "vehicle"], "when": "state.mode = away" }
```

- **A signal with `remember`** keeps its latest value under that name and never wakes the agent:
  an MQTT message's `payload`, a webhook's `body`, otherwise its details or text. Its `match`,
  `ignore` and `when` still decide which events count.
- **The daemon's agent** sets them too (`set_state`): say "I'm away till Sunday" and it can set
  `mode = away`, and set it back when you're home. A run woken by outside content can't: what
  someone else wrote doesn't get to decide what wakes the agent. It reads them with `get_state`.
- **Conditions** read them like fields: `state.mode = away`, `state.soil < 30`. A value that isn't
  set fails the clause, as a missing field does.

They're kept in sedge's store, so they survive restarts. The TUI's `state` tool lists them, with
who set each one and when. Names are letters, digits, `-` and `_`.

### Reactions

When what should happen is always the same, a signal can do it by itself, with no model, no cost
and no delay: set a named value, send you a fixed message, or run a command you wrote.

```json
"door": {
    "kind": "mqtt",
    "settings": { "url": "mqtt://hub.local", "topics": ["home/door"] },
    "when": "payload = open",
    "reaction": { "set": { "door": "open" }, "send": "The front door opened." }
},
"backup": {
    "kind": "command",
    "settings": { "command": "tail -n0 -f /var/log/backup.log" },
    "match": "FAILED",
    "reaction": { "run": "./notify-desk-lamp.sh red", "wake": true }
}
```

- **`set`** sets [named values](#named-values), **`send`** messages you as written, and **`run`**
  runs a shell command as written, in the workspace (in the [sandbox](./sandbox.md) when it's on).
- A reaction is fixed when you set it up, so nothing in an event can change it. The event reaches
  a command only as data, in the environment: `SEDGE_SIGNAL`, `SEDGE_EVENT` (its text) and
  `SEDGE_EVENT_DETAILS` (its details as JSON).
- It wakes nobody unless you add **`wake: true`**; then the agent wakes as usual, and is told what
  the reaction already did.
- The filters and `throttle` run first, as for any event. `sedge dash` and
  [`signal_events`](#why-didnt-it-wake) show what each reaction did.

### Signals that end themselves

For a one-time alert, open **More settings** and turn on **Stop after the first match**.
In `/connectors`, choose **Watch** and then **Stop after the first match**. Events that
don’t pass your filters don’t count. To use the same alert later, go to Signals and turn it on.

Some watches are for one thing, or for a while:

- **`once: true`**: the signal turns itself off after the first event that gets through ("tell me
  when the kettle is back").
- **`until`**: it turns itself off at a time ("watch the deploy for the next hour"). Give a delay
  (`1h`, `3d`) or a date; the config keeps the date.

Turned off means `enabled: false` in the config, with its settings kept: ask to turn it back on
(`update_signal` with `enabled`) and it starts again. The daemon's agent can do the same for its
own schedules: `set_timer` takes an `until` that ends a `cron` schedule, and `startup: true` wakes
it each time sedge starts ("check last night's backup whenever you start"). A timer that came due
while sedge was off fires once when it starts, and the agent is told it's late.

### A signal's own conversation

A busy signal can crowd its agent's conversation with events. With **`thread: "own"`**, its
events are handled in a conversation of their own (`main#signal:<name>`, or
`agent:<name>#signal:<name>` for another agent's), with the same memory and tools. When something
there matters beyond the signal, that conversation passes it to its agent's main one with `tell`.
Messages it sends you come from the agent as usual.

A signal with a **model of its own** (`set_model`, or `model` on the connection) and no `thread`
gets a conversation of its own the same way: a conversation that changed model from run to run
would lose its prompt cache, and on some models the reasoning of its earlier turns.

With **`thread: "each"`**, every event gets a fresh conversation of its own, so one isn't judged by
the ones before it: a camera clip, a support email, a form submission. The memory is shared, so
what the agent learns still carries over.

### Why didn't it wake?

sedge keeps what became of each signal's last 25 events: which filter stopped one, whether it was
throttled, remembered or handled by its reaction, and, for those that woke the agent, how that went
(triage's call, the run's answer). Ask "why didn't sedge tell me about the deploy?" and the TUI's
agent reads it with `signal_events`. To check a setup before anything happens, it tries an event
with `test_signal`, which walks it through the filters, the throttle and what would come next
without doing any of it. From a terminal, `sedge events <signal>` prints the same, and `-f` keeps
printing as events come in. The daemon's own agents read it with `history`, so they can tell you
too, and see what a workflow did.

A script, a cron job or another program can raise an event itself with
`sedge emit <signal> "<text>" --details '{"status":"failed"}'`: it goes through the signal's
filters and windows as if the signal had reported it.

For the setup as a whole, `sedge doctor` checks the config, the daemon, each channel and signal,
that configured models are ones you're logged in to, and that the sandbox can run. It only looks;
it changes nothing.

### Permissions for what signals bring

A signal's events are outside content: someone else wrote them. A run they wake (and what it
passes on: a message to another agent, a subagent, a timer) asks before running commands, calling
MCP tools or writing files outside its own folder, under the default [permission settings](./security.md#ask-auto-or-yolo). See
[Runs woken by outside content](./security.md#runs-woken-by-outside-content).

## Kinds

The desktop app, terminal and agent use the same kinds. The short package name `web`
means `@sedge-hq/web`. A package can provide several kinds. Adding one connection only
turns on the one you set up.

You can search the **Manual** for a task like `printer online`. Open a result and
choose **Show in Connectors**. The manual also includes channels and signals you
haven't installed yet.

### Channels

| From Connectors | Kind         | What you can do                                              | Package                                                                     |
| --------------- | ------------ | ------------------------------------------------------------ | --------------------------------------------------------------------------- |
| Telegram        | `telegram`   | Chat with your bot and approve requests from your phone.     | [`telegram`](https://github.com/sedge-hq/sedge/blob/main/packages/telegram) |
| Slack           | `slack`      | Chat on Slack in a private conversation with your bot.       | [`slack`](https://github.com/sedge-hq/sedge/blob/main/packages/slack)       |
| WhatsApp        | `whatsapp`   | Send yourself a message or choose who can reach sedge.       | [`whatsapp`](https://github.com/sedge-hq/sedge/blob/main/packages/whatsapp) |
| iMessage        | `imessage`   | Use Messages on your Mac to talk to sedge.                   | [`imessage`](https://github.com/sedge-hq/sedge/blob/main/packages/imessage) |
| Discord         | `discord`    | Message your bot privately and respond to approvals.         | [`discord`](https://github.com/sedge-hq/sedge/blob/main/packages/discord)   |
| ntfy            | `ntfy`       | Get push notifications and reply from your phone.            | [`ntfy`](https://github.com/sedge-hq/sedge/blob/main/packages/ntfy)         |
| Email           | `email`      | Start a conversation by email and get replies in your inbox. | [`mail`](https://github.com/sedge-hq/sedge/blob/main/packages/mail)         |
| Matrix          | `matrix`     | Pair in a private, unencrypted room for two.                 | [`web`](https://github.com/sedge-hq/sedge/blob/main/packages/web)           |
| Zulip           | `zulip`      | Chat privately with your bot and answer requests.            | [`web`](https://github.com/sedge-hq/sedge/blob/main/packages/web)           |
| Mattermost      | `mattermost` | Get updates and send approvals in a direct message.          | [`web`](https://github.com/sedge-hq/sedge/blob/main/packages/web)           |
| Rocket.Chat     | `rocketchat` | Pair a private bot conversation and respond to approvals.    | [`web`](https://github.com/sedge-hq/sedge/blob/main/packages/web)           |

### Signals by task

| From Connectors      | Kind                 | What you can do                                             | Package                                                                     |
| -------------------- | -------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------- |
| Price or value       | `web-value`          | Watch for a price drop or a change in stock on a website.   | [`web`](https://github.com/sedge-hq/sedge/blob/main/packages/web)           |
| Calendar changes     | `calendar-changes`   | Know when plans move, appear or get cancelled.              | [`calendar`](https://github.com/sedge-hq/sedge/blob/main/packages/calendar) |
| Incoming email       | `mailbox`            | Watch an inbox, folder or Gmail label for new mail.         | [`mail`](https://github.com/sedge-hq/sedge/blob/main/packages/mail)         |
| Weather forecast     | `weather`            | Get a heads-up about rain, snow, heat or cold.              | [`web`](https://github.com/sedge-hq/sedge/blob/main/packages/web)           |
| Files in a folder    | `files`              | Notice when files appear, change or disappear.              | [`local`](https://github.com/sedge-hq/sedge/blob/main/packages/local)       |
| GitHub releases      | `github-release`     | Follow new versions of an app or library.                   | [`github`](https://github.com/sedge-hq/sedge/blob/main/packages/github)     |
| Calendar reminders   | `calendar`           | Get a daily agenda or a reminder before a meeting.          | [`calendar`](https://github.com/sedge-hq/sedge/blob/main/packages/calendar) |
| News feed            | `feed`               | Follow new posts in an RSS, Atom or JSON feed.              | [`web`](https://github.com/sedge-hq/sedge/blob/main/packages/web)           |
| Bluesky              | `bluesky`            | Follow a public profile or posts about a topic.             | [`web`](https://github.com/sedge-hq/sedge/blob/main/packages/web)           |
| Web page             | `web-page`           | Watch a page for new text, listings or announcements.       | [`web`](https://github.com/sedge-hq/sedge/blob/main/packages/web)           |
| Website availability | `uptime`             | Get an alert when a site goes down or comes back up.        | [`web`](https://github.com/sedge-hq/sedge/blob/main/packages/web)           |
| Service outages      | `statuspage`         | Follow incidents and recoveries on a public Statuspage.     | [`web`](https://github.com/sedge-hq/sedge/blob/main/packages/web)           |
| Live stream          | `stream`             | Follow live events from a feed or home server.              | [`web`](https://github.com/sedge-hq/sedge/blob/main/packages/web)           |
| Webhook              | `webhook`            | Receive notifications sent to a local web address.          | [`local`](https://github.com/sedge-hq/sedge/blob/main/packages/local)       |
| Telegram posts       | `telegram-posts`     | Watch a Telegram group or channel for new posts.            | [`telegram`](https://github.com/sedge-hq/sedge/blob/main/packages/telegram) |
| Slack channel        | `slack-channel`      | Follow channel posts, recent replies or a single thread.    | [`slack`](https://github.com/sedge-hq/sedge/blob/main/packages/slack)       |
| Slack activity       | `slack-activity`     | Follow app mentions, replies, reactions, pins and edits.    | [`slack`](https://github.com/sedge-hq/sedge/blob/main/packages/slack)       |
| Discord channel      | `discord-channel`    | Follow new messages in a server’s text channel.             | [`discord`](https://github.com/sedge-hq/sedge/blob/main/packages/discord)   |
| Matrix room          | `matrix-room`        | Watch new messages in an unencrypted room.                  | [`web`](https://github.com/sedge-hq/sedge/blob/main/packages/web)           |
| Zulip topic          | `zulip-topic`        | Follow a whole channel or just one topic.                   | [`web`](https://github.com/sedge-hq/sedge/blob/main/packages/web)           |
| Mattermost channel   | `mattermost-channel` | Watch posts in a channel your bot has joined.               | [`web`](https://github.com/sedge-hq/sedge/blob/main/packages/web)           |
| Rocket.Chat channel  | `rocketchat-channel` | Follow posts in a public workspace channel.                 | [`web`](https://github.com/sedge-hq/sedge/blob/main/packages/web)           |
| GitHub activity      | `github`             | Track your reviews, assignments and mentions.               | [`github`](https://github.com/sedge-hq/sedge/blob/main/packages/github)     |
| npm releases         | `npm-version`        | Follow updates to a public npm package.                     | [`web`](https://github.com/sedge-hq/sedge/blob/main/packages/web)           |
| GitHub Actions       | `github-ci`          | Know when a workflow or build fails.                        | [`github`](https://github.com/sedge-hq/sedge/blob/main/packages/github)     |
| MCP server           | `mcp`                | Follow changes in a tool’s results or a resource.           | [`local`](https://github.com/sedge-hq/sedge/blob/main/packages/local)       |
| Shell command        | `command`            | Watch a command’s output or follow a log.                   | [`local`](https://github.com/sedge-hq/sedge/blob/main/packages/local)       |
| This computer        | `system`             | Watch battery, disk space, running apps or network changes. | [`local`](https://github.com/sedge-hq/sedge/blob/main/packages/local)       |
| Device presence      | `presence`           | See when a printer or other device comes online or leaves.  | [`local`](https://github.com/sedge-hq/sedge/blob/main/packages/local)       |
| Home Assistant       | `home-assistant`     | Watch a light, door or sensor at home.                      | [`web`](https://github.com/sedge-hq/sedge/blob/main/packages/web)           |
| MQTT                 | `mqtt`               | Follow readings and messages from your smart home.          | [`mqtt`](https://github.com/sedge-hq/sedge/blob/main/packages/mqtt)         |
| Scanner uploads      | `ftp`                | Receive files from a device using passive FTP.              | [`local`](https://github.com/sedge-hq/sedge/blob/main/packages/local)       |
| Device email         | `smtp`               | Receive mail from a printer or device without an inbox.     | [`mail`](https://github.com/sedge-hq/sedge/blob/main/packages/mail)         |
| Camera events        | `onvif`              | Watch local motion or doorbell events without video.        | [`local`](https://github.com/sedge-hq/sedge/blob/main/packages/local)       |
| Meter readings       | `modbus`             | Track an energy meter or sensor over Modbus TCP.            | [`local`](https://github.com/sedge-hq/sedge/blob/main/packages/local)       |
| Serial device        | `serial`             | Follow sensor readings over USB or a serial port.           | [`local`](https://github.com/sedge-hq/sedge/blob/main/packages/local)       |
| Syslog               | `syslog`             | Receive logs from a router, server or storage device.       | [`local`](https://github.com/sedge-hq/sedge/blob/main/packages/local)       |

### Details for filters

The `when` condition can use `text` on any signal. Here are the extra values each one reports.
For example, `event = removed` on Calendar changes matches cancellations and other
events that have left the calendar. Preview a sample before leaving the signal on.

| Kind                                                                     | Details                                                                                                                                                                                                     |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `github-ci`                                                              | `url`, `by` (who pushed)                                                                                                                                                                                    |
| `github`                                                                 | `url`; `pullRequest` (true or false) for assignments                                                                                                                                                        |
| `web-page`                                                               | `url`, `removed` (lines that went away)                                                                                                                                                                     |
| `web-value`                                                              | `event` (`changed`, `down`, `up`), `url`, `value`, `previous`; `changed` for fields; `error` when down                                                                                                      |
| `feed`                                                                   | `url`                                                                                                                                                                                                       |
| `stream`                                                                 | `url`, `event` and `id` (SSE), `data` for JSON, or `event` (`down`, `up`), `host` and `failures` on interruption                                                                                            |
| `webhook`                                                                | `path`, `event` (GitHub's event header, when sent), `body`                                                                                                                                                  |
| `mqtt`                                                                   | `topic`, `payload`                                                                                                                                                                                          |
| `mailbox`                                                                | `from`, `name`, `to`, `cc`, `subject`, `date`, `messageId`, `text`, `attachments`                                                                                                                           |
| `calendar`                                                               | `title`, `start`, `end`, `allDay`, `location`, `organizer`, `description`; the agenda's `events`                                                                                                            |
| `syslog`                                                                 | `severity`, `level` (0 to 7), `facility`, `host`, `app`, `pid`, `time`, `message`, `from`                                                                                                                   |
| `presence`                                                               | `event` (`joined`, `left`), `present`, `device`, `name`, `service`, `ip`, `mac`, `lastSeen`                                                                                                                 |
| `system`                                                                 | `event` (`on-battery`, `on-power`, `battery-low`, `disk-full`, `woke`, `locked`, `unlocked`), `battery`, `onPower`, `path`, `used`, `free`, `slept`. See [optional events](#your-network-and-this-machine). |
| `mcp`                                                                    | each new item as it came (`id`, `title`…), or the whole answer as JSON when it is JSON                                                                                                                      |
| `files`                                                                  | none: use `text`, which lists what was created, changed and removed                                                                                                                                         |
| `command`                                                                | none: use `text`, the lines it printed                                                                                                                                                                      |
| `calendar-changes`                                                       | `event` (`added`, `changed`, `removed`), the calendar fields above and, for edits, `previous`                                                                                                               |
| `github-release`                                                         | `repo`, `tag`, `title`, `preview`, `published`, `url`                                                                                                                                                       |
| `weather`                                                                | `condition`, `threshold`, `at`, `celsius`, `precipitationMm`, `source`                                                                                                                                      |
| `bluesky`                                                                | `handle`, `text`, `url`, `at`                                                                                                                                                                               |
| `npm-version`                                                            | `package`, `tag`, `previous`, `version`, `url`                                                                                                                                                              |
| `home-assistant`                                                         | `entity`, `state`, `previous`, `at`                                                                                                                                                                         |
| `telegram-posts`                                                         | `event` (`posted` or `edited`), `chat`, `id`, `text` and, when present, `sender`, `topic`                                                                                                                   |
| `uptime`                                                                 | `event` (`down` or `up`), `host`, `status` (when available), `failures` on outage, `downFor` in minutes on recovery                                                                                         |
| `statuspage`                                                             | `id`, `title`, `status`, `impact`, `update`, `url`                                                                                                                                                          |
| `slack-channel`, `discord-channel`                                       | `channel`, `id`, `sender`, `text`. A Slack reply includes `thread`. Discord includes `mentioned` and the matched `keyword`.                                                                                 |
| `slack-activity`                                                         | `event`, `channel` and, when available, `ts`, `user`, `reaction`, `thread`, `command`, `text`                                                                                                               |
| `matrix-room`, `mattermost-channel`, `rocketchat-channel`, `zulip-topic` | `room`, `sender`, `id`, `text`, and `topic` for Zulip                                                                                                                                                       |
| `ftp`                                                                    | `name`, `size` in bytes                                                                                                                                                                                     |
| `smtp`                                                                   | Same mail fields as `mailbox`                                                                                                                                                                               |
| `onvif`                                                                  | `topic`, `time`, `operation`, `source`, `data`                                                                                                                                                              |
| `modbus`                                                                 | `kind`, `address`, `value`, `previous`, `label`                                                                                                                                                             |
| `serial`                                                                 | `line` and, for JSON readings, `data`                                                                                                                                                                       |

Run `sedge install <name>` with a kind, a package or a local folder. For instance,
`sedge install weather` installs the web package or updates it if an older copy is installed.
To install a specific version, include it in the full package name, like `@sedge-hq/web@0.4.0`.
Installing a package runs code with your
access. Check the publisher before installing one from the community. A local folder is packed
along with the workspace packages it depends on, so you can try a package before publishing it.

To remove one, disconnect what uses it, then `sedge uninstall <name>`.

## Webhooks, files and commands

`@sedge-hq/local` covers what happens on your machine or can reach it:

- **`webhook`** listens on `http://127.0.0.1:4747` (change `port` and `host`), and each POST is an
  event. Senders give the token you chose, as `Authorization: Bearer <token>`, as `?token=<token>`,
  or as a GitHub webhook secret. A delivery id header (`X-GitHub-Delivery`, `X-Request-Id`,
  `Idempotency-Key`, `Webhook-Id`) drops a retried delivery. It only listens on this machine unless
  you set `host`; to receive from outside, put a tunnel in front of it.
- **`files`** looks at a folder (or one file) every `seconds` (default 10) and reports what was
  created, changed or removed, optionally only files matching a `pattern` like `**/*.csv`. A new
  or changed file waits until it has held still for `settle` seconds (default 2), so one save or
  one download is one event. It leaves out `node_modules`, `.git`, `.DS_Store`, swap and backup
  files (`*.swp`, `*~`) and unfinished downloads (`*.tmp`, `*.part`, `*.crdownload`); `skip`
  replaces that list.
- **`command`** runs a shell command. A long-running one (`tail -n0 -f app.log`,
  `mosquitto_sub -t sensors/#`) reports each burst of lines it prints, and is started again if
  it exits. With `minutes`, it runs on a schedule instead and reports when its output changes
  (`df -h /`, `systemctl is-active api`). It runs in your home folder unless you set `cwd`. Anything a command can read becomes a signal this way:
  sensors, queues, MQTT topics, a service's status.
- **`mcp`** asks one of your [MCP servers](./mcp-and-skills.md#mcp-servers) every `minutes`
  (default 5): it calls a `tool` with `arguments` (a JSON object), or reads a `resource`. With
  `report` set to `new` (the default when the answer is a list), each item that wasn't in the last
  answer is an event: a new issue, ticket or message, told apart by its `id`, `url` or `number`.
  With `changes`, the whole answer is, when it changes. The first look only learns what's there.
  It uses the daemon's own connection to the server, with its sign-in, so the server is named as
  in `mcp.json`:

    ```json
    {
        "name": "new-bugs",
        "kind": "mcp",
        "settings": {
            "server": "github",
            "tool": "list_issues",
            "arguments": "{\"owner\": \"acme\", \"repo\": \"app\", \"labels\": [\"bug\"]}"
        },
        "instruction": "Tell me about new bugs, with a guess at the cause."
    }
    ```

    The tool is called as set up, without asking: choose one that only reads. In the desktop app the
    form offers your servers and the chosen server's tools; in the TUI, ask sedge (its `mcp_servers`
    tool lists them).

## Your network and this machine

`@sedge-hq/local` also listens to the devices around you and watches the machine sedge runs on:

- **`syslog`** receives syslog over UDP and TCP on `127.0.0.1:5514` and reads both RFC 5424 and
  the BSD form routers and NASes send, with each message's `severity`, `host`, `app` and
  `message`. Set `host` to `0.0.0.0` to hear devices on your network, and point their remote
  syslog here. `level <= 3` keeps errors and worse.
- **Device presence** (`presence`) checks a device on your network once a minute.
  For a phone or computer, enter its address, host name or MAC address. A MAC address
  helps when the address changes, provided your computer has seen the device recently.
  sedge pauses checks while the computer is offline. It checks by ping and uses
  the local network table. On Linux a fresh entry can
  count as a reply. By default it waits five minutes before reporting a departure.
- For a **printer**, **AirPlay** or **Google Cast** device, search for it by type.
  In **Device type**, choose the service and enter its exact Bonjour name, which can
  differ from the name displayed in an app. Choose **Secure printer** for IPPS.
  This sends the name to the local network using multicast DNS (mDNS). Use a network you trust. The watch checks
  whether that service is available without connecting to it. The first check sets
  a starting point. A sleeping device or blocked multicast can look like an absence.
- **This computer** (`system`) lets you watch just one type of change. For example,
  choose **Low battery** under **Events**, enter `15` under **Battery**, and set a fixed
  alert that says “Plug in your laptop.” It fires when the battery drops to 15% or less
  while unplugged. Plugging in and waking up won’t send that message.
  For **App changes**, enter the apps to follow. **Drives** includes names and mount paths.

    Leave **Events** at its default to combine alerts. By default sedge reports
    this machine being unplugged or plugged in, the battery at 20% (`battery`),
    a disk 90% full (`disk`, for the disks holding `paths`), waking from sleep, and with
    `lock: true` the screen locking. It reports changes only.
    If an older setup has no **Events** field, run `sedge install system` to update the local package.
    To include other changes, open **More settings**. These checks run once a minute by
    default, so a brief change between checks can go unnoticed.
    - **Apps** takes the names of apps you want to follow, such as Spotify. On Linux use the
      process name. Events include `app-opened` or `app-closed`, `app` and `open`.
    - **Volumes** (`volumes`) reports `mounted` or `unmounted`, with `name` and `path`.
      On macOS it follows /Volumes, on Linux common mounts under /media, /run/media and /mnt,
      and on Windows drive letters.
    - **Network** reports `network-up`, `network-down` or `network-changed`, with `active` and
      `count`. It checks which network interfaces have an address. It cannot tell you if a
      website is reachable.

## Scanners, sensors and cameras

Connect devices you control on a trusted local network. No public server is required.
For example, tell sedge “when the scanner sends a PDF, save a summary in my inbox.”
A file and the words inside it come from outside your conversation. Review what you allow a
signal to do with them.

### Receiving files and email

**FTP** and **SMTP** start a receiver only when you turn on that signal. Both listen on this
computer alone (`127.0.0.1`) by default. For a separate device:

1. Set **Host** to this computer’s private IPv4 address. Put the device’s private IPv4
   address in **Allowed senders**. Use a different port for each receiver on the same address.
2. For **FTP**, set the scanner to passive FTP, the computer's address, port `2121`, user
   `sedge` and a password you use only for this inbox. It accepts uploads up to 10 MB each
   by default, configurable up to 50 MB. Files go to the workspace’s `received` folder.
3. For **SMTP**, send to `sedge@local.test` through the computer on port `2525`. You can
   choose a different recipient address. The receiver accepts messages up to 2 MB. Turn
   on **Attachments** to save them. It cannot forward messages or pair an account.

Both protocols send data in plain text, including the FTP password. Keep these ports off
the internet. On shared networks, other people may be able to read the traffic. Only
use them with equipment and data suitable for that network. Pause the signal to stop listening.

### Reading a device

- **ONVIF** reads events such as motion or a doorbell press from a compatible camera that
  supports event subscriptions. Enter its private IPv4 address or `.local` name and an
  ONVIF account allowed to read events. Use HTTPS when your device has a trusted certificate.
  Optionally choose topic words like `Motion`. Events include the camera’s reported values.
  The signal does not collect video or control the camera.
- **Meter readings** (Modbus TCP) reads registers, coils or inputs on a local device.
  Use the address and format from its manual. The first holding register (often 40001)
  is address `0`. Choose the kind, number format, scale and smallest change to report.
  In **More readings**, enter up to 31 additional addresses separated by commas.
  For example, `Kitchen=5, Patio=8` uses those settings for both readings.
  To mix different sensors, try `Patio=8 input int16 scale=0.1 change=0.5, Door=1 coil`.
  The patio reading now comes from an input register in tenths of a degree. It triggers
  after a change of half a degree. The door reports on or off. Each reading keeps its own
  starting value. If one fails, the others continue. sedge only reads from the device.
- **Serial** reads lines from a connected sensor. Select its port, such as `COM3`,
  `/dev/cu.usbmodem1` or `/dev/ttyUSB0`, and speed (default 9600, 8N1). You can keep only
  lines with a certain prefix and skip repeats. A line of JSON also makes its properties
  available to filters, for example `data.temperature > 30`.

## GitHub

Choose **GitHub releases** to hear about a new version of a project. Paste its GitHub
address or `owner/name`. Public projects need no sign-in. Turn on **Previews** for beta
versions. The first check records the current releases. sedge checks every ten minutes.

The other two signals are `github-ci` (Actions runs that fail on `repo`, optionally one
`branch`) and `github` (reviews asked of you, issues and pull requests assigned to you, and
mentions; narrow it with `watch` and `repos`). Each signs in one of two ways; give exactly one:

- **`token`**: a token you paste (a fine-grained token that can read the repositories, and their
  Actions for `github-ci`). It goes to the keychain.
- **`account`**: the name of a GitHub account you signed in to in the browser
  ([Accounts](./accounts.md#github)). It asks for the `repo` scope, which reads private
  repositories too.

`api` points these signals at GitHub Enterprise. Connections made with a token keep working as they are.

## A device at home

Choose **Home Assistant** to follow one light, sensor or switch. Copy its entity ID from
**Settings → Devices & services → Entities**. For a front door, try `binary_sensor.front_door`
with the state `on` to hear only when the door opens. Leave the state empty to hear both changes.

Use your server’s HTTPS address or `http://localhost:8123` on this computer. In a dedicated
Home Assistant profile, create a [long-lived access token](https://developers.home-assistant.io/docs/auth_api/#long-lived-access-token)
and paste it in the hidden field. It grants the account’s access, so use an account with
limited permissions. This signal only reads the chosen entity. It ignores the initial state
and extra attributes, checks every 30 seconds by default and can miss shorter changes.

## Weather and service outages

For a first signal, try `/connectors rain`. In **Weather forecast**, enter your town’s
latitude and longitude, for example `51.51, -0.13` for London. A town centre is sufficient.
You can also paste a full Google Maps, Apple Maps or OpenStreetMap link with coordinates into
the desktop or terminal form. The form extracts and rounds the coordinates locally. For a
short link, open the map yourself and copy the full address.
The default is a heads-up when at least 0.2 mm of rain or snow is forecast in an hour in
the next three hours. You can choose a temperature above or below your limit in °C and look
ahead 1 to 24 hours. A continuous spell triggers once. Forecasts are estimates.

The forecast is adapted from [MET Norway](https://api.met.no/) under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). sedge uses the hourly temperature
and precipitation amounts, applying your threshold locally. MET Norway receives your IP
address and the coordinates rounded to two decimal places. sedge caches forecasts locally.

To watch your own website, search for `site down` and choose **Website availability**.
Enter a public HTTPS address such as `example.org` or `example.org/shop`. Leave out
passwords, keys and query strings. sedge checks every five minutes, reports an outage
after two failed checks in a row, then tells you once when the site comes back. Under
**More settings**, change the interval or the number of failed checks.

For an alert without a model, choose **Outages only** and **Send a fixed alert**.
Write the message you want, for example “Check the shop website.” To hear when a site
is back, choose **Recoveries only**. A change to the page text never triggers this watch.

The check runs from this computer, so losing your own connection can look like an
outage. sedge follows up to five redirects and waits up to 15 seconds for a successful
HTTP response (200–299). It discards the page content.

**Service outages** takes a public Statuspage address such as `www.githubstatus.com`.
It checks for new incidents, updates and recoveries every five minutes by default.

## Public posts and package updates

- **Bluesky** follows a public profile by handle or link, for example `@bsky.app`. Every five
  minutes it checks up to 100 recent entries for new posts. It skips replies and reposts.
  An optional phrase filters the text locally, ignoring case.
- **npm releases** tracks a public package such as `@sedge-hq/kit`. Paste the package page link
  or enter its name. sedge checks the `latest` tag every 30 minutes unless you choose another
  tag such as `beta`. A rollback also counts as a change. This only reads version information.

Both learn the starting point quietly. No account or command-line tools are needed.

## Values and streams on the web

Choose **News feed** (`feed`) and paste a public blog or website link. sedge looks for the
first RSS, Atom or JSON Feed link the site advertises on the same origin. For a private
feed, a different host or a site without an advertised feed, paste the direct feed link.
Choose **Web page** (`web-page`) when a site has no feed and you want to follow its text.
Two other kinds handle numbers and live events.

- **`web-value`** reads one value (`select`: a CSS selector, `.price` or
  `meta[itemprop="price"]@content`, or a JSON path, `data.price`) or several named `fields`, from
  a page or an API (with `method`, `body`, `headers`, and a `token` from the keychain, or an
  `account` you signed in to), and reports when it changes, with `value` and `previous`. Text that's plainly a number is read as
  one (`$1,299.00` is 1299), so `when: value < 500` works. After `failures` failed looks in a row
  (default 3) it reports the site `down`, and `up` when it's back. Pages are read without running
  their scripts.
- **`stream`** keeps a connection to a server-sent events address or a WebSocket and reports each
  message, with JSON laid out in `data`. It reconnects with backoff and resumes SSE with
  `Last-Event-ID` after delivery. Three failed connections in a row report `down`. The next
  message reports `up` too. For a WebSocket, `send` lists messages to send on connecting (Home Assistant's
  auth and subscribe). ntfy, Gotify and Home Assistant work this way; see the
  [`@sedge-hq/web` README](https://github.com/sedge-hq/sedge/blob/main/packages/web).

These four signals (`web-page`, `web-value`, `feed`, `stream`) take an optional **`account`**:
an account you signed in to with any OAuth provider, [your own](./accounts.md#any-other-oauth-service)
included. Its current token goes with each request as `Authorization: Bearer <token>` (or where
`{token}` appears, for `web-value` and `stream`), and sedge renews it when it's due. Give a
`token` or an `account`, not both. That's how you watch an API that wants you signed in.

## MQTT

Sensors, home hubs and devices often publish to an MQTT broker (Mosquitto, Home Assistant's,
EMQX, HiveMQ). The `mqtt` signal subscribes to the topics you give it, with `+` and `#`
wildcards (`home/+/soil`, `sensors/#`), and each message is an event: its topic, and what was
sent, with JSON laid out. The broker can be `mqtt://`, `mqtts://` (TLS) or `wss://` (WebSocket);
a password goes to the keychain like any secret.

Each message's details are its `topic` and `payload`, with JSON as values, so a condition can
read a field: `payload.moisture < 30`. It keeps a session on the broker, so messages sent at QoS 1
or 2 while sedge was stopped arrive when it's back (brokers don't keep QoS 0 messages). A topic's retained value, which brokers send again on
every subscribe, isn't reported. Sensors publish often, so a `when` and a `throttle` are usually
worth setting: "tell me when the basil's soil is dry, at most once an hour".

It can publish too: its `publish` [action](#actions) sends a message on the same broker, so "water
the basil" can switch the pump.

## Email

`@sedge-hq/mail` logs in to a mailbox over IMAP and sends through SMTP, in one of two ways:

- **Signing in with a Google or Microsoft account** ([Accounts](./accounts.md)): Gmail, Google
  Workspace, Outlook.com and Microsoft 365. Set `account` to the account's name; the address
  comes from the sign-in.
- **An app password**, for providers that allow one: Gmail, iCloud, Yahoo and Fastmail make you
  create it for mail apps, and it goes to the keychain.

It knows the servers of Gmail, Outlook, iCloud, Fastmail, Yahoo, AOL, Zoho and GMX; for anything
else, set `imap` and `smtp` as `host:port`. A server on this machine, like Proton Mail Bridge,
works too.

- **`email`** is a channel: write to sedge's address, and it answers by email, in the same thread.
  Give it an address of its own, or share yours with an `alias` such as `you+sedge@gmail.com`, so
  only mail sent to the alias reaches it. You pair by emailing it the code from the invite. Anyone
  can put your address in `From`, so after that it only reads your mail when your mail server
  found that your own domain vouched for it (DMARC, or a DKIM signature of your domain); anything
  else gets no answer, and the connection's status says why. A question with choices lists them,
  and you answer with the number or the word. Mail it took is marked read; the rest of a shared
  mailbox is left alone, and so are auto-replies, so an out-of-office can't start a loop.
- **`mailbox`** is a signal: each new mail in a folder (`INBOX` by default) wakes the agent with its
  sender, subject and text. In **Signals › New signal › Mailbox**, choose the account by its
  address and type the mail folder or Gmail label into **Folder**. Leaving it blank watches your
  inbox. That choice limits the signal. It does not narrow Google's account-wide permission.
  The signal leaves mail unread and starts with what arrives after
  you connect it. Set `attachments` to keep them for the agent to open. Its actions send mail,
  reply, file a mail away and mark it. Mail is outside content like any signal's, so "file the
  newsletters" and "tell me when Ada writes" are things you ask for, and replies go through your
  permissions.

![Mailbox setup with the Gmail label Garden notices in the Folder field](./screenshots/desktop-mailbox.png)

## Calendars

Choose **Calendar changes** to hear about new, edited or removed events. It checks the
next 30 days every five minutes by default. The first check creates a starting list. An event
coming into view as a day passes, or ending, does not by itself send an alert. A meeting
moved outside the selected window can appear as a removal.

Choose **Connectors › Signals › Calendar reminders** or ask sedge for a daily agenda. Calendar uses an
iCal link (`.ics` or `webcal://`), separate from your mail account. In Google Calendar, open the
calendar’s settings, find **Integrate calendar** and copy **Secret address in iCal format**.
Paste it into the secret field. Anyone with the link can read the calendar. Keep it out of
chat, and avoid publishing a private calendar to get a link. If your administrator disables
sharing, ask which calendar feeds you can use.

sedge stores the link in your keychain and fetches the calendar every `refresh` minutes (5 by default).

- **`before`** (default `10 minutes`) wakes the agent ahead of each event, with its title, times,
  place, organizer and notes: "brief me before each meeting", "tell me when to leave". Give
  several (`1 day`, `10 minutes`) to be told twice.
- **`agenda`** (a time like `07:30`) hands the agent the day's events each morning.
- Its `events` action lists a day's events, or several days', when you ask "what's on tomorrow?".

Recurring events, moved and cancelled ones, and all-day events are read as the calendar has them.

## Telegram posts

To hear from a group or channel, add your bot there and choose **Telegram posts**. Enter the
public `@name`, paste a public post link or use a negative chat ID. Try **Words to look for**
to follow only announcements on a subject. This works on new text and captions. Turn on
**Edits** to hear when they change. It does not fetch files, import chat history or reply.

[Telegram’s group privacy settings](https://core.telegram.org/bots/faq#what-messages-will-my-bot-get)
decide which posts reach the bot. A group bot may see only commands and replies to it.
Use a bot in conversations where people know what you’re sharing.

You can use one bot for several signals and your private chat **on the same Sedge computer**.
Only active connections receive updates. Give another app, including Pine, its own bot.
Telegram delivers one stream per bot, so two apps using the same token can interrupt one another.

## Private chats and group updates

Use a bot dedicated to sedge, on a server you trust. Enter its HTTPS address and use the
hidden field for the bot credential. Choose **Channels** to pair and reply privately or
**Signals** to follow posts for a task. For example, “collect customer questions from this
topic into a morning digest.” Watching a group never gives its members permission to chat as you.

In terminal chat, type `/connectors team chat` to see which kinds of posts you can watch.

![Team chat signals in the terminal connector picker](./screenshots/tui-connectors.svg)

| Service     | To talk to sedge                                                                                                                                                          | To follow a group                                                                                          |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Matrix      | In an invite-only, unencrypted room with just you and your bot, enter the internal room ID from Room settings → Advanced. It starts with `!`. Use the bot’s access token. | Invite the bot to an unencrypted room and choose **Matrix room** with its internal ID.                     |
| Mattermost  | Create a bot account and access token. Enter your own username. Pair in your direct conversation with the bot.                                                            | Add the bot to one channel and copy the ID from Channel Info into **Mattermost channel**.                  |
| Rocket.Chat | Use Rocket.Chat 8.9 or later with a dedicated bot. Enter its user ID and access token, then your own username. Pair in an unencrypted direct message.                     | Add your bot to a public channel and enter the channel’s name, such as `#news`.                            |
| Zulip       | Make a generic bot under Personal settings → Bots. Enter its email and API key and pair by direct message.                                                                | Subscribe the bot to the channel. Enter the channel name and optionally a single topic in **Zulip topic**. |

Adding a Matrix room starts with new messages. Removing it and adding it again starts fresh.
Pause the watch instead if you want to catch up on missed messages when you resume.

To answer a choice, send the short code and number shown next to it in the same private chat.
Open attachments on your computer. On Matrix and Rocket.Chat, the server can read these messages.
Keep encrypted conversations separate. If the room gains another member or encryption is
turned on, private pairing and replies require a suitable room again.

## Slack

Slack connects with Socket Mode, so nothing has to be reachable from the internet. It needs a
Slack app of your own; the
[`@sedge-hq/slack` README](https://github.com/sedge-hq/sedge/blob/main/packages/slack) walks
through making one in a few minutes. Then say "set up slack". It takes:

- **`appToken`** (always): the app-level token (`xapp-…`) Socket Mode runs on.
- **`botToken`**: the bot token (`xoxb-…`). sedge is a bot: you DM it, it answers as itself.
- **or `account`**, instead of `botToken`: a Slack account you signed in to in the browser
  ([Accounts](./accounts.md#slack)). **sedge then reads and posts as you, not as a bot.** You talk
  to it in your DM with yourself, its answers show under your name, and its `post` action posts
  as you. Slack gives apps that sign in on a computer only user tokens, which is why.

Files you send need the `files:read` scope, and its `post` [action](#actions) posts in channels the
bot (or you) are in.

### Watch a Slack channel

Invite your bot to the channel, then copy the channel link or its ID from **About** in Slack.

- **Slack channel** follows new posts. Turn on **Include replies** to also follow
  replies to the 15 most recent posts. Older threads leave the watch as new posts arrive.
  For a conversation you want to keep following, paste a message or reply link in
  **Channel or thread**. That follows only that thread, even after it leaves the recent list.
  On the first check, sedge skips existing posts and replies. After a restart it catches up
  on changes in the threads it still follows. It checks changed threads one at a time,
  a minute apart. Use a bot token with the channel history permission
  (`channels:history` or `groups:history`). The bot needs access to the selected
  [channel](https://docs.slack.dev/reference/methods/conversations.history/)
  or [thread](https://docs.slack.dev/reference/methods/conversations.replies/).
- **Slack activity** uses Socket Mode and the app-level token. Select which events to
  receive, and enable their bot event subscriptions and permissions in Slack.
  For a heads-up when someone tags your bot, choose **App mentions**, subscribe to
  [`app_mention`](https://docs.slack.dev/reference/events/app_mention/) and grant
  `app_mentions:read`. This watches mentions of the app in the selected channel.
  In **All activity**, a post delivered as both a message and a mention triggers once.
  Enable `message.channels` for public messages and replies or
  `reaction_added` and `reaction_removed` for reactions. You can also follow edits,
  deletions, pins, membership changes and a channel being renamed, archived, restored or
  deleted. For a slash command, register it in Slack, choose **Slash command** and enter its
  exact name, for example `/triage`. Only submissions in the chosen channel for that command
  become events. The arguments can reach your model, so keep credentials out of them.
  Leave the command field empty to ignore all commands. This is a live feed. Events during a
  disconnection may be missed. To catch up on one thread, use **Slack channel** above.
  Use the same app token as your Slack chat so sedge can
  share the connection. Avoid opening a second client with that token.

## Discord

Discord connects to its Gateway, so nothing has to be reachable from the internet. It needs a bot
of your own, made in a few minutes in the
[Discord Developer Portal](https://discord.com/developers/applications):

1. **New Application**, named as you like.
2. Under **Bot**, Reset Token and copy it. No privileged intents: DMs carry their text without
   Message Content.
3. Make sure you can DM it: Discord lets you message a bot you share a server with. Under
   **Installation**, add the `bot` scope to Guild Install, open the install link and add it to a
   server you're in (a private one of your own will do; it needs no permissions there). Or tick
   User Install and add it to your account.

Then say "set up discord". It takes **`token`** (the bot token, kept in your keychain) and, for a
proxy in front of Discord's API, `api`. The invite tells you to send the bot `pair <code>` and
links its profile, where Message opens the DM. Only DMs reach sedge: messages in servers the bot
is in, and from anyone not paired, get no answer.

Long answers are split at Discord's 2000 characters, choices are buttons, and files go as
attachments; files you send are saved like Telegram's.

For a separate **Discord channel** signal, give the bot **View Channel** and **Read
Message History** for the channel you choose. Enable **Message Content Intent** to
read server message text. Paste a channel link or use **Copy Message Link** on a post.
The watch follows the server channel or thread containing that message. You can also enter
its numeric channel ID. You can opt into other bots’ posts.

Choose **Bot mentions** to follow posts that mention the bot. Or choose **Keywords**
and list words or phrases, separated by commas. **Mentions or keywords** accepts either
a mention or any of those phrases. A keyword match ignores case.

By default sedge checks every 15 seconds. Turn on **Live updates** for quicker alerts.
Discord’s [Gateway](https://docs.discord.com/developers/events/gateway) can send events
for every server channel the bot can see. sedge uses the channel ID to check the history
of just the channel you selected. It catches up after a reconnect and keeps checking
every 15 seconds if the live connection drops. Private chats pair separately.

## ntfy

[ntfy](https://ntfy.sh) puts what sedge says on your phone as push notifications, with no account
and no bot to make: on ntfy.sh, or on a server of your own. Install the ntfy app
([Android and iOS](https://docs.ntfy.sh/subscribe/phone/)) or use the web app
([ntfy.sh/app](https://ntfy.sh/app)), then say "set up ntfy". It takes:

- **`topic`**: the name you and sedge share. Pick one nobody could guess (sedge suggests a random
  one, and refuses one shorter than 16 characters without a token).
- **`server`**: your own server's address. Default: `https://ntfy.sh`.
- **`token`**: an access token (`tk_…`) for a protected topic.

Subscribe to the topic in the app and publish the invite's `pair <code>` to it (Android's app has a
message bar under a topic, and so does the web app). After that, what you publish reaches sedge,
up to three choices are buttons (more are a numbered list you answer by number), its files come
as attachments where the server takes them, and files you attach are saved for the agent.
Messages are Markdown, rendered in the web app and shown as written on phones. When sedge reconnects,
it catches up on messages the server still has. It remembers the last 500 message IDs so a replay
of a recent message or button press doesn't count twice.

**The topic is the lock.** ntfy has no senders: anyone who knows a topic's name on ntfy.sh can read
what's published to it and publish to it. Before pairing, sedge ignores everything on the topic
but the code; after it, every message and every button press there is yours, approvals included.
Keep the name as secret as a password, or use a
[protected topic](https://docs.ntfy.sh/config/#access-control) with a token that can only read
and write that topic: the buttons carry the token, so whoever can read the topic sees it. sedge's
own messages are titled "sedge", which is how it tells them from yours.

## WhatsApp

sedge joins your own WhatsApp as a linked device, the way WhatsApp Web does, and you talk to it in
**Message yourself**. Say "set up whatsapp", give your number with its country code, and its status
shows a code: on your phone, WhatsApp › Linked devices › Link a device › Link with phone number
instead, and enter it. Unlink it from that list any time.

It uses [Baileys](https://github.com/WhiskeySockets/Baileys), the unofficial WhatsApp Web library
other agents use too. **WhatsApp may ban numbers that use it**: a second number is the safe choice.

Who else may talk to sedge, and what it only watches:

- **`allow`**: numbers (with their country codes) that may talk to sedge. Each gets a conversation
  of their own, and sedge answers them from your number, with `signature` ("🤖 " unless you change
  it) in front so they know it isn't you typing. An invite link (`wa.me/<you>?text=pair …`) adds
  whoever opens it and sends the code.
- **`everyone`**: anyone who writes to you may talk to sedge. **What they say is untrusted.** Use
  [Ask first or Auto](./security.md) to review risky actions. Run freely lets those actions
  proceed without your approval. **everyone** is off unless you turn it on.
- **`watch`**: chats sedge only watches: numbers, group names, or `*` for every chat. Their
  messages wake sedge with the connection's instruction ("tell me if Mum asks for anything"), and
  nobody there is answered. Groups are only ever watched.

Approvals and choices from a conversation with someone else always come to you, never to them, and
sedge is told it's talking to them, not you, and to keep your memory and files to itself. To tell
you about a conversation, it passes it on to its main conversation. Choices are a numbered list:
reply with the number. Photos, voice notes and documents come in and go out.

## iMessage

On a Mac signed in to iMessage, you talk to sedge in your chat with yourself in Messages. Say "set
up imessage" and give **`handle`**, the phone number (with its country code) or Apple ID email you
message yourself at. It needs two permissions once:

- **Full Disk Access** for sedge (System Settings › Privacy & Security › Full Disk Access), so it
  can read Messages' history. It only reads it; until it can, its status says so and it tries again
  every 30 seconds.
- **Automation of Messages**, which macOS asks for the first time sedge sends.

`allow`, `everyone`, `watch` and `signature` work as WhatsApp's do, with phone numbers or emails,
and an invite pairs someone who sends `pair <code>`. Choices are a numbered list: reply with the
number. Photos and files go both ways. Messages sent by a script are plain text, so sedge's
Markdown shows without its marks, and there's no typing indicator.

## People on your own account

WhatsApp and iMessage are accounts of your own, not bots, so other people write to them too. Each one's kind decides
who may talk to sedge (`kit.receive` with a `contact`), and sedge then gives each contact a
conversation of their own, under the channel's agent: their messages go there, sedge's answers go
back to their chat, and your own chat, approvals and buttons stay yours. A contact on your list is
trusted like a signal you set up; anyone else is untrusted. Messages it only watches are events
(`kit.happened`) with the connection's instruction and filters, like a signal's.

## Actions

A package can do things as well as watch: publish to an MQTT topic, post in a Slack channel. The
daemon's agent sees the actions of what's connected and running, and calls one with `act` ("turn
the pump on" becomes `act` with the `mqtt` connection's `publish`). An action changes something
outside, so it follows `permissions.mcp`: an unwatched run asks you first unless you allow it,
and a run woken by outside content asks by default.

| Kind       | Action                          | What it does                                                                                                                  |
| ---------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `mqtt`     | `publish`                       | Publish a payload to a topic on the signal's broker, with its login.                                                          |
| `slack`    | `post`                          | Post in a Slack channel the bot is in, or as you with an account (`chat:write`).                                              |
| `mailbox`  | `send`, `reply`, `move`, `mark` | Send mail; reply to one (or to everyone on it); move it to archive, trash, junk or a folder; mark it read, unread or flagged. |
| `calendar` | `events`                        | List the events of a day, or of several.                                                                                      |

Packages declare actions with [`@sedge-hq/kit`](./kit.md#actions).

## Community packages

The official catalog works offline. To look beyond it, choose community search in
Connectors or ask sedge to use `find_packages` with a query such as `npm:home automation`.
This sends the search to npm and looks for packages tagged `sedge-kit`. Install a package
by name or from a repository.

```sh
sedge install sedge-slack
sedge install github:someone/sedge-rss
```

A community package's code runs inside the daemon with your rights, and sedge didn't write or
review it: `install` says so and links the package before you confirm. Read it first.

## Your own

When nothing fits, ask sedge to write one: "make a signal for new issues in my repo". It writes a
module with [`@sedge-hq/kit`](./kit.md), you review it, and `create_signal` registers it. Its code
runs inside the daemon with your rights, so read it before you say yes. Sedge removes
temporary build files even if the build fails or you decline. It leaves your source files
alone. The daemon keeps a copy of each module you approve.

In the desktop app, New channel… and New signal… end with **Something else**, which starts that chat for you.
