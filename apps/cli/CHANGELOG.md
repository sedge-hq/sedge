# sedge

## 0.28.0

### Minor Changes

- [#118](https://github.com/sedge-hq/sedge/pull/118) [`f09e809`](https://github.com/sedge-hq/sedge/commit/f09e8097f9c3af425d08ae5e0eb1728b5eadffa4) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Find channels and signals by what you want to do in Connectors, with `/connectors` in a terminal chat or with `sedge connectors` at the command line. Pair a private chat on Matrix, Mattermost, Rocket.Chat or Zulip. Follow Telegram posts and Slack activity. Watch a group conversation without giving the group control of your agent. Get alerts about the weather, Bluesky posts, Home Assistant, service incidents, calendar edits, releases, connected devices and more. Set a signal to stop after one match. Choose a fixed alert in the app or terminal to get a message without a model call. Installing a new connector from an older package checks for an update. Setup uses choices and explanations from each connector, with clearer invitations and faster startup when one package offers several kinds. Long manual pages open on the instructions, with a searchable outline always in reach.

### Patch Changes

- [#134](https://github.com/sedge-hq/sedge/pull/134) [`201be93`](https://github.com/sedge-hq/sedge/commit/201be93ce9781f378051163933cad5e728c6147e) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Remove temporary build files after preparing a custom channel or signal, even if the build fails or you decide against registering it.

- [#126](https://github.com/sedge-hq/sedge/pull/126) [`acc8b7e`](https://github.com/sedge-hq/sedge/commit/acc8b7efcef81c5a3e41f0e95f82244374e0b62b) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Find connectors in the manual by task or name, even before you install them. Open the matching setup from desktop help and jump to the right section when you select a table entry.

- [#125](https://github.com/sedge-hq/sedge/pull/125) [`6c9b748`](https://github.com/sedge-hq/sedge/commit/6c9b74863ddc04f92aa1ee66f9923191d813ad91) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Find the right connector first on desktop and in the terminal. For example, “watch Slack” brings up channel and thread alerts first, while “chat on Slack” brings up a private conversation.

- [#123](https://github.com/sedge-hq/sedge/pull/123) [`834bafa`](https://github.com/sedge-hq/sedge/commit/834bafa68ce9499d3ba828d302984313b4ef4cf3) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Paste a Slack or Discord link to follow a conversation. Catch up on replies in one Slack thread after a restart. Compare up to 32 readings with different formats and thresholds on one meter. Inbox shows what changed first, even in a narrow window.

- [#130](https://github.com/sedge-hq/sedge/pull/130) [`fe53cf6`](https://github.com/sedge-hq/sedge/commit/fe53cf63e8d960472c8fc3fd3a0134cde3cf9460) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The desktop app remembers your theme and accent. Pick a color for buttons, focus rings and your messages in **Settings › Appearance**. The default green is darker in light mode, matching the website and manual.

- [#133](https://github.com/sedge-hq/sedge/pull/133) [`a31173a`](https://github.com/sedge-hq/sedge/commit/a31173a90d9f76f034b283f2a59246ee21beebdb) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - If Linux blocks the WebKit sandbox, Sedge keeps chat open and shows setup help in apps and the terminal. On Ubuntu an administrator can install Sedge for everyone with `sudo ./install.sh --system` to let WebKit start without changing system-wide restrictions.

- [#122](https://github.com/sedge-hq/sedge/pull/122) [`3838673`](https://github.com/sedge-hq/sedge/commit/383867309ffdbad429fd9d756918a72e9c96896c) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Choose live updates for a Discord channel, watch a named Bonjour device or track several readings on one meter. Inbox shows which event triggered a fixed alert while messages and notifications keep the words you chose.

- [#121](https://github.com/sedge-hq/sedge/pull/121) [`b43e827`](https://github.com/sedge-hq/sedge/commit/b43e82706ab1ee4cbbffd0543ddaa1bd45739426) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Read fixed alerts and workflow updates in Inbox or with `sedge dash inbox`. With no messaging channel configured, sedge keeps alerts on this computer and no longer reports a delivery failure. A watch that stops after its first match or at the time you chose no longer triggers a warning.

- [#124](https://github.com/sedge-hq/sedge/pull/124) [`23f14ef`](https://github.com/sedge-hq/sedge/commit/23f14efdd3d8d5b791d0df6c2709375ae000055d) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Start a new Matrix room watch without replaying earlier messages, even if you just removed and added the same room. Restarting an existing watch still catches up on missed posts.

- [#135](https://github.com/sedge-hq/sedge/pull/135) [`cbb8654`](https://github.com/sedge-hq/sedge/commit/cbb8654986b8bc8b4b1cf54ea6d37f29a4d8c858) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Skip recent messages and button presses when ntfy sends them again after reconnecting. Messages ignored before pairing stay ignored.

- [#136](https://github.com/sedge-hq/sedge/pull/136) [`f5a0c20`](https://github.com/sedge-hq/sedge/commit/f5a0c207fd455b6991443060973006ee7e972cd9) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Use Pi’s custom folder when `PI_CODING_AGENT_DIR` is set so chats and background runs can find the MCP servers saved in Connectors. Sedge’s own folder settings still take priority.

- [#127](https://github.com/sedge-hq/sedge/pull/127) [`ee4ec11`](https://github.com/sedge-hq/sedge/commit/ee4ec115fcd27a4e2f9dd984868f6c7651380943) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Keep a dashboard app visible in the sidebar when you open or pin it. Fold Pinned or unpin the app to find its tab in Open. Reloading the window no longer doubles up open chats.

- [#128](https://github.com/sedge-hq/sedge/pull/128) [`d123fc7`](https://github.com/sedge-hq/sedge/commit/d123fc7514065748fece87bdcbce6fb991747aa0) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Choose **Continue with Google** on desktop or in the terminal. Select **Mail** in the app or ask to connect Gmail in chat. Basic sign-in only asks for your email address. The sign-in service handles codes and tokens during sign-in and renewal without storing them. You can still use your own Google registration.

- [#137](https://github.com/sedge-hq/sedge/pull/137) [`b4dfdd7`](https://github.com/sedge-hq/sedge/commit/b4dfdd7f0901de949bd34d459c5c70d37e96bcb2) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Skip redelivered events before sending a fixed alert, starting a workflow or replacing a pending wake. Page, folder, command and MCP watches can report a change again when the same condition returns.

- [#120](https://github.com/sedge-hq/sedge/pull/120) [`caf5100`](https://github.com/sedge-hq/sedge/commit/caf5100dc543aba5f865e287b48654314935240e) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Search for “site down” to get an alert when a website goes offline or recovers. Searching for “low battery” or “Slack mentions” preselects that event when you set up a new watch. Choose a different event under **Events** or keep the suggestion.

- [#132](https://github.com/sedge-hq/sedge/pull/132) [`898a098`](https://github.com/sedge-hq/sedge/commit/898a098d6be32c687fd60599cdcb68f82d9c2204) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Turn on **Include replies** for a Slack channel to follow replies to the 15 most recent posts. Sedge catches up on those threads after a restart. To keep following a single conversation, paste its message link instead.

- [#129](https://github.com/sedge-hq/sedge/pull/129) [`168b22e`](https://github.com/sedge-hq/sedge/commit/168b22e32298f1c96eff4c8e9b2de2cd26b8466e) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The website, sign-in pages and manual now match the desktop app’s charcoal dark theme. Light mode uses the same neutral surfaces with darker green links for readability.

## 0.27.0

**Check your approval settings after updating.** In **Run freely**, sedge can now install and remove packages and save apps and dashboards without a second prompt. This also applies to chats that use the existing Run freely default. Choose **Ask first** or **Auto** to review setup changes. Background work still defaults to Ask first. Explicit blocks, required credentials and permissions from your operating system or provider still apply.

### Getting started

- Choose a provider or a local model that fits your computer, set separate defaults for chats and background work, then start with a blank chat or an editable suggestion.
- In the terminal, use `/sedge setup` to pick a model and set approvals. Use `/sedge starters` to browse ideas. On a fresh install, the terminal shows **Choose a model to start** from the first screen. The terminal stays responsive while the background service starts.
- Filter local models by download size, type, fit and format. Compare versions and page through more results. On Apple silicon, you can also find MLX models to run in a separate app. Cancelling a download no longer leaves a file error.

### Chat, apps and extensions

- Choose a project, agent and reasoning level from the composer. See current work and elapsed time while a reply is in progress. Expand grouped commands to inspect them. **Enter** steers the current reply. **Command+Enter** on Mac or **Ctrl+Enter** on Windows and Linux queues the next message.
- Switch tabs or return from a chat preview without losing your place or unsaved work in an open app. Dashboard cards and controls fit smaller windows. App checks wait for data to load and flag overlapping labels.
- Search, filter and page through extensions. Open **Details** or **Install** from the list. Choose a guide from the named model, use local instructions or skip setup. Reopen it from **Installed** or `/extensions setup`. Check which model will receive the package notes and actions before you continue.
- In small windows, switch between the full canvas and step settings without losing your place. Fit centers your workflow above the zoom controls. Tidy up separates branches, and dragging a wire to an edge brings the new step into view. Cards show the question or app name, with full details on hover.
- Browse the [desktop tour](https://sedge.sh/) and copy a prompt from any of the seven app examples. Screenshots load at a size suited to your screen.

### Accounts and background work

- Sign in to Microsoft and GitHub without creating a developer app. GitHub uses a one-time code. Choose additional permissions when connecting a service. Cancelling sign-in stops the pending request, and connections that share an account can renew access together.
- Mailbox setup shows the signed-in address and accepts a mail folder or Gmail label directly. Gmail still needs a personal registration while Google reviews shared access. Invited testers can try [Google identity sign-in](https://auth.sedge.sh/google). Review [what the hosted service sees](https://sedge.sh/docs/privacy) before connecting.
- Pausing a signal keeps its place. Removing a connection and reusing its name starts fresh, including watch history and channel pairings. Each sedge home keeps its own browser session.

### Installation

- Standalone builds include file and text search. Add supported package-based MCP servers without installing Node.js or npm. Some third-party extensions have their own requirements.
- The Windows installer includes the required runtime files. Linux builds support more distributions and can start without a user service.

[Getting started](https://sedge.sh/docs/getting-started) · [Desktop guide](https://sedge.sh/docs/desktop) · [Account permissions](https://sedge.sh/docs/accounts) · [Setup and chat](https://github.com/sedge-hq/sedge/pull/114) · [Workflows and tour](https://github.com/sedge-hq/sedge/pull/116) · [Terminal startup](https://github.com/sedge-hq/sedge/pull/117)

## 0.26.2

### Patch Changes

- [#112](https://github.com/sedge-hq/sedge/pull/112) [`cd3f090`](https://github.com/sedge-hq/sedge/commit/cd3f09027354391b85c99daa8ec92af959b2512e) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - pi 1.10.0 (and pi-durable with it): GPT-6.3 Astra on OpenAI and ChatGPT sign-ins, and pi's fixes
  since 1.8.0. In the app, the default for new chats comes first under Settings → Models and on the
  Models page, and its thinking level shows what's set instead of "Default thinking". After the app
  updates, it restarts its own sedge into the new version even when that sedge had restarted itself
  before, so what the update added works at once instead of failing with "Unknown request tag".

## 0.26.1

### Patch Changes

- [#109](https://github.com/sedge-hq/sedge/pull/109) [`43b8c45`](https://github.com/sedge-hq/sedge/commit/43b8c458b8ceaed0214d62521dbf07ffeb6f7ff7) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The app's default model for new chats now works in the installed app: it showed "pi's own pick" and
  changing it did nothing, because the app isn't allowed into pi's folder. The daemon reads and
  changes it now. It sits under Settings → Models, right below sedge's default model; when the two
  differ the app says so, and **Use sedge's** makes them match. Settings also shows what failed when a
  change doesn't go through, instead of nothing.

## 0.26.0

### Minor Changes

- [#108](https://github.com/sedge-hq/sedge/pull/108) [`48f2a28`](https://github.com/sedge-hq/sedge/commit/48f2a2876041f97abfa73649194bf50ea16991e5) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - sedge can give a connector an emoji (`set_icon`): a channel or signal kind it made, an MCP server, an
  account or an extension, shown on its card in the desktop app (`icons` in config.json). An account's
  card also says what it was signed in for, so two X accounts read apart (`81NARY · for x-publisher`).

### Patch Changes

- [#106](https://github.com/sedge-hq/sedge/pull/106) [`77aba74`](https://github.com/sedge-hq/sedge/commit/77aba74c6574d72cd0304df5c71dfeb4fc02fcb6) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The desktop app: Models → New chats (and Settings → Chat) sets what a new chat starts on, model and
  thinking level, saved as pi's default so the TUI's new sessions use it too. An open chat that's still
  empty moves to it at once, so a new chat no longer needs the app restarted to show it.

- [#103](https://github.com/sedge-hq/sedge/pull/103) [`269452a`](https://github.com/sedge-hq/sedge/commit/269452ab50a64d51f7c2b014bbdf156df79636e8) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `web_fetch` asks for Markdown first (`Accept: text/markdown`), so a site that serves its pages as
  Markdown for agents sends them as they are, instead of sedge converting their HTML.

- [#101](https://github.com/sedge-hq/sedge/pull/101) [`dbe6176`](https://github.com/sedge-hq/sedge/commit/dbe6176768d62c6aeccb8c965540dc88b90ae0d2) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The desktop app: the composer no longer says "↩ send · ⇧↩ new line" under what you type; the send
  button says it already. The hints for a run in progress and for an open list stay.

- [#102](https://github.com/sedge-hq/sedge/pull/102) [`5e8bae3`](https://github.com/sedge-hq/sedge/commit/5e8bae3f154c011a43569abacbc2212976e92d6c) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The desktop app: a tool's question lists its choices one per line, and a long choice wraps inside
  the card instead of running past it. Picking "Type something." (or any tool asking for text) opens
  a field in the chat to type your answer, instead of asking the same question again.

- [#104](https://github.com/sedge-hq/sedge/pull/104) [`b5eabbd`](https://github.com/sedge-hq/sedge/commit/b5eabbd5d987e9c774b299cbad3392563c4dcd6c) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Signing in to a provider sedge has no client ID for (X, say) no longer ends with "the user
  cancelled" when you have none yet: sedge says what to register with the provider and the redirect
  address to give it, and asks for the client ID again on the next sign-in. A sign-in that didn't
  happen shows as not done, rather than "✓ Done".

- [#107](https://github.com/sedge-hq/sedge/pull/107) [`058f694`](https://github.com/sedge-hq/sedge/commit/058f694f7488b9071f29a0bbd397e7112b5bd4a1) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The desktop app's workflow canvas: drag from a step's input dot onto another step to wire that step
  into it, from the output you drop on or its first unwired one. Looping a Repeat's `again` back to an
  earlier step works from either end.

## 0.25.2

### Patch Changes

- [#98](https://github.com/sedge-hq/sedge/pull/98) [`7e17ba6`](https://github.com/sedge-hq/sedge/commit/7e17ba689ef5a6f18a6734486997a436ae6c86ab) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The desktop app: a message you edit and resend, a Retry, or a branch goes to the model and thinking
  level you picked, instead of back to the one the chat started with. Picking GPT after Claude
  refused, then resending, now asks GPT.

## 0.25.1

### Patch Changes

- [#96](https://github.com/sedge-hq/sedge/pull/96) [`d266a45`](https://github.com/sedge-hq/sedge/commit/d266a4500f8374ba6a06cc727fe39718fdd002c0) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The desktop app's chats show when the model's provider turns a message down (a usage limit, a key that stopped working), in the provider's words, instead of the reply quietly disappearing.

## 0.25.0

### Minor Changes

- [#94](https://github.com/sedge-hq/sedge/pull/94) [`b0015d6`](https://github.com/sedge-hq/sedge/commit/b0015d638a4d2c272b7a425e9dba94429f4d5bb5) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The daemon's agents cost less and know more about what happened. Their system prompt stays the same from run to run, so the provider's prompt cache keeps working; who's watching, outside content, the other agents and the memory index each have a part of their own, sent again only when it changes. A new `history` tool shows what became of a signal's events that never woke an agent (filtered, throttled, skipped by triage, handled by a reaction) and how a workflow's runs went. Runs show how much of their input came from the prompt cache. The cheap models that judge, triage and decide get room to think, and an answer from them that can't be read is logged; a goal whose judge can't be read stops and says so instead of using up its rounds. `ls`, `find` and `grep` say when they leave results out, a subagent that ends without an answer says so, the prompt only names tools an agent is offered, and a signal with a model of its own gets a conversation of its own.

## 0.24.0

### Minor Changes

- [#92](https://github.com/sedge-hq/sedge/pull/92) [`9549e81`](https://github.com/sedge-hq/sedge/commit/9549e8158650a155724de9c8ceac866bb1d07ac3) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The desktop app has a terminal: Ctrl+` opens your own shell under whatever is open, in the front chat's project. On macOS Ghostty itself draws it (libghostty), with its font and Nerd Font symbols, images through the kitty graphics protocol, and your Ghostty config; elsewhere libghostty's terminal draws it in a web view. Several at once, each in a tab named by its folder or the program running in it; hiding the panel keeps them running, and `exit` closes one. Settings → Appearance has its cursor.

## 0.23.0

### Minor Changes

- [#89](https://github.com/sedge-hq/sedge/pull/89) [`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Dashboards are finer and smoother: the grid is 48 columns wide (cells about 25 points), so tiles move and resize in smaller steps, and dashboards and app sizes from the 24-column grid are converted once so they look as they did. Tiles slide out of the way as you move or resize one and settle into place when you let go, the grid you drop onto reaches the bottom of the board, and picking a tile up no longer stalls on drawing it.

- [#89](https://github.com/sedge-hq/sedge/pull/89) [`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - New official channel: `@sedge-hq/discord`. DM a Discord bot of your own and sedge answers there:
  say "set up discord" (or `sedge install discord`), give it the bot token, and send the bot
  `pair <code>` with the code sedge shows you. It connects to Discord's Gateway, so nothing has to be
  reachable from the internet. Only DMs from your paired account reach sedge; messages in servers and
  from anyone else get no answer. It shows typing while sedge works, splits long answers, turns
  choices into buttons, sends and receives files, and passes on the message you replied to. The
  desktop app offers it under New channel.

- [#89](https://github.com/sedge-hq/sedge/pull/89) [`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - New official channel, `@sedge-hq/ntfy` (`sedge install ntfy`): what sedge tells you arrives as a push notification on your phone through ntfy, on ntfy.sh or a server of your own, with no account. Publish to the topic to write to sedge; up to three choices are buttons (approve or deny from the notification), more are a numbered list you answer by number; files go both ways as attachments. It pairs when you publish `pair <code>` to the topic, resumes where it left off after a restart or a dropped connection, and refuses a topic short enough to guess unless a token protects it, since on ntfy.sh the topic's name is the lock. The desktop app offers it under New channel.

- [#89](https://github.com/sedge-hq/sedge/pull/89) [`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Point at a part of an app to ask about it: **Point** in an app's bar (or the bar of an app beside a chat) outlines the part under the pointer with what it is, ↑ and ↓ widen and narrow it, and a click puts it above your message to sedge, which gets what it is, where, its text and enough of its code to find it. Shift-click picks more than one; Esc stops.

- [#89](https://github.com/sedge-hq/sedge/pull/89) [`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Apps are React now: sedge writes them with shadcn/ui on ui-sdk, Tailwind, TanStack Router and Table, Recharts and its own parts (a header, stats, cards side by side, a table with filters and search), and builds them with Bun when they're saved, so they come out aligned whichever model writes them. An app that doesn't build goes back to sedge with the file and line before you're asked. Once it's open beside the chat, sedge checks its layout at its width, 700 and 400 points (things past the edge, cut-off text, overlapping or misaligned blocks, script errors) and fixes what it finds. An app's bar shows when it was updated, its Sources (where each part of its data comes from, how it stays current and what it holds), its History (every version sedge saved, and going back to one), and exports its records as CSV or JSON or the page as HTML. sedge ships shadcn's skill beside ui-sdk's.

- [#89](https://github.com/sedge-hq/sedge/pull/89) [`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - A WhatsApp channel on your own number: talk to sedge in Message yourself, let the numbers you list (or pair with an invite) talk to it too, each in a conversation of its own, open it to everyone (untrusted) if you want, and have it watch chats and groups for you without answering anyone there. Approvals always come to you. It uses Baileys, an unofficial WhatsApp Web library, so a second number is the safe choice.

### Patch Changes

- [#89](https://github.com/sedge-hq/sedge/pull/89) [`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - In an app's page, text selects as in a Mac app: what's there to read or copy (text, code, fields) but not buttons, labels or tables, where a drag lit each cell's box. A chart's plain Recharts tooltip now takes the page's colours instead of a white box.

- [#89](https://github.com/sedge-hq/sedge/pull/89) [`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - WhatsApp, iMessage and ntfy show their own marks in the app, like Telegram's and Discord's.

- [#89](https://github.com/sedge-hq/sedge/pull/89) [`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `imessage` is now an official package sedge offers to install: on a Mac, message yourself in
  Messages to talk to sedge, and choose who else may.

## 0.22.0

### Minor Changes

- [#87](https://github.com/sedge-hq/sedge/pull/87) [`0c7f4d5`](https://github.com/sedge-hq/sedge/commit/0c7f4d52b5e1eac45a05ec51362ff59fb0eaa522) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The desktop app's tabs are in the sidebar now, under Pinned, as **Open**, and the strip of tabs along
  the top is gone, so every page gets the window's full height. Each thing has one row: pin an open
  tab's chat, app, dashboard, workflow or agent and it moves up into Pinned; unpin it and it moves back
  down. A chat's row shows whether it's working, waiting for you or has an answer you haven't seen,
  wherever it's listed. Open folds to just the tab you're in, ⌃Tab and ⌘1 to ⌘9 follow the sidebar's
  order, and each page's header has the sidebar button when the sidebar is hidden.

### Patch Changes

- [#87](https://github.com/sedge-hq/sedge/pull/87) [`0c7f4d5`](https://github.com/sedge-hq/sedge/commit/0c7f4d52b5e1eac45a05ec51362ff59fb0eaa522) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - On Windows, sedge no longer flashes console windows: opening the browser, a command the agent runs, an MCP server or a model on this computer each opened a console window that closed again at once. The daemon now starts with a console of its own that has no window, which everything it runs shares, and closing the terminal you ran `sedge start` in still leaves it running.

- [#87](https://github.com/sedge-hq/sedge/pull/87) [`0c7f4d5`](https://github.com/sedge-hq/sedge/commit/0c7f4d52b5e1eac45a05ec51362ff59fb0eaa522) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - A starter (New app, New dashboard or New workflow, then one of the starters) puts its prompt in the chat it opens again: with another empty chat open, the new chat's box could stay empty while the prompt went to the other one.

## 0.21.0

### Minor Changes

- [#85](https://github.com/sedge-hq/sedge/pull/85) [`4385e25`](https://github.com/sedge-hq/sedge/commit/4385e257d35fa6b039796f54a86c04032d39e618) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Apps go further. Sedge starts each one from a gallery of its own (gauges, a week planner, a spreadsheet, a drum machine, a timeline, a drawing canvas, a live view of your agents), and pages get ui-sdk's helpers for numbers, gestures, colours and dates, so you can ask for instruments, practice rooms and boards you drag on. What you drag in an app it makes (a card, a chess piece, a block) moves under the pointer itself, the way lichess moves a piece, instead of a faded copy of its whole square. The docs have an app gallery with the prompts that made each one, and ten app starters (a Cover Flow, a chord pad, a floor plan studio, a race car console and more) and ten dashboard starters (a money cockpit, a trip planner, mission control for your agents and more) are under **New app** and **New dashboard**, in ⌘K, and `/sedge starters` in the terminal. Apps and dashboards have an emoji and a colour, any emoji and any colour from **Icon and colour** in their menu (projects too), the sidebar lists the pinned and newest ones with **Show all** for the rest, and the new **Apps** page shows them all as cards with search and the starters. A chat that runs freely makes and changes apps, dashboards and workflows without stopping to ask. Ask sedge beside an app carries on from the last conversation that worked on it, and lists the others to pick from.
  
  An app sedge makes in a desktop chat opens beside the chat, like an artifact, and stays live while sedge changes it; the chat shows a card for each app, dashboard and workflow it saved. An Ask sedge conversation opened from your chat history opens as a chat, with its app beside it, and any chat can change any app.
  
  App pages can load anything from the web: libraries from a CDN (KaTeX for equations, chess.js), fonts, WebAssembly and workers (a chess engine in the page), and public data. The card you approve names the hosts a page loads code from. A page still can't navigate away from sedge, and reaches sedge only for what its entry allows.
  
  Every change to an app's records starts what it would start, whoever made it: a card sedge moves to Doing because you asked on Telegram starts the same workflow as one you drag there. Each change event says who made it (the page, sedge and where you asked, or a workflow), and a workflow that keeps changing the records it starts from is stopped after five starts in a minute. When sedge changes an app, it's told which workflows use it and what they filter on, so renaming a column doesn't quietly break them.
  
  Fixes: a desktop chat can now take a secret a tool asks for (a webhook's token, a bot token, a password) in a hidden field; before, connecting a signal or channel that needs one from the app was always cancelled. App pages have `crypto.randomUUID()`, which some pages need to start. Sedge reads an open app's page even when another window (or a reloaded app) doesn't have it. Saving several apps, dashboards or workflows at once keeps all of them. An app with several screens can route with `#` links: it no longer shows a refused-navigation error, and back and forward work. The app's tabs, preferences and drafts are written whole, so a cut-off write can't leave the app starting with no tabs. The tab you're in stands out more. The desktop sidebar scrolls as one list below Search, so a short window still reaches every app, project and chat, and each day of chats (and Pinned) collapses from its header. Projects, apps and dashboards can be pinned to the top of their sidebar sections like chats; anything in the sidebar can be pinned as a tab, and a tab's chat, app or dashboard can be pinned in the sidebar from the tab. ⌘K searches everything (apps and dashboards with their emoji, chats, pages, projects, agents, workflows and conversations) and starts a new chat, app, dashboard or agent. Agents' conversations in the sidebar stay folded until you open them, and a new chat you haven't sent shows under Today with what you wrote. Chats, projects (with their chats), apps and dashboards can be archived, a day of chats or all of them at once, and brought back from **Archived**. Click a page's title to rename a chat, app, dashboard, workflow or conversation there, and an app's or dashboard's icon to change it. Workflows have a title, an emoji and a colour (sedge gives them one; **Icon and colour** changes it), and the Workflows page shows them all as tiles with search, pins, and one menu to rename, run, turn off, export or remove each; ⌘K finds them by title. The desktop Browser fills its pane (no more black bars: the page takes the pane's size), and **Pick** lets you point at elements of a page, comment on each and on all of them, and send them to sedge in a new chat. The desktop sidebar is shorter: a row of places (Home, Apps, Workflows, Agents, Inbox), one Pinned list of everything you pin (apps, dashboards, workflows, agents with their conversations, chats), your projects and chats, and the other pages as icons at its foot. Agents have an emoji and a colour (sedge can set them, `icon` and `color` in their entries, `look` for sedge itself) and a page of tiles, and each agent's page lists its conversations. The Browser view is drawn at the screen's density, so it's as sharp as a browser (`SEDGE_BROWSER_SCALE` changes it), and it no longer blinks between frames. The Browser works more like a browser: tabs (pages that open a tab get one), forward, Stop while a page loads, find on the page, zoom, the usual shortcuts, and copy and paste with your Mac's clipboard. Archive all chats leaves projects' chats alone. Every item's menu in the desktop app has the same shape (Open and its own actions; Rename, Icon and colour; Pin, Pin as a tab; Archive, Delete), menus no longer end items in "…", deleting a dashboard asks first, and workflows can be archived (archiving turns one off). Closing a tab goes back to the tab you were on before. Configuration is Advanced, a section of Settings (sedge in the background comes last), and the sidebar's foot is a row of page icons. A chat whose first message is a few words is named with those words instead of a model's guess, and its header shows the same title as the sidebar. A pinned item shows a filled pin (click to unpin); one that isn't shows an outline pin on hover. An agent without an emoji shows its initial on a colour of its own, and a conversation's header and tab show its agent's emoji.
  
  Workflows can loop: a **Repeat** step sends the run back round up to a number of times, with a pause between rounds if you like, and stops early once a condition holds. **Test run** starts a workflow with an event you write, to try a path before real events come. A **Tell me** step can name the channel to tell you on, and the canvas's pickers end with a way to get more: Connect a signal on a Start, Add an MCP server on a Tool (whose tools it then lists), Connect a channel on a Tell me. Signing in to an MCP server (in Connectors, or `/mcp login` in a chat) takes without restarting sedge, and open chats pick up a server sedge added for you once their turn ends. Images you attach in Ask sedge show in its conversation, and an app or dashboard has ‹ to go back to Apps.
  
  Fixes: the Windows desktop app updates itself again. Its update archive now holds the app's folder, which the updater needs; before, an update stopped with "the archive must hold one directory". An app from before this release needs this one installed over it once. A workflow's Test run has **Write one**: a model writes an event that fits the workflow, from its signal's latest events. A new **Action** step has a channel or signal do one of its actions (Slack posts in a channel, a mailbox sends an email), with the event filled in. Connectors › MCP lists servers that need you to sign in (ElevenLabs was missing), signs in from the app in your browser instead of a Terminal, works with servers that take only Client ID Metadata Documents such as ElevenLabs, says why a sign-in failed with **Ask sedge to fix**, and has **Edit** on each server.

## 0.20.0

### Minor Changes

- [#83](https://github.com/sedge-hq/sedge/pull/83) [`c4e93fa`](https://github.com/sedge-hq/sedge/commit/c4e93fa9eee4589af57c3ccee0f87536f67dccf7) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - When you approve something an agent asked to set up (an app, a workflow, an agent, a package, a signal, an MCP server), sedge makes it itself and tells the agent how it went, instead of waiting for the agent to send the whole call again. What runs is exactly what you read, and a big call, such as an app's page, isn't written out twice. A page that can't work (controls with no script behind them, a call `sedge` doesn't have, something loaded from the network) goes back to the agent with what to fix before you're asked.
  
  In the desktop app, the Ask sedge panel beside an app, a dashboard or a workflow can be made wider or narrower by dragging its left edge, and keeps its width; it opens with examples to start from. Corners and colours across the app come from one set of values, and an app's lost connection to sedge says so and clears when it's back. A workflow's Share and Remove are under More.
  
  Dashboards get backgrounds: one of sedge's colours or gradients, a colour or a linear, radial or conic gradient of your own (with a picker and an eyedropper), or a picture of yours, with a grid, dots or lines over it, in light and dark (Background… in a dashboard's menu; sedge can set the fill and pattern). Apps and dashboards have a reload button, and an open app's page now loads again whenever it's saved, not only when its entry changes. Apps and dashboards in the sidebar have a context menu (rename in place, put on a dashboard, background, ask sedge, reload, remove), and so do agents: their settings, activity and memory, and removing an agent, which the desktop app couldn't do before.

- [#83](https://github.com/sedge-hq/sedge/pull/83) [`c4e93fa`](https://github.com/sedge-hq/sedge/commit/c4e93fa9eee4589af57c3ccee0f87536f67dccf7) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Sedge builds apps: ask for a board, a form, a table or a tile and it makes one, built with ui-sdk in sedge's look (light and dark) or a look of its own, shown in the desktop app in a tab or as a tile on dashboards you lay out on a grid of square cells. Apps keep records, read sources (a signal's events, MCP tools polled as often as you set, workflow runs, named values), and are signals and channels of their own: your changes can start workflows, and sedge and workflows write into them. A new workflow step puts records into an app, or waits until they're done, by you or by agents. Sedge can read and use an app you have open through ui-sdk's agent bridge.
  
  Sedge also has a browser of its own (agent-browser, shipped with it): it browses, fills forms and takes screenshots, and the desktop app's Browser page shows it live for you to watch or take over. It reads web pages as Markdown (`web_fetch`), sets up MCP servers with their keys in the keychain (`add_mcp_server`; npm packages run with sedge's own Bun, no node needed), and brings its skills for apps, ui-sdk and the browser.

## 0.19.1

### Patch Changes

- [#81](https://github.com/sedge-hq/sedge/pull/81) [`7932ff4`](https://github.com/sedge-hq/sedge/commit/7932ff4fc6c8eeb0d5921fbd4322212b0d8fab64) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The workflow canvas in the desktop app works with the mouse: steps move where you drag them, a wire dragged from an output connects to the step you drop it on, and one let go on empty space asks which step to add there, wired. Each step shows its input, and text in a step has Insert value…, listing the event, the step before, earlier steps' outputs and your named values. Ask sedge's composer is a full chat composer, with attachments, its own model, thinking and permissions, and a stop button.

- [#81](https://github.com/sedge-hq/sedge/pull/81) [`7932ff4`](https://github.com/sedge-hq/sedge/commit/7932ff4fc6c8eeb0d5921fbd4322212b0d8fab64) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - In the desktop app, every chooser has a search field, however few choices it has, and an Agent step on the workflow canvas can make a new agent from its agent picker (New agent…).

## 0.19.0

### Minor Changes

- [#80](https://github.com/sedge-hq/sedge/pull/80) [`1848104`](https://github.com/sedge-hq/sedge/commit/1848104d637675297e4f9320007be3fc23c70f0b) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Packages can ship workflows: `defineWorkflow` in `@sedge-hq/kit` says what a workflow asks for and builds its graph, and a package lists them under `"workflows"`. After `sedge install`, the desktop app's New workflow offers them, and sedge can add one in the TUI; you see it before it's saved.

- [#74](https://github.com/sedge-hq/sedge/pull/74) [`28602e2`](https://github.com/sedge-hq/sedge/commit/28602e2da40f7d8f29cf316e3e26bfcb143a26f0) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - MCP servers can wake sedge: the new `mcp` signal (in `@sedge-hq/local`) asks one of your MCP servers' tools or resources on a schedule and reports each new item in what it answers (a new issue, ticket or message), or the answer when it changes. Channels and signals you write reach your MCP servers by name with `kit.mcp`, over the daemon's own connections and sign-ins. In the desktop app the signal's form offers your servers and their tools; in the TUI, sedge's `mcp_servers` tool lists them.
  
  In the desktop app, make an agent where you need one: New agent… in a channel's or signal's Handled by (it then handles it), or the + beside Agents in the sidebar. Connectors' explanations moved into an ⓘ beside its tabs, and Extensions lists what's installed at once and suggests the most downloaded pi packages.

- [#74](https://github.com/sedge-hq/sedge/pull/74) [`28602e2`](https://github.com/sedge-hq/sedge/commit/28602e2da40f7d8f29cf316e3e26bfcb143a26f0) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Choose how sedge decides what would ask you: Ask (as before), Auto, where a judge model you choose allows or refuses each step and asks you only when it isn't sure, or YOLO, where nothing asks. Settings › Permissions in the app, `/permissions sedge ask|auto|yolo` in the TUI. Chats can be set to auto too. The judge, and signal triage, can be a decision model such as Jev or Microsoft Decision, which answers fast and says how sure it is.

- [#79](https://github.com/sedge-hq/sedge/pull/79) [`10c9e4b`](https://github.com/sedge-hq/sedge/commit/10c9e4be8122e9a873e25c4d73982b3ee8a56b32) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Skills from skills.sh: search it and install skills from GitHub in the desktop app (Connectors › Skills), or ask sedge in the TUI or on a channel. You read each SKILL.md before it's installed. No node, npm or git is needed: sedge downloads the repository itself and writes the skill into pi's skills folder, which every chat and run reads. Installed skills can be removed and updated from their source.

- [#77](https://github.com/sedge-hq/sedge/pull/77) [`4d6832a`](https://github.com/sedge-hq/sedge/commit/4d6832af364ad040772a25db9681791296356a09) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Workflows: draw what happens to an event, step by step, and sedge runs it. Start from a signal or a schedule; filter, decide with a model (each answer a path of its own), ask an agent, call an MCP tool, ask you yes or no, tell you, wait, throttle or remember a value, wired however you like. Runs survive restarts and keep every step, so you see why one went the way it did. In the desktop app, Workflows is a canvas you edit by hand (drag, wire, zoom, right-click) with a chat beside it where sedge drafts and changes workflows for you; a step can have its own model, a model can answer Ask me for you (Fully automatic), and Share… exports and imports `.sflow` files. In the TUI, ask sedge, or `/workflows` for outlines and runs. Every list to pick from in the app now searches and takes ↑ ↓ Return, and Activity, Overview and Configuration use the whole window.

### Patch Changes

- [#78](https://github.com/sedge-hq/sedge/pull/78) [`9fa2700`](https://github.com/sedge-hq/sedge/commit/9fa27004927262815f5d3361f203db07b0282a9e) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - In the desktop app, New chat (the sidebar, ⌘N) takes you back to a blank chat when one is open instead of opening another; the tab bar's + and ⌘T still open a new tab every time.

- [#79](https://github.com/sedge-hq/sedge/pull/79) [`10c9e4b`](https://github.com/sedge-hq/sedge/commit/10c9e4be8122e9a873e25c4d73982b3ee8a56b32) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - In the desktop app, every list you pick one thing from searches and takes ↑ ↓ Return: who handles a channel or signal, accounts, MCP servers and tools, and the agent on Memory and Activity.

## 0.18.1

### Patch Changes

- [#72](https://github.com/sedge-hq/sedge/pull/72) [`dd858a1`](https://github.com/sedge-hq/sedge/commit/dd858a168514a8f5bdb8b87fc742e45da787cb55) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - In the desktop app, + and ⌘T always open a new chat in a tab of its own, each with its own unsent text, and closing the last tab leaves an empty chat instead of closing the window. The welcome starts on signing in again. Settings finds a provider by any of its names ("claude" finds Claude), and Add an AI model provider lists Ollama, LM Studio, llama.cpp, Unsloth, vLLM, Azure OpenAI and Microsoft Foundry. Built with pi 1.8.0, Effect 4.2.0 and Native Shell 0.8.1.

## 0.18.0

### Minor Changes

- [#71](https://github.com/sedge-hq/sedge/pull/71) [`d6ec82d`](https://github.com/sedge-hq/sedge/commit/d6ec82d536391e44d2bb632ed48b2219cd883d49) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Use any server that speaks OpenAI's API: your company's gateway, Azure OpenAI and Microsoft Foundry (with a key, or your Microsoft account through `az login`), or Ollama, LM Studio, llama.cpp, Unsloth and vLLM, which are found when they run on your computer and added with one press. Models › Add an endpoint… in the app (and in its welcome), `/endpoints` in the TUI. Models to run on your own computer are also suggested for PCs with AMD graphics cards, and for those without a card.

- [#69](https://github.com/sedge-hq/sedge/pull/69) [`bfb786a`](https://github.com/sedge-hq/sedge/commit/bfb786a4958ed8ceec59f134bde04b34a496fe85) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Run models on your own computer: the app's Models page (and its welcome) and `/local-models` in the TUI show which models suit your machine, how fast they'd be and what they can do, search Hugging Face, and download and set them up for you. They're free, work without a connection, and what you say to them stays on your computer.

- [#69](https://github.com/sedge-hq/sedge/pull/69) [`99e892d`](https://github.com/sedge-hq/sedge/commit/99e892d98deca5f9ff9c09a1cd5b5cdc96436a94) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The desktop app has tabs: chats and pages open side by side along the top of the window, so one chat can work while you write in another. Each tab shows whether its chat is working, waits for you or has an answer you haven't seen; drag to rearrange, pin, reopen a closed one, and find them all again the next time you open the app. Closing a chat's tab while it works lets it finish.

### Patch Changes

- [#69](https://github.com/sedge-hq/sedge/pull/69) [`bfb786a`](https://github.com/sedge-hq/sedge/commit/bfb786a4958ed8ceec59f134bde04b34a496fe85) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Signing in to an AI model provider the first time works: the welcome waits for sedge to start and then shows Claude, ChatGPT, Gemini and the rest by the names you know, opens the sign-in page for you (on Windows its address was cut short, which Claude answered with an invalid request), and the chat can use your account straight away. pi packages install without npm, from `sedge pi install` and the app's Connectors › Extensions, where you can also paste a package's address.

- [#69](https://github.com/sedge-hq/sedge/pull/69) [`99e892d`](https://github.com/sedge-hq/sedge/commit/99e892d98deca5f9ff9c09a1cd5b5cdc96436a94) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - In the desktop app, New channel and New signal list everything sedge can connect to, not only what's installed: pick one and it's installed and its form opens. The form asks for what's needed first; the rest is under More settings.

## 0.17.13

### Patch Changes

- [#66](https://github.com/sedge-hq/sedge/pull/66) [`a3ca797`](https://github.com/sedge-hq/sedge/commit/a3ca797d45d435e52ae5d358c6bdc76a6e48cc87) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - In the desktop app, Connectors installs and uninstalls channels and signals: Install was switched off
  and sent you to the terminal. A package that isn't sedge's own says who published it and asks first,
  and one that can't be installed says why. The window that Manage, Connect and Add open no longer jumps
  down as it appears.

## 0.17.12

### Patch Changes

- [#64](https://github.com/sedge-hq/sedge/pull/64) [`bff0bae`](https://github.com/sedge-hq/sedge/commit/bff0baed67024264ffa6aeaa35414706454fd310) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Channels and signals keep their tokens after an update. When the desktop app updated, an old sedge
  could go on running without its program's files, and macOS no longer gave it the keychain:
  "telegram couldn't start: Missing key at ["token"]". sedge now restarts into the new version by itself
  once it's idle, and an old one that waited in the background never takes over. A token that's missing
  says what to do about it.

## 0.17.11

### Patch Changes

- [#60](https://github.com/sedge-hq/sedge/pull/60) [`2c8fd37`](https://github.com/sedge-hq/sedge/commit/2c8fd378dd5f24df754640658db0fa9118a360e8) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - On macOS the desktop app's Dock icon goes when you quit the app, while sedge keeps running: it's no
  longer part of the app. With sedge set to start at login, only that one runs; after an update the
  app's chat could start a second one. An older sedge (a terminal one beside the app, say) no longer
  takes the place of a newer one that's running. A keychain that's busy for a moment as sedge starts no
  longer leaves your channels and signals without their tokens ("Missing key at ["token"]").

- [#60](https://github.com/sedge-hq/sedge/pull/60) [`2c8fd37`](https://github.com/sedge-hq/sedge/commit/2c8fd378dd5f24df754640658db0fa9118a360e8) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - On macOS, sedge's notifications have its own logo and come from Sedge, not Script Editor. macOS asks
  once whether Sedge may show them.

- [#60](https://github.com/sedge-hq/sedge/pull/60) [`6a0040d`](https://github.com/sedge-hq/sedge/commit/6a0040d08c032eaa0d63828be4b002ef1eac9aa4) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - In the desktop app, MCP servers that didn't connect are a line by the message box, not a message that
  takes the place of a new chat's welcome. It opens to what's wrong with each, with Try again or Sign in
  beside it. Signing in to one from the chat works now; it was cancelled at once before.

- [#60](https://github.com/sedge-hq/sedge/pull/60) [`6a0040d`](https://github.com/sedge-hq/sedge/commit/6a0040d08c032eaa0d63828be4b002ef1eac9aa4) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - In the desktop app, a popup no longer jumps sideways the first time one opens, and a new chat shows
  at once, also from New signal… › Custom…, instead of the chat that was open before it.

- [#62](https://github.com/sedge-hq/sedge/pull/62) [`52dbfa9`](https://github.com/sedge-hq/sedge/commit/52dbfa9c88c87a1466b8aa1be14a10fb95cb6219) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The desktop app's update check no longer fails with "HTTP 404" while a new version is being built.
  A version becomes the latest release once its desktop apps are attached, so until then the app, the
  installer and the download links get the one before; npm has the new one first. A check that does
  fail says what to do about it in Settings, instead of showing an address and a status code.

## 0.17.10

### Patch Changes

- [#57](https://github.com/sedge-hq/sedge/pull/57) [`40b27cd`](https://github.com/sedge-hq/sedge/commit/40b27cd5c87b648bfc6d05b2146439fab99def6e) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - A command you run with `!` can ask you things: `!sudo …`, `ssh`, `npm init`, a script's `[y/N]`. In
  the desktop app its block has a line to type in while it runs; in the terminal a dialog opens when it
  asks. A password is hidden and goes to the command only: never to the model, the chat or a file.
  Commands the agent runs still can't ask. Not on Windows yet.

- [#57](https://github.com/sedge-hq/sedge/pull/57) [`66cfb9d`](https://github.com/sedge-hq/sedge/commit/66cfb9d5572587413aae11ad78fe2c51e7cc193b) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - In the desktop app, New channel… and New signal… have a search, and the arrow keys, Return and the
  mouse highlight and pick a kind. **Custom…** at the end asks sedge to make one of your own, in a new
  chat that starts from what you searched for. Where you pick one of several (which agent handles a
  channel or signal, Activity's agent, log levels, Configuration), the green now moves to your choice at
  once: it stayed on the old one, though the choice had been made.

## 0.17.9

### Patch Changes

- [`13bd324`](https://github.com/sedge-hq/sedge/commit/13bd324bded224d2a9c97c95adeee8a7014aa10f) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - In the desktop app, Signals & channels is now two screens: **Channels**, where you and sedge talk,
  and **Signals**, what wakes sedge, with their event logs and the named values their conditions read.
  Each says what it's for when it's empty and offers to add the first one. The list of available types
  is gone: New channel… and New signal… list the installed kinds, and Connectors what else can be
  added. In the View menu, ⌘4 opens Channels and ⌘5 Signals, and the screens after them move down one.
  A channel or signal whose package was uninstalled now shows on both screens, so you can remove it.

- [#54](https://github.com/sedge-hq/sedge/pull/54) [`3b5f866`](https://github.com/sedge-hq/sedge/commit/3b5f8662dd89be5b595de3f98167d21bff115e7c) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - In the desktop app, a new chat has its composer in the middle of the window with the cursor already
  in it, so you can start typing. A command you run with `!` shows its output right away, in a small
  terminal with the exit code, Copy and Stop, and is still there when you open the chat again. `!!`
  now runs a command without sedge seeing it, as in the terminal.

- [#53](https://github.com/sedge-hq/sedge/pull/53) [`dc394f2`](https://github.com/sedge-hq/sedge/commit/dc394f28af0c2df05b5b0b77a3b6f53e25ed0def) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The desktop app's Settings no longer say "You have the latest" when a newer version is out. That
  row asked the sedge inside the app, which doesn't check, because the app updates it; now it's there
  only for a sedge installed from the terminal. A check that fails, with no network say, says so, in
  Settings and in `sedge update`, instead of "up to date".

## 0.17.8

### Patch Changes

- [#47](https://github.com/sedge-hq/sedge/pull/47) [`b9f8775`](https://github.com/sedge-hq/sedge/commit/b9f877560b53879b82f0ba99d90d5c1f15912c0a) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Ask any of your agents to set sedge up, from your phone too: "make an agent for my CI", "install
  the github package and watch my repo". They can create, change and remove agents, install
  packages from npm, and connect, change and remove signals. Every such call waits for your approval
  and says everything it would do, and you type any secret yourself as you approve, in the desktop
  app or with `/sedge approve` in the terminal. A run woken by outside content never may. Approval
  requests in the terminal and the app now show the whole call, not its first lines, and Enter on an
  empty hidden field no longer closes it.

- [#51](https://github.com/sedge-hq/sedge/pull/51) [`c0e8708`](https://github.com/sedge-hq/sedge/commit/c0e870800ce40c01052a326f821824b0b1959d90) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Reply to a message on Telegram, or in its thread on Slack, and sedge gets that message with yours,
  so "what was this about?" says what "this" is: the whole message as it was sent, which agent sent
  it, its files, and on Telegram the part you selected. A reply to a message written by a run woken by
  outside content (an email, say) keeps that run's stricter approval rules.
  
  If you use Telegram or Slack, install the new version of its package too: `sedge install telegram`
  or `sedge install slack`. Channels made with the kit can do the same: return the ids of the messages
  `deliver` sent, and pass `repliedTo` with a message.

- [#50](https://github.com/sedge-hq/sedge/pull/50) [`8c5f1c1`](https://github.com/sedge-hq/sedge/commit/8c5f1c1ce5c6da4952909ad3923b98d0d575ec56) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - In the desktop app, long lists to choose from, such as the model providers, have a search like the
  model list's, a line for each choice, and keep the one you move to in view.

- [#49](https://github.com/sedge-hq/sedge/pull/49) [`80ed878`](https://github.com/sedge-hq/sedge/commit/80ed87838c7ab4c23fb7324602dfa5aa50f62803) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - In the desktop app's chats, a long command stays inside the column, cut with an ellipsis, and
  opening it shows the whole command above its output.

## 0.17.7

### Patch Changes

- [#45](https://github.com/sedge-hq/sedge/pull/45) [`c85a693`](https://github.com/sedge-hq/sedge/commit/c85a6932f534336f1b192b7916b4e8b16f6aa49a) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - A chat can ask you before it runs a command, changes a file or uses another tool: `/permissions
  ask` in the terminal, or the "Runs freely" button below the message box in the desktop app. It
  shows you the whole call and waits for Allow, Allow in this chat, or Deny. Chats still run freely
  unless you say so; `/permissions default ask` (or Settings › Permissions in the app) makes asking
  the default for all of them.

- [#45](https://github.com/sedge-hq/sedge/pull/45) [`b589e08`](https://github.com/sedge-hq/sedge/commit/b589e085ebefc4e8cd53ee0f9d8deebdddfe70fa) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - In the desktop app, holding an arrow key keeps moving through a list, `/` and `/model` list
  everything instead of the first few, and commands, models and chats match loosely (`/model op55`
  finds Claude Opus 5.5). pi's commands that only worked in the terminal now work in the app too:
  `/login`, `/logout`, `/settings`, `/scoped-models`, `/mcp`, `/reload`, `/share`, `/import`,
  `/trust`, `/hotkeys`, `/changelog`, `/bug` and `/quit`. `/tree`, `/fork`, `/resume` and `/session`
  open lists and readable text instead of raw data.

## 0.17.6

### Patch Changes

- [#42](https://github.com/sedge-hq/sedge/pull/42) [`0499fa9`](https://github.com/sedge-hq/sedge/commit/0499fa9b39df3608c6c27b99fa4ac6fe93a5dcfe) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - In the desktop app, long chats and Activity stay fast, and reading further up no longer jumps to
  the end when something new arrives. A project's Changes show each file's diff with the changed
  words marked, and Memory files open in a Markdown editor with find and replace. Pop-up windows keep
  the keyboard inside them, Escape closes only the one on top, and screen readers hear what each one
  is and which buttons are unavailable.

- [#42](https://github.com/sedge-hq/sedge/pull/42) [`4f29f20`](https://github.com/sedge-hq/sedge/commit/4f29f20a4f62bb8eb4af800f178d71e60b67f3e6) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The desktop app is built on Native Shell 0.8.0, with its fixes for Windows and macOS windows and
  text fields.

## 0.17.5

### Patch Changes

- [`4aa2a4b`](https://github.com/sedge-hq/sedge/commit/4aa2a4bc416083dfbf3347c281a194edb228f63a) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Connecting a channel or signal can name the agent it goes to, and changing a signal can hand it to
  another agent (or back to main); apps see each connection's agent. Named values can be set or
  forgotten from an app, or with the TUI's new `set_value` tool.

- [#38](https://github.com/sedge-hq/sedge/pull/38) [`411373b`](https://github.com/sedge-hq/sedge/commit/411373bbb5047c3978549b449f66c8bfefb4df8e) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - In the desktop app, adding a signal or channel and editing a signal choose which agent handles it
  (sedge or one of its agents), each card says which, and Named values can be set, edited and
  cleared on Signals & channels, as the terminal's connect, update_signal and set_value tools do.

- [#38](https://github.com/sedge-hq/sedge/pull/38) [`1de1713`](https://github.com/sedge-hq/sedge/commit/1de1713720fe5c24b910d7e6d43c11ef06433675) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The desktop app's Manual is a docs reader: it opens on the page you read last (else the
  introduction), groups the pages as sedge.sh does, shows each page with its outline, code with a copy
  button, tables and the docs' screenshots, opens links between pages in the app and others in the
  browser, and has Previous and Next and an Open on sedge.sh link. Search (`/` or Ctrl/⌘F) shows the
  matches grouped by page with the words highlighted. `sedge manual --json` gives the groups, a page
  with its outline and neighbours, and results by page.

- [#38](https://github.com/sedge-hq/sedge/pull/38) [`c5c1314`](https://github.com/sedge-hq/sedge/commit/c5c13144fe3c67f9fcc9277ac774fa69be2e8bd1) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The desktop app lists a project's chats in the sidebar again (it looked for them in a folder they
  aren't in), writes paths under your home folder from `~`, and Connectors shows GitHub and Local as
  connected when one of their kinds is. The desktop docs have new screenshots of the app.

- [#38](https://github.com/sedge-hq/sedge/pull/38) [`3a974a6`](https://github.com/sedge-hq/sedge/commit/3a974a636ab31cf730ec67323140a86f8d48bde6) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `/sedge` works in the desktop app's chat: a tab opens its page (Activity, an agent's page or
  Memory), `status`, `run`, `tell`, `approve`, `deny` and `stop` do what they do in the terminal and
  say so in the chat, and `help` (or a word it doesn't know) shows the commands as a table; the
  terminal and the app share one list of them. An empty conversation shows a few short suggestions,
  fitted to what's connected, that put a first message in the composer. Text laid out in columns
  shows in a monospace font.

- [#38](https://github.com/sedge-hq/sedge/pull/38) [`ac511e1`](https://github.com/sedge-hq/sedge/commit/ac511e1ff7709fcbd744d1346938c181a7b02681) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The desktop app adds, edits and removes signals and channels: New signal…, New channel… and Add…
  on each installed kind open a form built from the kind's settings (secrets in hidden fields that
  go straight to the keychain, an account picker that offers to sign in, a folder chooser on macOS,
  Windows and Linux), with a signal's instruction and filters; Edit… changes a signal, Remove…
  disconnects one after you confirm, and a new channel shows its invite link. A signal's test event
  suggests an example that fits its kind.

- [#38](https://github.com/sedge-hq/sedge/pull/38) [`3f7e216`](https://github.com/sedge-hq/sedge/commit/3f7e216bdf7fbc2822ea960d63b75973b7fcd227) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The desktop app's "sedge in the background" card tells the truth: running (with Restart and
  Stop), starting, or not running since when and why (you stopped it, it stopped unexpectedly with
  the last line of its log, or it didn't start, with the reason), with a Start button. The status
  dot and the overview say the same. A sedge that goes away by itself is started again twice, and
  every start is logged with its command and exit. Settings, Accounts and Models use one row
  button style. The Windows and Linux layout drops the logo row the system's title bar already
  shows, the setup signs in to a model provider inside its own step, and popup lists (the model
  list, the / and @ lists) scroll and follow the arrow keys, with models grouped by provider and
  newest first.

- [#38](https://github.com/sedge-hq/sedge/pull/38) [`414b33e`](https://github.com/sedge-hq/sedge/commit/414b33ef12a8db7e25045100d1b80f31d6ee05f9) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `sedge start --service` starts sedge at login on Windows too (the user's Run key, run hidden), and
  `sedge stop` removes it. The desktop app on Windows no longer freezes a few seconds after it
  starts (its connection to sedge waited on itself: no clicks, no tray, no reopening the window),
  offers start at login there, words things for Windows ("this PC", the notification area, Ctrl
  shortcuts), and logs the display's scale and size and each step of reopening its window. Its
  uninstaller no longer starts the app: it closes the app, then stops the sedge inside it, and
  removes it, also silently. `SEDGE_NO_AUTOSTART=1` keeps `sedge` from starting the daemon itself;
  the app's chat process runs with it, so a sedge you stopped stays stopped.

- [#38](https://github.com/sedge-hq/sedge/pull/38) [`f3bac44`](https://github.com/sedge-hq/sedge/commit/f3bac44fc2ee3f7670545515415b7bfa33aa8205) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The agent's `install` and `uninstall` tools show what they're doing while they run ("Installing
  @sedge-hq/local…" with the time so far and the package manager's last lines), in the terminal and
  in the desktop app, then what was installed or the error. They never wait on a prompt, and give up
  with a message after five minutes instead of hanging. `disconnect` says it's disconnecting. In the
  desktop app, an answered confirmation shows the answer and then the tool's live status: working
  with the elapsed time, then done, or the error with Try again.

- [`72938d1`](https://github.com/sedge-hq/sedge/commit/72938d13f0f5842693f63155d34fb2e7cca6c7b0) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `/sedge` help reads better: grouped, one plain sentence per command, and an example. `/sedge run
  <task>` is the new name for `/sedge bg` (which still works). A word `/sedge` doesn't know now says
  so before the help, and a dashboard tab asked for outside the terminal says where to find it.

## 0.17.4

### Patch Changes

- [#36](https://github.com/sedge-hq/sedge/pull/36) [`34f09d7`](https://github.com/sedge-hq/sedge/commit/34f09d72c5aade809d1aba1cb185bb82733c1178) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `sedge manual --json` gives the manual as data (every part, one part in full, or a search's best
  matches), which the desktop app's Manual page reads.

- [#36](https://github.com/sedge-hq/sedge/pull/36) [`9d09ff4`](https://github.com/sedge-hq/sedge/commit/9d09ff4a725bd35628e694dbc871765dcd022326) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The desktop app opens its window on Windows again: it no longer tries to bind Ctrl+Q (Windows and
  Linux keep it for quitting), and it keeps its settings, drafts and titles in its own data folder
  (`sh.sedge.desktop`), the one it may write, on every system. Moving, renaming and deleting chats
  works in a release build too.

## 0.17.3

### Patch Changes

- [`d53f10b`](https://github.com/sedge-hq/sedge/commit/d53f10bc4ac394fb8c6ccda4e30f11eda1b95d17) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Apps can list the tool calls waiting for your answer and approve or deny them, as a channel's
  buttons do. While an app is watching for them, a call that needs your approval is held for the app
  to answer even when no channel is connected, instead of being refused.

- [#34](https://github.com/sedge-hq/sedge/pull/34) [`49461c9`](https://github.com/sedge-hq/sedge/commit/49461c9958968e7cea29db9bf7276af96876a04d) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - An experimental desktop app, attached to each GitHub release for macOS (.dmg), Linux (.tar.gz, no
  AppImage yet) and Windows (.zip): a window on the same sedge as the command line, with chats,
  projects, sedge's own conversations, held tool calls to approve or deny, activity, memory,
  connectors, model sign-in and settings.
  `sedge read-pdf` (used by the app) prints a PDF's text and scanned pages as JSON.

- [#35](https://github.com/sedge-hq/sedge/pull/35) [`a8f0044`](https://github.com/sedge-hq/sedge/commit/a8f0044358881dcf0d34dbff56146668b3967606) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The sedge inside the desktop app knows it came with the app: `sedge update` and the daemon leave
  its updates to the app instead of treating it as a source checkout.

- [`b043cd3`](https://github.com/sedge-hq/sedge/commit/b043cd342f4388912fbd5bd499daeb6e23c673ea) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Sign in to GitHub and Slack, and to any OAuth 2 service of your own, the way you sign in to Google
  and Microsoft.
  
  - `@sedge-hq/oauth` has `github` and `slack` providers. GitHub's tokens don't expire and come
    without a refresh token, so sedge keeps the token itself in the keychain. Slack's account is
    **you, not a bot**: Slack gives apps that sign in on a computer user tokens only. Providers can
    now name the sign-in parameter for scopes and their separator, where the token sits in the
    answer, a fixed loopback port, and an address to ask who signed in when there's no ID token.
  - The `github` and `github-ci` signals take a GitHub `account` instead of a pasted `token`.
  - The `slack` channel takes an `account` instead of the bot token: sedge then reads and posts as
    you, in your DM with yourself. Socket Mode still needs the app-level token.
  - The web signals take an `account` with any provider, your own included, and send its token as
    `Authorization: Bearer`.
  - `sign_in` takes `custom`: any OAuth 2 service's endpoints and scopes, with your own client ID.
  - The kit's `account(description, providers, { any, instead })` takes any provider's account, or
    stands in for a pasted token (exactly one of the two); `account.refused()` tells sedge the
    provider answered 401, and the account asks to be signed in to again when it can't be renewed.
  
  Existing connections with tokens keep working as they are.

- [`8cb9cdc`](https://github.com/sedge-hq/sedge/commit/8cb9cdcd3d3751a8220b9b9d23ba7547e365ba2e) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The macOS binaries are signed with a Developer ID and notarized by Apple (once the release has its
  certificate), so the keychain and firewalls such as Little Snitch know sedge across updates
  instead of asking again after each one.

- [`1dc73df`](https://github.com/sedge-hq/sedge/commit/1dc73dfa78881198b86d7dfb7dddfb17d2981b37) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Apps can sign you in to model providers the way pi's `/login` does: every provider pi knows, by
  account or subscription (Claude Pro/Max, ChatGPT, Copilot and the rest) or API key, with the
  pages, codes and questions each asks shown by the app. The logins are the TUI's own, so both see
  the same ones; apps can also sign you out.

- [`3195caf`](https://github.com/sedge-hq/sedge/commit/3195cafb1422d7f47e395b91140e5738ff6b61c7) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Notifications: sedge tells you when an agent messages you, a tool call waits for your answer,
  background work or a timer finishes, a goal is met or blocked, or something goes wrong (a channel
  or signal ends or keeps failing, an account needs signing in again, the budget runs out). The TUI
  shows them in the chat and answers held tool calls with `/sedge approve <id>` and
  `/sedge deny <id>`; while no desktop app is open, the daemon pops them up as OS notifications
  (macOS, Linux with `notify-send`, Windows), and the TUI sends a terminal notification for what
  nothing else pops up. A message a channel already delivered doesn't pop up again. `notifications`
  in config.json turns each kind, OS pop-ups and terminal notifications on or off, and an agent's own
  `notifications` mutes or changes them for its notices alone. Apps hear them
  through the new `WatchNotices` request, which replays the recent ones on reconnect.

- [`48bb75d`](https://github.com/sedge-hq/sedge/commit/48bb75d5b948b73a60a5eb7e99bdc3f7ef4dfb1e) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Agents can have settings of their own, each falling back to sedge's when unset: `permissions` (key
  by key over sedge's), `limits` (their own runs per hour and subagents, and a daily budget of their
  own that pauses only their automated work), `thinking`, `triageModel`, `tools` and `mcp` (which
  tools and MCP servers they may use; one they may not isn't offered to the model and is refused by
  name), and a `workspace` their events, timers and posted messages work in, writable in the
  sandbox. `create_agent` and apps (`SaveAgent`, `Agents`) set and show them, and they apply without
  a restart. `permissions` and `triageModel` are now read again when config.json changes too, so
  they no longer need a restart either.

## 0.17.2

### Patch Changes

- [`3c6ef60`](https://github.com/sedge-hq/sedge/commit/3c6ef602127eeb926ab8837fd40ecbf85590081d) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Apps can read the config and change settings (models, limits, permissions, sandbox, dreaming,
  workspace, pi extensions): each change is checked against the config, models must be ones you're
  logged in to, and the reply says which changes apply after a restart.

- [`c71e55a`](https://github.com/sedge-hq/sedge/commit/c71e55a0a689ca472751006a347e23dc7e23cedf) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Apps can post images and PDFs into a conversation with the daemon's agents (up to 20 files: images
  of up to 20 MB, PDFs of up to 50 MB), kept in the workspace's `received` folder. The model sees the
  images, and reads a PDF's text with the message; pages without text, such as scans, it sees as
  images. Images are resized to what models take, those that come with a message and those the
  agent opens with `read` (a photo sent on Telegram), instead of going at full size.

## 0.17.1

### Patch Changes

- [`5c2707b`](https://github.com/sedge-hq/sedge/commit/5c2707b5d1bfa02b1f07711896080d74a3e84fc2) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The daemon lets apps list, read, write, rename and delete an agent's memory files, kept inside that
  agent's folder, with `MEMORY.md`'s links updated when a note is added, renamed or deleted.

- [`2d3c293`](https://github.com/sedge-hq/sedge/commit/2d3c293fc816381ff43f989aca91e340b3520919) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Apps can name chats with a small model (`titleModel` in the config, the triage model by default)
  and post your message into any of the daemon's conversations: an agent's, a signal's own, a
  subagent's.

## 0.17.0

### Minor Changes

- [`e7db0f8`](https://github.com/sedge-hq/sedge/commit/e7db0f89b74df463c184aac64b20edc6c30b2f24) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Accounts: sign in to Google, Microsoft or another OAuth provider in your browser once (`sign_in`),
  and channels and signals share the account by naming it. The refresh token stays in your keychain,
  access tokens are refreshed before they expire, and signing in again restarts what uses the
  account. `accounts` lists them and `sign_out` forgets one.

- [`cb605d3`](https://github.com/sedge-hq/sedge/commit/cb605d3eaf4d0d4bb36ea8dae939bad76244b787) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Signals can wait out a burst: `debounce` holds events until the signal has been quiet for a while,
  then wakes the agent once, with the last event (or every event, with `keep: all`), so editing a
  folder is one run, not dozens. `changes` lets through only a new value (a sensor repeating
  "closed"), and `per` gives each topic or path its own `throttle`, `debounce` and `changes`.

- [`cb605d3`](https://github.com/sedge-hq/sedge/commit/cb605d3eaf4d0d4bb36ea8dae939bad76244b787) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Agents can keep at a job until it's done: `set_goal` (and `/goal` in the TUI) wakes them round after
  round until a cheap judge says the goal is met or they need you. `subagents` starts a pool of
  helpers in stages, with a separate checker for each result, one retry for a failed one and a check
  of the whole, and reports once. `run_in_background` starts a long command and wakes the
  conversation when it ends.

- [`cb605d3`](https://github.com/sedge-hq/sedge/commit/cb605d3eaf4d0d4bb36ea8dae939bad76244b787) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The manual: sedge carries its docs, cut into parts (each section, and each setting, command and
  tool). `sedge manual <words>` prints the parts that answer them, and `man sedge` shows the commands
  and the configuration as a man page (the install script puts it in `~/.sedge/share/man`; npm
  installs it with the package). The agents in the TUI and in the daemon look things up with a new
  `manual` tool, which also knows the settings and actions of the channels and signals you've
  installed, so they answer from the docs instead of guessing.

- [`cb605d3`](https://github.com/sedge-hq/sedge/commit/cb605d3eaf4d0d4bb36ea8dae939bad76244b787) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Timers can fire each time sedge starts (`startup`), and one that came due while sedge was off now
  says it's late. A signal with `thread: "each"` handles every event in a fresh conversation. From a
  terminal, `sedge emit <signal> <text>` hands a signal an event as if it had reported it, and
  `sedge events <signal> -f` follows what becomes of its events.

### Patch Changes

- [`cb605d3`](https://github.com/sedge-hq/sedge/commit/cb605d3eaf4d0d4bb36ea8dae939bad76244b787) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The agent knows about the new kinds in `@sedge-hq/web` (`web-value`, `stream`) and
  `@sedge-hq/local` (`syslog`, `presence`, `system`) when you ask it to watch something.

## 0.16.4

### Patch Changes

- [`7e66c04`](https://github.com/sedge-hq/sedge/commit/7e66c043d11cc9cfd1e6f5909fe2743c390d0bb2) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `mail` and `calendar` are now official packages sedge offers to install: email as a channel and a
  signal, and reminders before calendar events.

## 0.16.3

### Patch Changes

- [`b93c7b6`](https://github.com/sedge-hq/sedge/commit/b93c7b60a3d5637bb97a86a32e1be5c1652def86) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `sedge update` updates an install whose home is reached through a link (on macOS, anything under
  `/var` or `/tmp`), instead of saying it's up to date because it took the install for a source
  checkout.

- [`b93c7b6`](https://github.com/sedge-hq/sedge/commit/b93c7b60a3d5637bb97a86a32e1be5c1652def86) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Updating through npm, bun or pnpm is safer: sedge waits until npm shows this machine's binary at
  the new version, moves the running `sedge.exe` aside on Windows (which won't replace a running
  program), asks npm for fresh metadata, and checks afterwards that both the launcher and the binary
  are installed, or says how to fix it, instead of reporting an update that left the binary out.
  
  The install script sets up tab completion: it writes the scripts for zsh, bash and fish, and asks
  before adding sedge to your PATH and completion to your shell's startup file (once; running it
  again adds nothing twice). sedge rewrites the scripts after each update, so new commands complete.

## 0.16.2

### Patch Changes

- [`b891ad3`](https://github.com/sedge-hq/sedge/commit/b891ad3134e0ca1eae837f79a375b5ec9346da0c) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - After an update, `sedge` shows what's new in sedge, not pi's changelog, and `/changelog` shows
  sedge's. sedge keeps track of what you've seen in its own home, so it no longer trades the setting
  with pi and makes either one show the other's whole changelog.

## 0.16.1

### Patch Changes

- [`20e9957`](https://github.com/sedge-hq/sedge/commit/20e995797963eeca8f867ed2d8b92f0d06a73276) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Every command has its own `--help`, `sedge dash --help` included (it used to open the dashboard),
  and `sedge completions <shell>` prints tab completion for bash, zsh, fish or powershell: commands,
  the dashboard's tabs and the TUI's flags. The installer now replaces the binary as a new file, so
  macOS no longer kills `sedge` after an update over an older install.

## 0.16.0

### Minor Changes

- [`c274579`](https://github.com/sedge-hq/sedge/commit/c2745791e05a41344f26bfa319c8035f907eaaad) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Signals can do more on their own, and say why they did or didn't wake the agent:
  
  - `reaction`: a fixed response with no model and no cost: set named values, send a message, or
    run a command you wrote (the event reaches it only as data in its environment). `wake: true`
    also wakes the agent.
  - `once` turns a signal off after the first event that gets through, and `until` at a time (`1h`,
    or a date). `update_signal` turns one back on with `enabled`. Schedules (`set_timer`) take an
    `until` too.
  - `thread: "own"` handles a busy signal in a conversation of its own, apart from its agent's.
  - `signal_events` shows what became of a signal's last events (which filter stopped each,
    throttled, its reaction, triage's call, the run's answer), and `test_signal` walks an event
    through a signal without doing anything. `sedge doctor` checks the whole setup.
  - Packages can declare actions the daemon's agent calls with the new `act` tool, behind your
    permissions: `mqtt`'s `publish` and `slack`'s `post`.
  - Photos, documents and voice notes you send on Telegram or Slack are saved in the workspace and
    given to the agent, which can look at images.

### Patch Changes

- [`cc74df4`](https://github.com/sedge-hq/sedge/commit/cc74df4cba14c54693edc9194a6abb89275bf2d9) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Updated dependencies: pi 1.7.0 (and pi-durable with it), Effect 4.1.7, and mqtt 5.17.0.

## 0.15.2

### Patch Changes

- [`8366da4`](https://github.com/sedge-hq/sedge/commit/8366da4f1cfd72d23ab4e1ffe81e0736504f88ac) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - sedge now has a native Windows ARM64 binary (`@sedge-hq/sedge-windows-arm64`). When npm leaves out
  this machine's binary, `sedge` now says how to fix it: stop any running sedge and reinstall.

## 0.15.1

### Patch Changes

- [`4f4bcd9`](https://github.com/sedge-hq/sedge/commit/4f4bcd96027a83b53b016905c0d7bb054693247c) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `sedge` starts on Windows again: the binary no longer mistakes itself for a source checkout and
  looks for pi's package.json (`Cannot find module '@earendil-works/pi-coding-agent/package.json'`).
  Starting the daemon and `sedge update` on Windows had the same mistake.

## 0.15.0

### Minor Changes

- [`d071a83`](https://github.com/sedge-hq/sedge/commit/d071a83d0ca52c4013fa7ccfe3b8e86b6964e9ef) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Choose the model the daemon's runs use: for the daemon as a whole (`model`), per agent
  (`agents.<name>.model`) and per channel or signal (`connections.<name>.model`), each with an
  optional thinking level (`anthropic/claude-opus-5-5:medium`). Send `/model` on a channel to pick
  one with buttons, or `/model opus medium`; in the TUI, ask and the agent uses the new `models` and
  `set_model` tools. Changes apply from the next run, without a restart.

### Patch Changes

- [`d071a83`](https://github.com/sedge-hq/sedge/commit/d071a83d0ca52c4013fa7ccfe3b8e86b6964e9ef) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The daemon's log no longer shows routine news as errors: a paired account, MCP servers that
  connected and the pi extensions it loaded are info, and only failures are errors. A task you hand
  the daemon from the terminal (`tell_agent`, `/sedge tell`, `/sedge bg`) can message you on your
  channel when you ask it to, instead of refusing because you started it in the terminal.

## 0.14.0

### Minor Changes

- [`f98029e`](https://github.com/sedge-hq/sedge/commit/f98029e5c8881675a451aa03011343487a2bfb2a) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Security fixes from adversarial testing:
  
  - The sandbox now hides all of sedge's own files (database, conversations, logs, packages, not just
    the config and secrets) and blocks connecting to its socket, through which a sandboxed command
    could ask the daemon to run something outside the sandbox. Commands in it also no longer get
    environment variables named like credentials.
  - sedge's own files are off limits to file tools by resolved path (`../config.json` from the
    workspace, links), not only by their full path, and `send_message` won't attach them.
  - A run woken by your answer to an approval, or by a pick of a button, keeps the stricter rules
    when the run that asked was woken by outside content. Buttons the agent makes can no longer pass
    for sedge's approve and deny ones.
  - Approval messages show the whole call: a command in full, a write's content, an edit's changes,
    whether the run was woken by outside content, and say so when it's cut.
  - Runs woken by outside content may write in their own folder and the workspace again under your
    usual `permissions.write`; only writes elsewhere ask, so a signal's agent can do its work without
    asking at every file.
  - `~` paths (`~/.sedge/config.json`) are resolved to the home folder in every check, as the tools
    read them; `find` and `grep` skip sedge's own files in every folder they search; credential
    variables are taken out when a sandboxed command starts; runs woken by outside content can't set
    named values or write into a project's `.pi` folder without asking.

## 0.13.0

### Minor Changes

- [`a490824`](https://github.com/sedge-hq/sedge/commit/a4908244904385ac0ee0b0a0a24585273cdef3b8) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - pi extensions in the daemon: list them in `piExtensions` in config.json, and their tools, their
  `tool_call` checks and their model providers work in runs you're not watching. Nothing loads
  unless listed. What needs a person doesn't carry over: dialogs answer no, so a check that asks
  before something risky blocks it.

## 0.12.0

### Minor Changes

- [`8ee26a1`](https://github.com/sedge-hq/sedge/commit/8ee26a13aab68c3de539e7f887dfc1d61bfd6600) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Named values: small facts like `mode = away` that signals' conditions read as `state.<name>`
  (`when: state.mode = away`). A signal with `remember` keeps its latest value under a name instead
  of waking the agent, and the daemon's agent sets them with `set_state` ("I'm away till Sunday").
  They survive restarts; the TUI's `state` tool lists them.

## 0.11.0

### Minor Changes

- [`202e7f0`](https://github.com/sedge-hq/sedge/commit/202e7f0b670497a9aa68015d47928139ee72b1a2) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Runs woken by outside content get stricter permissions: a signal's events, and what a run woken by
  one passes on (a message to another agent, a subagent, a timer), use the stricter of `permissions`
  and the new `permissions.signals`, which asks for everything by default. This changes one default:
  such runs now ask before writing files. Loosen it with `"permissions": { "signals": { "write":
  "allow" } }`. Your own messages and terminal tasks keep the usual rules.
  
  Signals can also have `labels`: the cheap triage model tags each event with one ("person",
  "nothing"), the agent and `sedge dash` see it, and `wakeOn` wakes the agent only for the labels you
  choose.

## 0.10.1

### Patch Changes

- [`c3c53a2`](https://github.com/sedge-hq/sedge/commit/c3c53a2f12c9a0ba9b3a4357a6051fdf55f141cb) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `sedge install <name>` scopes only the official names (telegram, slack, github, web, local, mqtt)
  to `@sedge-hq`; any other name installs as written. Filtering `sedge dash` by agent includes its
  subagents' events and runs. The sandbox also hides MCP sign-ins, `~/.npmrc` and git credentials,
  and the pi logins in `SEDGE_AGENT_DIR` when it's set. The TUI's agent knows about limits, the
  sandbox and subagents.

- [`c3c53a2`](https://github.com/sedge-hq/sedge/commit/c3c53a2f12c9a0ba9b3a4357a6051fdf55f141cb) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `sedge dash` shows today's tokens and cost in its header, against your daily limits when set. The
  platform packages on npm get a README that points to `@sedge-hq/sedge`.

## 0.10.0

### Minor Changes

- [`0159e37`](https://github.com/sedge-hq/sedge/commit/0159e37722b622c59a2d23b30d26f8a51024ef8b) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - An optional sandbox for the daemon's agent, off unless `sandbox.enabled` is set in config.json.
  Commands run in the operating system's sandbox (Seatbelt on macOS, bubblewrap on Linux) and file
  tools keep to the same rules: writes stay in the run's folder, the workspace, temp, package caches
  and the folders you list; credentials (`~/.ssh`, cloud logins, pi logins, sedge's secrets) and the
  paths you list can't be read; the network can be turned off. Where no sandbox is available,
  commands don't run while it's on.

### Patch Changes

- [`0159e37`](https://github.com/sedge-hq/sedge/commit/0159e37722b622c59a2d23b30d26f8a51024ef8b) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `sedge dash runs` shows the tokens each run used, and their cost at the model's listed price.
  New docs pages: Limits and costs, and Sandbox; Extensions, MCP and skills now says which pi
  extensions load where.

## 0.9.0

### Minor Changes

- [`38174d1`](https://github.com/sedge-hq/sedge/commit/38174d1b8f8afb9c58240fc07048069b2e6dcb18) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Optional limits on what the agents use, all off unless you set them in `limits` in config.json:
  runs per hour for each agent, tokens and money per day, and subagents at once. When one is
  reached, events from signals, timers and agents wait in the inbox (nothing is dropped), your own
  messages still get answers, and sedge tells you once. A new limit applies without a restart.

## 0.8.0

### Minor Changes

- [`41c898a`](https://github.com/sedge-hq/sedge/commit/41c898a804b1d159d11c9edc3461637b2505da96) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Signals get three more ways to decide what reaches the agent. `when` lets through only events
  whose details meet a condition, like `temperature > 30 and room = kitchen`. `throttle` stays quiet
  for a while after an event gets through. `triage` has a cheap model read each event with your
  instruction first, and the agent wakes only when it should; skipped events show in the inbox with
  the reason. `triageModel` in the config picks the model; the cheapest of your provider's is used
  otherwise.

## 0.7.1

### Patch Changes

- [`6578312`](https://github.com/sedge-hq/sedge/commit/65783129c655d5296ae08b5c99c3dae0b027dcb1) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `mqtt` is now one of the official packages sedge offers to install, for sensors, home automation
  and devices that publish to an MQTT broker.

## 0.7.0

### Minor Changes

- [`97bd8a1`](https://github.com/sedge-hq/sedge/commit/97bd8a12e99a15be1ff118b53a24d8b8af2e389d) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Agents can start subagents: helpers that each take one task, work in parallel, and report back
  to the agent that started them as a new event, so it stays free for your messages meanwhile.
  Every agent with work now runs at the same time, instead of four at most.

- [`cab6c2d`](https://github.com/sedge-hq/sedge/commit/cab6c2d47ec5869af4310ce2822d6c28d6fc8c3b) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Signals can be filtered and batched: `match` and `ignore` decide which events reach the agent,
  and `batch` holds a noisy signal's events for a while and hands them over in one run. Set them
  when connecting, or change them later with the new `update_signal` tool. The official packages
  now include `local`, with webhook, files and command signals.

### Patch Changes

- [`cda5b61`](https://github.com/sedge-hq/sedge/commit/cda5b619afd47544a3ed14b12ac49d5ffeadca57) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The last runs and log lines are written to `~/.sedge/logs` before the daemon stops, instead of
  sometimes being lost on shutdown.

## 0.6.0

### Minor Changes

- [`45d13cd`](https://github.com/sedge-hq/sedge/commit/45d13cdfbb89d3de602f0668ddce33f343fbecde) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `sedge uninstall` removes sedge from your machine: the daemon, the login service, its keychain
  secrets and `~/.sedge`, after showing what goes and asking (`--keep-data` keeps `~/.sedge`).
  `sedge uninstall <package>` removes a package of channels and signals, and the agent can do that
  too with the `uninstall` tool. A package stays while anything it provides is connected.

## 0.5.0

### Minor Changes

- [`0e1ad34`](https://github.com/sedge-hq/sedge/commit/0e1ad34725d723fa8941b241e2f52ddb01997772) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - New official packages: `@sedge-hq/slack`, a second channel over Socket Mode (DMs, buttons, files, pairing by code); `@sedge-hq/github`, with `github-ci` for failing Actions runs and `github` for reviews asked of you, assignments and mentions; and `@sedge-hq/web`, with `web-page` for pages whose text changes and `feed` for new posts on RSS and Atom feeds. MCP servers that sign in with OAuth now work in the daemon too, using the sign-in you did in the TUI. A signal's `every` can depend on its settings.

## 0.4.0

### Minor Changes

- [`5249738`](https://github.com/sedge-hq/sedge/commit/5249738797a74ac1e2821846d9f0f9cbd3bc451e) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - See what sedge did, on your machine only. Every run is recorded with what woke it, how long it took, how it ended and each tool call's timing; every log line (sedge's own, and what pi, MCP servers, channels and signals print) is kept with its level. `sedge dash` has `runs` and `logs` tabs, and its header counts runs, failures and run times since the daemon started, from Effect's metrics. It's all in `~/.sedge/logs`; nothing is sent anywhere.

## 0.3.1

### Patch Changes

- [`710b528`](https://github.com/sedge-hq/sedge/commit/710b528aaa90b6de0c39797b3964a7d02eb6c35c) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `@sedge-hq/kit` is plain TypeScript now: a signal is `every` plus an `async check` (or an async generator for sources that push), a channel is an `async connect` returning plain functions, and secrets arrive as strings. Effect still runs everything underneath (settings decoding, retries, clean stops), and failures now retry with exponential, jittered backoff from 2 seconds to 5 minutes, saying when in the status line. The Effect API moves to `@sedge-hq/kit/effect`. Telegram is rewritten on the plain API, as the example to copy.

## 0.3.0

### Minor Changes

- [`6779ee2`](https://github.com/sedge-hq/sedge/commit/6779ee254845e9c29bb12acba58daf93432c7077) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - `sedge dash`: the dashboard on its own, full screen, with the daemon's status on top, a tab each for agents, the inbox, the outbox, timers and memory, an agent filter, and the selected item in full; it refreshes every two seconds. `/sedge` in the TUI is the same view. The TUI's theme now shades thinking levels in sedge's green. `SEDGE_SECRET_STORE=file` keeps secrets in a file instead of the keychain. The docs have screenshots.

- [`7911183`](https://github.com/sedge-hq/sedge/commit/79111832712f12ecc90e6b76da4797eb749f7722) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Channels and signals import everything from `@sedge-hq/kit`: it hands you Effect's `Effect`, `Stream`, `Schedule`, `Schema`, `Option`, `Redacted` and `Duration`, plus `field.*` settings, `poll(every, check)` and `fetchJson`, so a package needs no `effect` dependency of its own. Community packages: anything tagged `sedge-kit` on npm shows up when you ask sedge to look (`find_packages`), and installing one says plainly that sedge didn't review it. The docs explain how to publish your own.

## 0.2.0

### Minor Changes

- [`8dc3ac6`](https://github.com/sedge-hq/sedge/commit/8dc3ac6758982eba53d8a5c76602a25c25d13452) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Agents. Besides `main`, you can have agents with a purpose of their own ("watch my CI and only tell me when main breaks"), each with its own durable conversation and memory, handling the channels and signals you give it. They run side by side and message each other through the inbox with `tell`. Ask for one in the TUI; `/sedge` opens a dashboard of agents, the inbox, the outbox, timers and memory, and `/sedge tell <agent> <task>` hands one a task.

## 0.1.1

### Patch Changes

- [`1e6f7ca`](https://github.com/sedge-hq/sedge/commit/1e6f7ca8cf86ca52efb50a7c16d497cc19b4a5c7) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The npm pages show the logo, the diagram and working links, point at sedge.sh, and the kit and Telegram packages have READMEs of their own.

## 0.1.0

### Minor Changes

- [`101562a`](https://github.com/sedge-hq/sedge/commit/101562a30377f2f53d2dde2cd8f1c2851be417fd) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Channels and signals. A channel is how sedge and you talk (Telegram first); a signal wakes it when something happens elsewhere, with your instruction for what to do then. Ask in the TUI ("set up telegram", "tell me when my CI fails"): sedge installs the package, asks for secrets in a hidden field and keeps them in your OS keychain, and pairs your account with a one-time invite link. Channels show "typing…" while sedge works, and its messages can carry buttons and files. Write your own with `defineSignal` and `defineChannel` from `@sedge-hq/kit`.
  
  The daemon's agent now runs on pi-durable: every conversation lives in SQLite, a run cut short by a crash or restart resumes where it stopped, and an event that arrives twice is answered once. Under it all are the always-on pieces: an inbox that answers queued events together, timers the agent sets itself, memory files, an outbox with retries, and approvals for risky tool calls that you answer from your phone.

- [`8da2cd6`](https://github.com/sedge-hq/sedge/commit/8da2cd6afea46277a8e67bba02fddb4e59e1e8d5) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - The daemon's runs get your MCP servers (from your global `mcp.json`, found on demand with `tool_search`, approval first when you're not watching) and your skills. Memory follows Anthropic's "components of agent memory": a short `MEMORY.md` index loaded into every run, the rest read when needed, `recall` to search every past conversation, and a nightly dream that checks notes against what happened and tidies them (`"dreaming": false` turns it off). The TUI gets sedge's own theme in the logo's green, and there are docs now, in `docs/`.

### Patch Changes

- [`d3ac977`](https://github.com/sedge-hq/sedge/commit/d3ac977324256d1fddf9f9e7d4ea2aeaa366490d) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Fix a daemon loop that could fill the disk: when the inbox worker or scheduler keeps failing (for example after its database is deleted), it now waits 1 s, 2 s, 4 s … up to a minute between retries and logs one line per repeat. `daemon.log` also rotates past 10 MB.

- [`73cd2bf`](https://github.com/sedge-hq/sedge/commit/73cd2bf584a00c2be98af71f3fdc44793edf3a11) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Install with `curl -fsSL sedge.sh | sh`. Standalone installs now download from GitHub releases and update themselves from there, checking each download against its sha256.

## 0.0.1

### Patch Changes

- [`c24677f`](https://github.com/TheBinaryGuy/sedge/commit/c24677fb967582d400df6085dc4a670136a68a40) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - First release: pi's TUI and print mode as `sedge`, with a background daemon (inbox, timers, self-update) that keeps working after you close the terminal.
