# @sedge-hq/calendar

## 0.1.5

### Patch Changes

- [#114](https://github.com/sedge-hq/sedge/pull/114) [`2191b9b`](https://github.com/sedge-hq/sedge/commit/2191b9bf583cb035b6a7d8edf0f4090ccedcfb7c) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - Open `/sedge setup` in the terminal to choose a model, change approval defaults and start a chat. Search `/sedge starters` for an idea to edit. The standalone app includes file and text search tools so first launch works without downloading them. The terminal stays responsive while the daemon starts.
  
  Choose a provider or a local model that fits your computer, pick when sedge should ask, then open a blank chat or an editable draft. Find models, agents and open tabs faster. Keep your place and unsaved work in open app tabs, including when switching between a full tab and a chat preview. Browse, filter and page through extensions, install directly from the list and choose whether to get help setting up. See which model will prepare a guide before sharing package notes and available actions. Local instructions also work without a model call. Reopen setup from Installed or with `/extensions setup` in the terminal. Add package-based MCP servers without installing Node.js or npm.
  
  Filter local models by download size, type and fit, see more results and compare versions. On Apple silicon, browse MLX models and connect to a separate app that runs them. Cancelling a download no longer leaves a file error.
  
  See current work above the chat composer, with command details folded until you want them. While sedge is working, Enter steers the current turn and Command+Enter or Ctrl+Enter queues a follow-up by default.
  
  Run freely now applies setup changes, including installs, removals, apps and dashboards, without an extra approval. This includes chats using the default Run freely setting. Use Ask first or Auto to review setup changes. Blocked actions stay blocked and required credentials still need you.
  
  Sign in to GitHub with a one-time code. Connections that share the same GitHub account keep working together when their access token renews. Microsoft and GitHub sign-in can use the built-in registrations. Start with basic account details and select additional permissions for each connection. Invited testers can choose Google identity sign-in through auth.sedge.sh after reviewing what the server sees. Gmail still requires a personal registration for normal use. Mailbox setup shows the account address and lets you type a Gmail label or mail folder directly. On computers without a keychain, simultaneous sign-ins and renewals no longer overwrite each other. Cancelling sign-in stops the pending request. Signing out also ends unfinished sign-ins for that account. Calendar setup explains how to use a private iCal link separately from a mail account.
  
  Pausing a signal keeps its place. Removing and reusing a connection name starts fresh, including folder watches, filter history and channel pairings.
  
  Wait for app data before inspecting a page that’s opening, catch button labels that spill into the next control, and fit dashboard tiles and app controls on small screens. Keep the built-in browser in its own session for each sedge home.
  
  Improve first launch on Windows and Linux, including the runtime packaged with the Windows app, Linux compatibility and startup on systems without a login service.

## 0.1.4

### Patch Changes

- Updated dependencies [[`0817f76`](https://github.com/sedge-hq/sedge/commit/0817f765242cd9caf3d084a4854841dd4c18d010)]:
  - @sedge-hq/kit@0.8.0

## 0.1.3

### Patch Changes

- Updated dependencies [[`c0e8708`](https://github.com/sedge-hq/sedge/commit/c0e870800ce40c01052a326f821824b0b1959d90)]:
  - @sedge-hq/kit@0.7.0

## 0.1.2

### Patch Changes

- Updated dependencies [[`b043cd3`](https://github.com/sedge-hq/sedge/commit/b043cd342f4388912fbd5bd499daeb6e23c673ea)]:
  - @sedge-hq/kit@0.6.0

## 0.1.1

### Patch Changes

- Updated dependencies [[`e7db0f8`](https://github.com/sedge-hq/sedge/commit/e7db0f89b74df463c184aac64b20edc6c30b2f24)]:
  - @sedge-hq/kit@0.5.0

## 0.1.0

### Minor Changes

- [`7e66c04`](https://github.com/sedge-hq/sedge/commit/7e66c043d11cc9cfd1e6f5909fe2743c390d0bb2) Thanks [@TheBinaryGuy](https://github.com/TheBinaryGuy)! - New package with a `calendar` signal: it reads a calendar's iCal address and wakes sedge a while
  before each event (10 minutes by default), and each morning with the day's agenda if you set a
  time. Its `events` action lists a day's events. Recurring, moved and cancelled events are read as
  the calendar has them.
