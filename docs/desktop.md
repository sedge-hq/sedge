---
title: Desktop app
description: How to install, update and uninstall sedge's desktop app (experimental) for macOS, Linux and Windows, what it does, and how it shares one sedge with the command line.
---

The **experimental** desktop app brings chat, projects, apps, workflows and notifications
together in one window. It includes sedge and its runtime. You can use it without installing
Node.js, npm or Bun. The [terminal](./getting-started.md#in-the-terminal) shares the same chats
and settings. Keep it handy if you use an extension that needs a terminal interface.

![The Overview: what sedge is working on and waiting for, each agent's use today, the connections and the latest events](./screenshots/desktop-overview.png)

## Install

Each [GitHub release](https://github.com/sedge-hq/sedge/releases) carries the app as
`sedge-desktop-<version>-<os>-<arch>`, and [sedge.sh](https://sedge.sh) links to the latest one
for your platform (`sedge.sh/download/macos`, `/linux`, `/windows`). Each file has a `.sha256`
beside it to check it with (`shasum -a 256 -c sedge-desktop-….sha256`).

### macOS

Open `sedge-desktop-<version>-macos-universal.dmg` (Apple silicon and Intel) and drag Sedge onto
Applications.

![The disk image: Sedge on the left, Applications on the right](./screenshots/desktop-dmg.png)

The app in a release is signed with sedge's Developer ID and notarized by Apple, and so is the
disk image and the `sedge` inside it. **Only release downloads are signed.** The builds a pull
request's checks make are signed ad hoc, and macOS says "Apple could not verify Sedge.app": that's
expected for those, and right-click › Open lets you run one anyway.

### Linux

Unpack `sedge-desktop-<version>-linux-x64.tar.gz` and run the `install.sh` inside: it puts the app
in `~/.local/opt/sedge-desktop` and adds Sedge to your desktop's app list
(`~/.local/share/applications`), for you alone, with no `sudo`.

```sh
tar -xzf sedge-desktop-*-linux-x64.tar.gz
cd Sedge
./install.sh
```

The x64 build targets glibc 2.39 or newer, as on Ubuntu 24.04 and Debian 13.
It needs GTK 4 and WebKitGTK 6.0, which shows [apps](./apps.md) (`libgtk-4-1` and
`libwebkitgtk-6.0-4` on Debian and Ubuntu). You can also run the program in the unpacked folder as
it is. There's no AppImage yet.

**If an app or the terminal says “Linux couldn’t start the WebKit sandbox”**, chat still
works. Check that `bubblewrap` is installed. On Ubuntu 24.04 and newer, AppArmor can also
stop WebKit from starting in a personal installation.

For a system installation, quit Sedge. If you installed a personal copy with the script,
remove its launcher first with `./install.sh --uninstall` so it won’t take precedence.
An administrator can then run this from the freshly unpacked official release folder after
checking the download against its `.sha256` file.

```sh
sudo ./install.sh --system
```

This installs Sedge in `/opt/sedge-desktop`. On systems with the Ubuntu user namespace
restriction, it adds an AppArmor profile for that administrator-owned executable only.
It keeps any custom profile in place. Open Sedge normally from the app list, as your
own user. To update, quit Sedge and repeat the system installation from the new release.

### Windows

Run `sedge-desktop-<version>-windows-x64-setup.exe`. It installs Sedge for you alone, with no
administrator prompt, in `%LOCALAPPDATA%\Programs\Sedge`, adds it to the Start menu (and the
desktop, if you tick it), and lists it in Apps & features to uninstall.

**Check the download.** Windows builds currently ship unsigned. SmartScreen may warn you.
Download from [Sedge releases](https://github.com/sedge-hq/sedge/releases), and compare
`Get-FileHash .\sedge-desktop-<version>-windows-x64-setup.exe -Algorithm SHA256` in PowerShell
with the matching `.sha256` file. This checks the download against the release. A publisher
signature is a separate check in **Properties → Digital Signatures**. If the hash differs or
you’re unsure of the source, stop. The [release process](./development.md#signing-windows-releases)
also supports signed Windows builds.

The installer and the portable app include the Visual C++ runtime. Keep the DLLs beside
`Sedge.exe` when moving the app. [Apps and dashboards](./apps.md) use Microsoft Edge WebView2.

It needs Windows 10 1809 or later (Windows Server 2019 or later), 64-bit. It draws with Direct3D 11
and Direct2D, on the graphics card or, without one (a virtual machine, a remote session), in
software. If the window doesn't open or doesn't respond, the app's log says why:
`%APPDATA%\sh.sedge.desktop\logs\app.log`. It records each start-up step, the connection to sedge,
the display's scale and the window's size (in points and pixels, with its DPI), and each step of
opening the window again: send it with a report.

`sedge-desktop-<version>-windows-x64.zip` is the portable version: unpack it anywhere and run
`Sedge\Sedge.exe`. If an update stopped with "the archive must hold one directory", your app is
from before the fix: install the latest release over it once, and it updates itself from then on.

## One sedge

The app is a window on the sedge you already have, not a second one. It uses `~/.sedge` (its
config, memory, agents, channels and signals), the same daemon, and pi's own logins and chat
sessions, so a chat started in the app shows up in `sedge` in the terminal and the other way
round.

When no daemon is running, the app starts the `sedge` it ships with; when one is, from the
terminal or at login, it uses that one. Quitting the app leaves sedge running unless you turn that
off in Settings, which can also start sedge at login. The sedge inside the app is
updated with the app: `sedge update` says so instead of updating it.

Check **Settings › sedge in the background** after an update. **Starting…** means the app is
waiting for the service. If you see **No response yet**, the app keeps trying to connect and
switches to **Running** as soon as it gets a reply. If startup fails, check the message there
and `~/.sedge/logs/daemon.log`, then click **Start** after fixing the problem.

In **Settings › Appearance**, choose **Light**, **Dark** or **System**. Pick an accent for
buttons, focus rings and your messages. The app remembers both choices when you reopen it.
The default green matches the website and manual. It gets darker in light mode to keep labels
and links readable.

## Your first chat

1. Sign in with a provider, add a server or choose later. If there's a good
   [local fit](./models.md#run-a-model-on-your-own-computer), you can see what would run here and
   how much space it needs before downloading. Choosing a provider later keeps your draft.
2. Decide whether sedge should start at login and keep working after you quit. Choose when it
   should ask you first, separately for **New chats** and **Background work**. Keep updates in
   the inbox or choose a messaging app to connect from your chat.
3. Pick an idea or start with a blank chat. An idea opens right away as an editable draft.
   Nothing is sent until you press Send. If you chose a messaging app, you can connect it here
   or leave it for later.

![Choose a cloud provider or a local model during setup](./screenshots/desktop-choose-model.png)

![Pick a first message to edit](./screenshots/desktop-onboarding.png)

Press **+** to attach a file or browse commands. Type `/` for commands or `@` for files.
The folder beside **Agents** chooses a project. The brain beside the model changes reasoning
when that model supports it. The current approval mode is always available beside the model.
To change models, select the model in the message box. Your current and recent choices
appear first. Search by provider or model, use the arrow keys to move, then press Return to
choose or Escape to go back. The agent button lets you switch to a conversation with a
particular agent. **Agents** lists what each one does, with **Chat** and **Manage** beside it.

![A new chat with starter ideas and a simple message box](./screenshots/desktop-new-chat.png)

![Agents, what they do and how to start a conversation](./screenshots/desktop-agents.png)

## What it does

- **Chats** with sedge, which can ask first, use Auto or run freely, with streaming, tool calls, slash commands, `@` file mentions, queued and
  steered messages, images and PDFs, and a draft per chat. When the model's provider turns a
  message down (a usage limit, a key that stopped working), the chat says so in the provider's
  words, with Retry beside it. Pick another model before Retry, or before resending a message
  you edited, and the new branch goes to that model.
  While sedge works, the line above the message box shows the current step and elapsed time.
  Select **Waiting for your answer** to jump to a question. **Enter** steers the current turn
  as soon as the current step finishes. **⌘Enter** on Mac or **Ctrl+Enter** on Windows and
  Linux queues the message for the next turn. Reverse those keys in **Settings › Chat**.
  Background conversations accept queued messages only.
  Routine steps appear in one expandable line. Open the line to see the individual actions, then
  open an action to see its input and output. Errors, approvals, commands you ran yourself and
  anything sedge made stay visible in the chat.
  When a tool asks you something, its choices are listed one per line, and one that wants your own
  words (a question's "Type something.") opens a field in the chat for it.
- **Projects**: a folder per project, its chats, its own skills and prompts, a panel with its files
  and its changes since the last commit (each file's diff, with the changed words marked), and
  rewinding a chat (and its files) to before a message.
- **sedge's own conversations**: each agent's, a signal's, a subagent's; posting into them, with
  files.
- **Channels**: where you and sedge talk. New channel… adds one with a form
  built from its settings (the rarer ones under More settings): secrets in hidden fields that go to the keychain, an account picker that
  offers to sign in, and which agent handles it (sedge or one of its agents). A channel shows its
  invitation once it's connected, **New invitation** makes another, and **Remove** disconnects it after
  you confirm.
- **Apps and dashboards**: the [apps](./apps.md) sedge makes for you, each in a tab, and
  dashboards of them as tiles you drag and resize on a grid of square cells. **Ask sedge** beside one
  changes it, or adds a tile.
- **Browser**: sedge's [browser](./browser.md), live and as big as the pane: watch it work, click
  and type in it to take over, or **Pick** elements of the page to send to sedge with comments.
- **Signals**: what wakes sedge when something happens. New signal… opens the same kind of form,
  with a folder chooser for a path (for an MCP server signal, your servers and the chosen server's
  tools to pick from) and the signal's instruction and filters (match, ignore, when,
  debounce, throttle, batch, triage and labels). Each signal has its event log, a dry run and a
  test event, Turn off, Edit… for its agent, instruction and filters, and Remove…. Named values
  (`state.<name>` in conditions) can be set, edited and cleared there too. Channels and Signals
  have the same options as the agent's connect, update_signal, disconnect and set_value tools.
- **Workflows**: what happens to an event, drawn as a graph you edit, with a chat beside it where
  sedge drafts and changes workflows for you ([Workflows](./workflows.md)).
- **New channel and New signal** list every kind there is, sedge's own and the ones you added: type
  to search, ↑ and ↓ to move, Return to pick. One that isn't installed yet is installed first, and its
  form opens. When none fits, **Something else** opens a chat that asks sedge to
  [make one](./channels-and-signals.md#your-own), starting from what you searched for; you finish the
  message and send it. In the terminal, ask sedge the same way: "make a signal for …".
- **Agents**: every agent as a tile with its emoji and colour, the ones working first. Each agent's
  page lists its conversations, and shows today's use against its budget, and its own model,
  workspace, permissions, limits, tools, MCP servers and notifications, each with sedge's value
  when it has none of its own ([Agents](./agents.md#per-agent-settings)). Make one with New agent
  there (or the + beside Pinned), or with New agent… in a channel's or signal's Handled by, which
  hands it that channel or signal: a name and what it's for.
- **Activity**, MCP servers and extensions, each on its own page.
- **Connectors**: the channels and signals you can add, your MCP servers, extensions, skills
  ([add skills](./mcp-and-skills.md#add-skills)) and accounts.
  **Your connections** puts what you use first. Search by service or goal, for example
  `price drop` or `rain`. **Channels** and **Signals** show the full lists, with filters for
  setup status and, for signals, category. **Set up** installs the package if needed and opens
  just the settings for that connector. **Manage** shows the connections you have already
  set up. Use community search to send your query to npm. See
  [Channels and signals](./channels-and-signals.md#connect-one).
  **Extensions** has a **Discover** tab for browsing by topic, searching or pasting
  a source, filters and sorting, and an **Installed** tab for managing what you have. Review the publisher and
  package details before installing. Ask your selected model for a guide, use the local
  instructions, or skip setup and return later from **+ › Set up extensions** in a chat.
  The growing blades beside a search or install mean sedge is working. With reduced motion, the blades stay still.
  See [Extensions](./mcp-and-skills.md#pi-extensions) and [MCP servers](./mcp-and-skills.md#add-mcp-servers).
- **Memory**: each agent's files in a Markdown editor, with find and replace (Ctrl/⌘F); Ctrl/⌘S
  saves.
- **Overview**: what's working and waiting, the calls held for you, today's use, each agent, the
  connections with a problem first, and the latest events.
- **Manual** opens where you left off. Choose **On this page** to jump to a section
  or return to the top. On longer pages you can type a few words to filter the headings.
  Press `/` or Ctrl/⌘F to search across the manual. Try `low battery`, press Enter, then
  choose **Show in Connectors** to see the matching signal. You decide whether to set it up.
  The pages include screenshots and code
  you can copy. Agents can read the same pages with the manual tool or `sedge manual`.

![A project chat in progress with routine steps folded and elapsed time above the message box](./screenshots/desktop-working.png)

![The completed reply with an expandable work summary and chat controls](./screenshots/desktop-chat.png)

![Signals with the form for a new files signal: the folder to watch, its options, and the instruction](./screenshots/desktop-signals.png)

![An agent's page: its purpose, today's use against its budget, its model, workspace and permissions](./screenshots/desktop-agent.png)

![A garden workflow with its decision step open for editing](./screenshots/desktop-workflows.png)

![Search Connectors by task or browse private chats, alerts and connections in use](./screenshots/desktop-connectors.png)

![A low battery search in the manual with a shortcut to the matching signal](./screenshots/desktop-manual.png)

## Tabs

Chats and pages open in tabs, so you can ask in one chat while another works. The tab strip
keeps the current tab in view. Use **All open tabs** when they won't all fit, or **+** for a
new chat. You can still switch and close tabs from the sidebar. Opening a page again returns
to its existing tab.

**Open**, under Pinned, is the open tabs, each beside the one it was opened from. A press goes to one,
× closes it, and its **+** (or ⌘T) starts a new chat in a tab of its own. Pinning a tab's chat, app,
dashboard, workflow or agent moves it up into **Pinned**, where its row stands for the tab: one row
per item, including apps made as dashboard tiles. Unpin it or fold **Pinned** and the tab appears
under **Open** while it's open. A project's chat pins at the top of its project, so its tab stays
in Open. Reloading the window keeps one tab per saved chat or page. Right-click an open tab to
close it or the others, pin what it shows, or bring back the last one closed. Fold Open by its header
when it gets long: the tab you're in stays.

A chat's row shows how it's doing, in Open, Pinned and its project or day alike: green while it works,
yellow when it waits for your answer, blue when it has an answer you haven't seen.

With the sidebar hidden (⌘\, or the button at the top left of each page), ⌃Tab and ⌘1 to ⌘9 go
through the tabs in the sidebar's order (Pinned's open ones, then Open), and ⌘K finds them.

The sidebar starts with New chat, Search and the Filter, then a row of places: **Home** (Overview),
**Apps**, **Flows** (Workflows), **Agents** and **Inbox** (Activity, with the approvals waiting).
A green dot on Inbox marks a [new alert](./notifications.md#read-an-alert-again). A number counts waiting approvals.
Under them, **Pinned** holds what you keep at hand, of every kind: apps, dashboards, workflows,
agents (each with its conversations folded under it; sedge is pinned until you unpin it) and chats.
Its **+** makes a new app, dashboard, workflow or agent. While you filter, Pinned shows everything
that matches, pinned or not. Then **Open** (the tabs), your projects and the days of chats. At the foot, a row of icons opens the other pages
(Channels, Signals, Browser, Memory, Models, Connectors, the Manual), each named when you point at
it; Advanced (all of `config.json`, one field each) is a section of Settings, and sedge in the
background is its last. Every page is in ⌘K too.

Every item's menu (right-click, or its **⋯**) has the same shape: **Open** and what's particular to
it, then **Rename** and **Icon and colour**, then **Pin**, then **Archive** and **Delete**, which
asks first. Closing a tab goes back to the tab you were on before it.

Right-click a chat, an app, a dashboard, a workflow or an agent and choose **Pin** to keep it under
Pinned (a project stays at the top of Projects), with a small pin.

**Archive** takes a chat, an app or a dashboard out of the sidebar, the Apps page and ⌘K without
losing it (an archived app still runs on its dashboards); archiving a project archives its chats with
it. Right-click a day's header to archive that day's chats, or choose **Archive all chats** in ⌘K or
the Filter's options. **Archived** (the Filter's options, ⌘K, or the menu bar) lists everything
archived to bring back, and deletes chats for good.

A page's title renames it where it is: click the name of a chat, an app, a dashboard, a workflow or a
conversation at the top of its page, type, and press Return (Escape leaves it). Click an app's or a
dashboard's icon beside it for **Icon and colour**. A conversation's name is kept by the app (sedge
keeps calling it by its own); a workflow renamed keeps its past runs under its old name.

Closing a tab closes only the tab: the chat stays in the sidebar, with what you typed and didn't send,
and one that's working goes on until it's done. The tabs you had open are there again the next time you
open the app.

| On macOS    | On Windows and Linux     | Does                                              |
| ----------- | ------------------------ | ------------------------------------------------- |
| ⌘N          | Ctrl+N                   | New chat: back to a blank one, if one is open     |
| ⌘T          | Ctrl+T                   | A new tab, with a new chat in it                  |
| ⌘W          | Ctrl+W                   | Close the tab (the last one leaves an empty chat) |
| ⇧⌘T         | Ctrl+Shift+T             | Open the last closed tab                          |
| ⌃Tab, ⌃⇧Tab | Ctrl+Tab, Ctrl+Shift+Tab | The next or previous tab, as the sidebar has them |
| ⌘1 to ⌘9    | Ctrl+1 to Ctrl+9         | A tab by its place in the sidebar (⌘9: the last)  |
| ⌘\          | Ctrl+\                   | Hide or show the sidebar                          |
| ⌘K          | Ctrl+K                   | Search everything, or start something             |
| ⇧⌘W         | Ctrl+Shift+W             | Close the window                                  |
| ⌃\`         | Ctrl+\`                  | Show or hide the terminal                         |

⌘K finds open tabs, apps and dashboards (by their emoji too), chats, pages, projects (a new chat
in one), agents, workflows and conversations, and starts things: a new chat, app (from scratch or a
starter), dashboard or agent. The sidebar's Filter is for the other job: it narrows the sidebar's
lists in place (drafts, pinned, chats without a project, chats asked beside an app) and opens the
sections that have a match. An agent's signal and subagent conversations stay folded under it until
you open them, and it remembers which you opened.

Every list you pick one thing from (an agent, a model, an account, an MCP server or tool, a step to
add) opens the same chooser: type to search, ↑ and ↓ to move, Return to pick, Esc to close.

Four chats besides the one you're in stay ready; the others take a moment when you go back to them, so
that many tabs don't fill your memory.

## Commands in the app

`/` lists the commands, sedge's and pi's, and typing narrows the list loosely (`/sm` finds
`/scoped-models`, and `/model op55` finds Claude Opus 5.5). ↑ and ↓ move through it, held down too;
Return runs the command, Tab completes it. They do what they do in the terminal, in the app's own
way:

| Command                                       | In the app                                                                                         |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `/permissions`                                | Ask first, auto (the judge decides) or run freely, as the button below the message box.            |
| `/model`, `/thinking`                         | Open their lists; with a name, switch to it.                                                       |
| `/scoped-models`                              | Pick the models listed first, as **Your models** (the one new chats use is always among them).     |
| `/local-models`                               | Find, filter and download [local models](./models.md) or connect an MLX runner on Apple silicon.   |
| `/endpoints`                                  | Add a server that speaks OpenAI's API, on the Models page.                                         |
| `/settings`, `/login`, `/logout`, `/mcp`      | Open Settings, Settings › Accounts, or the MCP servers. `/mcp login` and the like run in the chat. |
| `/new`, `/resume`, `/fork`, `/clone`, `/name` | A new chat, finding one, going back to before a message, a copy, a name.                           |
| `/tree`                                       | Every branch of the chat: pick a point to go to.                                                   |
| `/session`, `/copy`, `/compact`               | The chat's numbers, its last answer on the clipboard, a shorter context.                           |
| `/export`, `/import`                          | Save the chat as a page (or `.jsonl`), open one saved as `.jsonl`.                                 |
| `/share`                                      | After you confirm, a secret GitHub gist, with the `gh` command. Not through Radius as pi's can.    |
| `/reload`                                     | Read extensions, skills, MCP servers and settings again.                                           |
| `/trust`                                      | Whether to use the folder's own skills, extensions and settings.                                   |
| `/hotkeys`, `/changelog`, `/bug`, `/quit`     | The shortcuts, what's new, a bug report to sedge (both in your browser), closing the window.       |

`/llama` is the one that needs a terminal: pi draws a screen of its own there.

## Shell commands in the app

`!` runs a shell command in the folder the chat works in: `! git status`. It shows as a small
terminal with the output open, its last 20 lines when it's long (Show earlier lines has the rest),
the exit code when it failed, and buttons to copy the output, fold it, and stop the command while it
runs. sedge sees the command and its output with your next message; `!!` keeps them from it. They're
still there when you open the chat again. A shell command sedge ran itself is one line in the chat,
and looks the same once you open it.

A command can ask you things: `sudo`, `ssh`, `npm init`, a script's `[y/N]`. While it runs, its block
has a line to type in, and the cursor goes there when the command asks (unless you're writing a
message). Return sends the line; ⌃D, or the button at its end, ends the input, for a command such as
`cat` that reads until then. When the command hides what you type, as for a password, the line shows
dots. A hidden answer goes to the command only: it isn't in the output, the chat or any file, and the
model never gets it. Anything else you type shows in the output, as in a terminal, so the model reads
it unless you used `!!`.

When a chat can't connect to some of your MCP servers, a line by the message box says so. It opens to
what's wrong with each, with Try again or Sign in (in your browser) beside it; × closes it.

Only commands you type can ask you. The shell commands sedge runs have nobody to answer them, so a
`sudo` there still fails.

Output has no colours, and a program that draws the whole screen or a menu to move through (`vim`,
`top`) needs a terminal: the app's own (below) or yours. On Windows, commands can't ask for input yet.

In the terminal, `!` commands ask the same way, in a dialog that opens when the command prints a
question or hides what you type; Esc closes it, and Esc again stops the command. One that waits
without asking (`cat`) can't be answered there.

## Terminal

⌃\` (Ctrl+\` on Windows and Linux, or **View → Show Terminal**) opens a terminal under whatever is
open, as an editor has one. It's your own shell, as your account has it (your login shell, home
folder and profile, as Terminal does), in the project of the chat in front, or in your home folder
when there's none: ⌃\` from a project's chat shows that project's terminal, or opens one there.

On macOS it's Ghostty itself (libghostty, Ghostty's embedding library) drawing the terminal: its
rendering, its font with the Nerd Font symbols built in (the icons of `eza --icons`, `lsd` and
fancy prompts), full-screen programs (`vim`, `htop`), and images with the kitty graphics protocol
(`kitten icat`, `yazi`'s previews). Your own Ghostty config (`~/.config/ghostty/config`) applies on
top of the app's colours, size and cursor. On Windows and Linux it draws with ghostty-web
(libghostty's terminal core in a web page): colours and full-screen programs work, the icons come
from a Nerd Font when you have one installed, and images don't show.

**+** opens another, each with a tab of its own above it, named by the folder its shell is in (`~`
for your home), or by the title of a program running in it (Claude Code, `vim`) until you're back
at the prompt. × or `exit` ends a shell and closes its tab, and the panel closes with the last one.
⌃\` again, or the arrow at the right, hides the panel without ending anything: the shells go on, and
what they printed is there when it opens again. Drag its top edge to make it taller or shorter. ⌘C
copies what you selected (Ctrl+Shift+C on Windows and Linux), ⌘-click opens a link in your browser,
and quitting the app ends the shells. **Settings → Appearance** has its cursor: a block, a bar or an
underline, blinking or still.

While you're typing in it, Esc goes to the shell, and so do the app's Control shortcuts on Windows
and Linux (Ctrl+W deletes a word, Ctrl+K cuts a line): ⌃Tab and ⌃\` stay the app's.

The terminal is the desktop app's: `sedge` in a terminal is a terminal already.

## Approvals

In **Settings › Permissions**, pick **Ask first**, **Auto** or **Run freely** right in each
row. The text beside the choice explains what it allows. A chat can override its default below
the message box. An agent can override the background mode under **Manage**. **Use default**
returns that agent to the shared setting.

![Choose when sedge asks for each kind of work](./screenshots/desktop-approval-settings.png)

**Run freely** skips approval for changes such as installing packages, writing files or making
apps and dashboards. It still respects blocked actions. You enter required secrets, answer any
questions you built into workflows and handle sign-in yourself.

When a call needs your approval, it waits for your answer
([Security](./security.md)). The app shows each held call in Activity › Approvals (the sidebar
counts them), in the conversation that asked, and in the menu bar, with who asked, the call, and
an "outside content" tag when a signal or a web page woke the run. Approve and Deny answer it as a
channel's buttons would. When an agent asks to [set something up](./security.md#setting-sedge-up)
(an agent, a package, a signal), the card says all of it, with hidden fields for the secrets it
needs.

![A held shell command in the conversation that asked, with Approve and Deny](./screenshots/desktop-approval.png)

![Activity › Approvals: the calls waiting for an answer, from every agent](./screenshots/desktop-approvals.png)

While the app runs, window open or only in the menu bar, a background run asks there even with no
[channel](./channels-and-signals.md) connected; with neither, a risky call is refused.

## Notifications

While the app runs, it shows sedge's notifications itself (approvals, messages no channel
delivered, finished background work, goals, problems), in place of the ones sedge pops up on its
own; pressing one opens what it's about. The Dock (or taskbar) counts the held approvals. The app
asks for permission once onboarding is done. Settings › Notifications chooses which kinds pop up
and from where, and each agent's page can change them for that agent
([Notifications](./notifications.md)).

![Settings › Notifications: which kinds pop up, and from where](./screenshots/desktop-notifications.png)

## Accounts

Settings › Accounts has two parts:

- **Models**: the AI model providers sedge and your chats think with, how each is signed in
  (subscription or API key), and Add an AI model provider…, which signs in in the app or adds
  an endpoint (Ollama, LM Studio, llama.cpp, Unsloth, vLLM, Azure OpenAI, Microsoft Foundry). Search
  finds a provider by any of its names: "claude" finds Claude by Anthropic
  ([Models](./models.md), which also has the ones that run on your computer).
- **Services**: the accounts your features sign in to, with what uses each and what it may do.
  Add a service account… offers Google, Microsoft, GitHub, Slack and Custom… for any OAuth 2.0
  service. Start with basic sign-in or select the access your connector needs. You can grant more
  later. Choose [Continue with Google](./accounts.md#shared-google-sign-in) for basic
  sign-in or select **Mail** to include Gmail. Sign-in and renewal pass through auth.sedge.sh.
  **Advanced** lets you use your own Google registration.

![Models: sedge's default model, the chat's, and the providers, the signed-in ones first](./screenshots/desktop-models.png)

Telegram, MQTT and other connections use a token you paste when you connect them, in Connectors.

## Updates

For a [Linux system installation](#linux), **Update instructions** opens the steps above.
Other installations update the app and the `sedge` inside it together. It checks the latest release at launch
and every six hours (Settings › sedge in the background › Check automatically turns that off),
and Check for Updates… in Settings or the menu bar checks now. When there's a new version, the
app asks, then installs it now (Install and Relaunch) or when you quit (Install on Quit).
A new version reaches the app once it's built for every platform, up to an hour or so after npm has
it. When a check fails, Settings says why and what to do.

Each release's update is described by a signed manifest (`latest.json`): the app accepts only one
signed with sedge's update key, and only an archive whose SHA-256 matches it. On macOS the new app
must also carry a valid signature, or it isn't installed. A sedge the app started, or the login
service, restarts into the new version once its current run is done, also when the app installs the
update on quitting; a sedge you started in a terminal is left as it is.

When the sedge running came from the terminal instead (the installer, npm, bun or pnpm), it updates
itself, and Settings › sedge in the background has a row, The sedge command's updates, that checks
for a newer one.

## Known limits

- Windows: the file panel and file snapshots need Git on the `PATH`, and the app isn't signed.
- Linux: no AppImage; notifications and the tray depend on your desktop.
- Choosing a folder with a dialog uses the system's own: on Linux that needs `zenity`; without
  it, drop the folder on the sidebar.

## Uninstall

Quit the app first (its icon in the menu bar or notification area › Quit).

- **macOS**: drag Sedge from Applications to the Trash.
- **Windows**: Settings › Apps › Installed apps › Sedge › Uninstall (or delete the portable
  folder). The uninstaller offers to stop the sedge inside the app first, closes the app, and
  asks whether to remove the app's own settings too. Silently:
  `%LOCALAPPDATA%\Programs\Sedge\unins000.exe /VERYSILENT` stops sedge and keeps the settings
  (add `/REMOVESETTINGS` to remove them).
- **Linux**: `~/.local/opt/sedge-desktop/install.sh --uninstall` removes a personal installation.
  For a system installation, run `sudo /opt/sedge-desktop/install.sh --system --uninstall`.
  This also removes the AppArmor profile if it is still the one Sedge installed. If you ran
  Sedge straight from the unpacked folder, just remove that folder.

Your sedge stays: its data in `~/.sedge`, and the daemon if it's running or starts at login
(`sedge stop`; turn off start at login in Settings first, or remove sedge itself with
`sedge uninstall`). The app keeps its own settings (window, drafts, projects) and its log in a
folder named `sh.sedge.desktop`: `~/Library/Application Support/sh.sedge.desktop` on macOS,
`%APPDATA%\sh.sedge.desktop` on Windows and `~/.local/share/sh.sedge.desktop` on Linux; delete
that folder too to remove everything.
