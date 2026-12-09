# Development

- Bun only (`bun install`, `bun run …`, `bunx`); never npm or pnpm in this repo.
- Before finishing a change, run `bun run format`, `bun run lint`, `bun run typecheck` and
  `bun run test`, and fix what they report. The pre-push hook (`.githooks/pre-push`, set up by
  `bun install`) runs the same checks and refuses a push that fails them.
- Never commit or push unless asked in the current request.
- Commit messages follow Conventional Commits: `type(scope): summary`, imperative, lowercase, no
  trailing period. Scopes are the package (`cli`, `daemon`, `agent`, `db`, `protocol`, `core`) or
  area (`release`, `ci`).
- Anything users would notice also updates `docs/` in the same change: the page that covers it,
  and `docs/commands.md` or `docs/configuration.md` for a new command, tool, setting or
  environment variable (tests fail when one is missing). Pages are for people and agents alike:
  one topic each, frontmatter `title` and `description`, plain Markdown.
- Anything that changes what users get needs a changeset (`bun run changeset`), describing the
  change for the `sedge` package.
- Four spaces. Oxfmt owns formatting; Oxlint owns linting.
- Tests are Vitest on Bun (`bun --bun vitest`), with `@effect/vitest` for Effect code. Every test
  must fail on a defect a user would notice; no tests that only check a mock returned its input.
- Use `bun run sedge` to try changes: it points `SEDGE_HOME` at `./.sedge-dev`.

# Structure

- `apps/cli/src/main.ts` only dispatches, and imports nothing heavy: `sedge` and `sedge -p` run
  pi's `main()` with the Sedge extension (`pi.ts`), `start|stop|update` are Effect CLI commands
  (`commands.ts`), and `sedge pi …` is pi's own CLI. Keep pi out of the paths that don't need it;
  it takes about a second to load. Load pi only through `load-pi.ts`.
- The TUI never waits for the daemon: `sedge` starts it in the background and the extension
  connects when the socket is up.
- The TUI and the desktop app (`apps/desktop`, Native Shell) are two faces of one sedge. The TUI is
  chat plus commands: what sedge can do (its tools, settings, commands) works in both, and both
  reach the daemon only through `packages/protocol`, so a new capability goes into the daemon
  first, then into both. Visual features (the workflow canvas, apps and dashboards, the Browser
  pane) are desktop-only: the TUI keeps the tools behind them and lists what they show, and the
  docs page that covers one says so. Native Shell stays; there is no Electron.
- Apps and dashboards (`packages/core/src/apps.ts`, `packages/daemon/src/apps.ts`,
  `apps/desktop/src/app-view.tsx`): an app's page runs in a web view that loads anything from the web
  but can't navigate away, and reaches sedge only through the bridge in `app-page.ts`, checked by the daemon against its entry. ui-sdk
  is bundled into `src/ui-sdk.gen.ts` by `bun apps/desktop/scripts/ui-sdk.ts`; the skills sedge
  ships are in `skills/` (`sedge-apps` is ours; `ui-sdk` and `agent-browser` come from
  `bun scripts/vendor-skills.ts`). Versions of what sedge ships from others are pinned in
  `packages/core/src/pins.ts`: change one, then rerun both scripts (and agent-browser's checksums
  in `packages/daemon/src/browser.ts`).
- pi's interactive session lives in the TUI process. The daemon's agent is pi-durable
  (`packages/agent`): one durable conversation per thread ("main" is the root) in
  `~/.sedge/agent/durable.sqlite`, with your pi logins and default model. Inbox items are submitted
  with their id as the request id, so a repeat is answered once. pi-durable is experimental: keep
  its packages pinned to one exact version, matching pi's.
- The client and daemon talk only through `packages/protocol` (Effect RPC, NDJSON over a Unix
  socket). Adding or removing an RPC changes `PROTOCOL`, which makes clients replace older daemons.
- The daemon follows the always-on primitives: events go into the inbox (`packages/db`), one
  worker drains it per thread (`runtime.ts`), timers fire into it, memory lives in
  `~/.sedge/memory` and is loaded by `host.ts`, risky tool calls are deferred to approvals, and
  everything the user is told goes through the outbox and `dispatcher.ts`.
- Channels (talk with the user) and signals (wake the agent) are connections
  (`packages/daemon/src/connections.ts`): config entries of a kind from an installed package
  (`"sedge": { "plugins": … }` in its package.json) or a registered module in `~/.sedge/kinds`.
  Kinds are bundled before loading: a compiled binary can't resolve npm packages for modules from
  disk. Secrets go to the OS keychain (`secrets.ts`); the config only names them. Channels pair
  accounts through one-time invite links. The public contract is `@sedge-hq/kit` (`defineChannel`,
  `defineSignal`); `@sedge-hq/telegram` is the reference channel.
- `bun run e2e:telegram` walks install, connect, invite pairing, a reply, an approval and
  disconnect against a fake Bot API (`SEDGE_BIN=…` for a compiled binary). Run it after changing
  channels, signals or the daemon.
- Models on this computer (`packages/daemon/src/local-models`): the list comes live from Hugging
  Face, sedge downloads the files and runs llama.cpp's server for them (one pinned build, checked by
  checksum: change `BUILD` and the checksums together). What's there is written to
  `~/.sedge/models/models.json`, which the TUI, the app's chats and the daemon's runs offer as the
  provider `sedge-local`. pi's own `models.json` is never touched.
- In the desktop app everything opens in a tab (`src/tabs.ts`): setting `screen` goes to that page's
  tab, `openIn` to a chat's. Each chat has a process of its own (`src/sessions.ts`), and `pi` is always
  the one in front, so work that outlasts a moment takes `front()` first and stays with it.
- All agent work in the daemon goes through the inbox (`packages/db/src/inbox.ts`); never call the
  agent directly from an RPC handler.
- Schema changes: edit `packages/db/src/schema`, run `bun run db:generate -- --name <what>`, commit
  both the migration and `migrations.gen.ts`. Never edit a migration that has shipped.
- Write Effect code the Effect 4 way: `Context.Service` classes with static `layer`s, `Effect.fn`
  for service methods, `Schema` for anything crossing a boundary.
- The logo is `LOGO` in `packages/core/src/logo.ts`; after changing it run `bun scripts/logo.ts`
  to regenerate `docs/logo.png` (the README's logo) and `docs/logo.svg`. The README's diagram (`docs/architecture-dark.svg` and `-light.svg`) is
  drawn by `scripts/architecture.ts` in the logo's colours; edit the script, not the SVGs. The
  docs' screenshots come from `bun scripts/screenshots.ts`; rerun it after changing what the TUI
  or `sedge dash` show. The desktop app's (`docs/screenshots/desktop-*.png`) come from
  `bun apps/desktop/scripts/screenshots.ts` (macOS, a demo home under /tmp, a stand-in model);
  rerun it after changing what the app shows.
- On macOS, what an app starts (or has launchd load) belongs to that app and keeps its Dock icon after
  it quits, and only an app's notifications have an icon. Both go through the helper app
  (`packages/daemon/helper`, `packages/daemon/src/helper.ts`), from source after
  `bun scripts/helper.ts`.
- The desktop app's terminal (`src/terminal-panel.tsx`) is Ghostty itself on macOS: libghostty,
  built by `bun apps/desktop/scripts/ghostty.ts` from the commit pinned in `packages/core/src/pins.ts`
  (not in git), linked into `ext/sedge-native` (`src/ghostty/`) and laid over the panel as a view of
  its own. Elsewhere, or without it, ghostty-web draws a `Pty` shell in a web view. Its embedding API
  isn't stable: a new pin means reading `ghostty.h` again.
- The release build (`scripts/build.ts`) ships pi's assets beside the binary and a package.json
  naming the app `sedge`. If pi adds an asset or a worker entrypoint, mirror it there.
