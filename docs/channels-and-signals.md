---
title: Channels and signals
description: Talk to sedge from Telegram, Slack or Discord, and wake it when something happens elsewhere.
---

- A **channel** is a conversation between you and sedge: Telegram, Slack, Discord, or whatever else you can imagine.

description: Talk to sedge from Telegram, Slack or ntfy, and wake it when something happens elsewhere.
---

- A **channel** is a conversation between you and sedge: Telegram, Slack, ntfy, or whatever else you can imagine.
  Your messages wake it; its answers and questions come back there.
- A **signal** is something happening elsewhere: CI failed, a feed changed, a price moved. It
  wakes sedge with your instruction for what to do then.

Both are connected the same way, and both come in **kinds** that packages provide.

## Connect one

Ask in the TUI, in your own words:

> set up telegram
>
> tell me when the CI on main fails

sedge finds or installs the kind, shows you what it will connect, and asks for any secret
(a token, a password) in a hidden field. Secrets go to your OS keychain (macOS Keychain,
libsecret on Linux, Windows Credential Manager); the config file only names them. Where there's
no keychain, an owner-only file in `~/.sedge` stands in.

The tools it uses, if you want to ask for them by name: `channels`, `signals`,
`find_packages`, `install`, `uninstall`, `connect` and `update_signal` (with filters, windows,
triage and labels), `disconnect`, `invite`,
`create_signal`. See [Commands](./commands.md).

## Pairing a channel

A channel answers only accounts you paired. Connecting one gives you an **invite** with a one-time
code: on Telegram a link (`https://t.me/<your bot>?start=<code>`) to open on your phone; on Slack
and Discord a message to send the bot in a DM (`pair <code>`). That account is paired, and the code is spent. Codes expire after 30 minutes. Anyone else who writes to your
bot, with or without a code, gets no answer at all.
a message to send the bot (`pair <code>`); on ntfy a message to publish to the topic (`pair <code>`). That account is paired, and the code is spent. Codes expire after 30 minutes. Anyone else who writes to your
bot, with or without a code, gets no answer at all. ntfy has no accounts, only a topic: what's
paired is the topic, so anyone who can publish to it is you ([ntfy](#ntfy)).

To pair another account, or after a link expired, ask for a new invite (`invite` tool).

## What a channel can do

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
recent event log and filter history. A new folder watch with the same name starts from what's
in the folder when you connect it. Workflows that listen for that name can run on new events.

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

| Kind        | Type    | Package                                                                                                                                  |
| ----------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `telegram`  | channel | [`@sedge-hq/telegram`](https://github.com/sedge-hq/sedge/blob/main/packages/telegram)                                                    |
| `slack`     | channel | [`@sedge-hq/slack`](https://github.com/sedge-hq/sedge/blob/main/packages/slack)                                                          |
| `whatsapp`  | channel | [`@sedge-hq/whatsapp`](https://github.com/sedge-hq/sedge/blob/main/packages/whatsapp): your own WhatsApp, and who else may talk to sedge |
| `imessage`  | channel | [`@sedge-hq/imessage`](https://github.com/sedge-hq/sedge/blob/main/packages/imessage): your own iMessage, on a Mac                       |
| `discord`   | channel | [`@sedge-hq/discord`](https://github.com/sedge-hq/sedge/blob/main/packages/discord): DM your bot                                         |
| `ntfy`      | channel | [`@sedge-hq/ntfy`](https://github.com/sedge-hq/sedge/blob/main/packages/ntfy): push notifications on your phone, replies and approvals   |
| `email`     | channel | [`@sedge-hq/mail`](https://github.com/sedge-hq/sedge/blob/main/packages/mail): write to sedge, and it answers by email                   |
| `mailbox`   | signal  | [`@sedge-hq/mail`](https://github.com/sedge-hq/sedge/blob/main/packages/mail): new mail in a mailbox                                     |
| `calendar`  | signal  | [`@sedge-hq/calendar`](https://github.com/sedge-hq/sedge/blob/main/packages/calendar): before each event, and the day's agenda           |
| `github-ci` | signal  | [`@sedge-hq/github`](https://github.com/sedge-hq/sedge/blob/main/packages/github): Actions runs that fail                                |
| `github`    | signal  | [`@sedge-hq/github`](https://github.com/sedge-hq/sedge/blob/main/packages/github): reviews asked of you, assignments, mentions           |
| `web-page`  | signal  | [`@sedge-hq/web`](https://github.com/sedge-hq/sedge/blob/main/packages/web): a page whose text changes                                   |
| `web-value` | signal  | [`@sedge-hq/web`](https://github.com/sedge-hq/sedge/blob/main/packages/web): a value on a page or from an API, and the site going down   |
| `feed`      | signal  | [`@sedge-hq/web`](https://github.com/sedge-hq/sedge/blob/main/packages/web): new posts on an RSS or Atom feed                            |
| `stream`    | signal  | [`@sedge-hq/web`](https://github.com/sedge-hq/sedge/blob/main/packages/web): messages over server-sent events or a WebSocket             |
| `webhook`   | signal  | [`@sedge-hq/local`](https://github.com/sedge-hq/sedge/blob/main/packages/local): HTTP POSTs to a local address                           |
| `files`     | signal  | [`@sedge-hq/local`](https://github.com/sedge-hq/sedge/blob/main/packages/local): files created, changed or removed in a folder           |
| `command`   | signal  | [`@sedge-hq/local`](https://github.com/sedge-hq/sedge/blob/main/packages/local): what a shell command prints                             |
| `mcp`       | signal  | [`@sedge-hq/local`](https://github.com/sedge-hq/sedge/blob/main/packages/local): one of your MCP servers, asked on a schedule            |
| `syslog`    | signal  | [`@sedge-hq/local`](https://github.com/sedge-hq/sedge/blob/main/packages/local): syslog from a NAS, router or server                     |
| `presence`  | signal  | [`@sedge-hq/local`](https://github.com/sedge-hq/sedge/blob/main/packages/local): a device joining or leaving the local network           |
| `system`    | signal  | [`@sedge-hq/local`](https://github.com/sedge-hq/sedge/blob/main/packages/local): battery, power, disks, sleep and screen lock            |
| `mqtt`      | signal  | [`@sedge-hq/mqtt`](https://github.com/sedge-hq/sedge/blob/main/packages/mqtt): messages on MQTT topics                                   |

What each signal reports as details, for `when` conditions:

| Kind        | Details                                                                                                                                             |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `github-ci` | `url`, `by` (who pushed)                                                                                                                            |
| `github`    | `url`; `pullRequest` (true or false) for assignments                                                                                                |
| `web-page`  | `url`, `removed` (lines that went away)                                                                                                             |
| `web-value` | `event` (`changed`, `down`, `up`), `url`, `value`, `previous`; `changed` for fields; `error` when down                                              |
| `feed`      | `url`                                                                                                                                               |
| `stream`    | `url`, `event` and `id` (SSE), `data` (JSON as values)                                                                                              |
| `webhook`   | `path`, `event` (GitHub's event header, when sent), `body`                                                                                          |
| `mqtt`      | `topic`, `payload`                                                                                                                                  |
| `mailbox`   | `from`, `name`, `to`, `cc`, `subject`, `date`, `messageId`, `text`, `attachments`                                                                   |
| `calendar`  | `title`, `start`, `end`, `allDay`, `location`, `organizer`, `description`; the agenda's `events`                                                    |
| `syslog`    | `severity`, `level` (0 to 7), `facility`, `host`, `app`, `pid`, `time`, `message`, `from`                                                           |
| `presence`  | `event` (`joined`, `left`), `present`, `device`, `name`, `ip`, `mac`, `lastSeen`                                                                    |
| `system`    | `event` (`on-battery`, `on-power`, `battery-low`, `disk-full`, `woke`, `locked`, `unlocked`), `battery`, `onPower`, `path`, `used`, `free`, `slept` |
| `mcp`       | each new item as it came (`id`, `title`…), or the whole answer as JSON when it is JSON                                                              |
| `files`     | none: use `text`, which lists what was created, changed and removed                                                                                 |
| `command`   | none: use `text`, the lines it printed                                                                                                              |

Install a package with `sedge install <name>`: an official short name (`telegram`, `slack`,
`discord`, `github`, `web`, `local`, `mqtt`, `mail`, `calendar`) means `@sedge-hq/<name>`; anything else is an npm name as written,
`ntfy`, `github`, `web`, `local`, `mqtt`, `mail`, `calendar`) means `@sedge-hq/<name>`; anything else is an npm name as written,
or the path of a package folder. A folder is packed the way it would be published, along
with the workspace packages it depends on, so you can try a package before it's on npm.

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
- **`presence`** pings a device (`device`: an address or a name) every minute and reads the ARP
  table (`mac`: its hardware address, so a changing address doesn't lose it). It says when the
  device joins, and that it left only after `away` minutes without an answer (default 5), since
  phones sleep their Wi-Fi. Works on macOS, Linux and Windows; on Linux an ARP answer counts too.
- **`system`** reports this machine being unplugged or plugged in, the battery at 20% (`battery`),
  a disk 90% full (`disk`, for the disks holding `paths`), waking from sleep, and with
  `lock: true` the screen locking. It reports changes only.

## GitHub

`@sedge-hq/github` has two signals: `github-ci` (Actions runs that fail on `repo`, optionally one
`branch`) and `github` (reviews asked of you, issues and pull requests assigned to you, and
mentions; narrow it with `watch` and `repos`). Each signs in one of two ways; give exactly one:

- **`token`**: a token you paste (a fine-grained token that can read the repositories, and their
  Actions for `github-ci`). It goes to the keychain.
- **`account`**: the name of a GitHub account you signed in to in the browser
  ([Accounts](./accounts.md#github)). It asks for the `repo` scope, which reads private
  repositories too.

`api` points both at GitHub Enterprise. Connections made with a token keep working as they are.

## Values and streams on the web

`@sedge-hq/web` reads more than a page's text:

- **`web-value`** reads one value (`select`: a CSS selector, `.price` or
  `meta[itemprop="price"]@content`, or a JSON path, `data.price`) or several named `fields`, from
  a page or an API (with `method`, `body`, `headers`, and a `token` from the keychain, or an
  `account` you signed in to), and reports when it changes, with `value` and `previous`. Text that's plainly a number is read as
  one (`$1,299.00` is 1299), so `when: value < 500` works. After `failures` failed looks in a row
  (default 3) it reports the site `down`, and `up` when it's back. Pages are read without running
  their scripts.
- **`stream`** keeps a connection to a server-sent events address or a WebSocket and reports each
  message, with JSON laid out in `data`. It reconnects with backoff and resumes SSE with
  `Last-Event-ID`; for a WebSocket, `send` lists messages to send on connecting (Home Assistant's
  auth and subscribe). ntfy, Gotify and Home Assistant work this way; see the
  [`@sedge-hq/web` README](https://github.com/sedge-hq/sedge/blob/main/packages/web).

All four web signals (`web-page`, `web-value`, `feed`, `stream`) take an optional **`account`**:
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

Choose **Connectors › Signals › Calendar** or ask sedge for a daily agenda. Calendar uses an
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
Messages are Markdown, rendered in the web app and shown as written on phones. It resumes from the
last message it saw, so nothing you publish while it's off is lost (ntfy.sh keeps messages for 12
hours).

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

Anyone can publish channels and signals. Ask sedge to look ("is there a Slack channel?") and it
searches npm for packages tagged `sedge-kit` (`find_packages`), showing who published each. Install
one by its npm name, or straight from a repository:

```sh
sedge install sedge-slack
sedge install github:someone/sedge-rss
```

A community package's code runs inside the daemon with your rights, and sedge didn't write or
review it: `install` says so and links the package before you confirm. Read it first.

## Your own

When nothing fits, ask sedge to write one: "make a signal for new issues in my repo". It writes a
module with [`@sedge-hq/kit`](./kit.md), you review it, and `create_signal` registers it. Its code
runs inside the daemon with your rights, so read it before you say yes.

In the desktop app, New channel… and New signal… end with **Something else**, which starts that chat for you.
