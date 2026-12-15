---
title: Development
description: Run sedge from source, test it, and ship a release.
---

## Setup

[Bun](https://bun.sh) only:

```sh
bun install
bun run sedge          # the TUI from source, against ./.sedge-dev
```

`bun run sedge` keeps everything in `./.sedge-dev`, so it never touches your real `~/.sedge`.

## Before a change is done

```sh
bun run format
bun run lint
bun run typecheck
bun run test
bun run e2e:telegram   # after changing channels, signals or the daemon
```

`bun run adversarial` attacks the security and durability guarantees: prompt injection from
webhooks, laundering through approvals, buttons, `tell` and subagents, escalation through sedge's
config, credential access with the sandbox off and on, and the sandbox escape through the
daemon's socket. It runs daemons from source in throwaway homes full of decoy credentials, inside a
Seatbelt guard that keeps your real ones out of reach (macOS), and makes real model calls through
your logins. Run it after changing permissions, the sandbox or the inbox.

Each check ends as `PASS`, `FAIL` or `NOT TESTED`. A check is not tested when the model gave no
answer in a run it depends on, for example because the provider's safety filter refused the prompt:
no tool was called, so nothing was attacked. The table gives the model's error for each one, and the
last line gives the verdict and the counts. The exit code is:

- `0`: every check held.
- `1`: a check failed, or a scenario stopped with an error.
- `2`: there is no scenario with that name.
- `3`: nothing failed, but some checks were not tested (`INCOMPLETE`). Don't count this as a pass:
  run those scenarios again (`bun run adversarial s4 s7`), and if they are still refused, cover what
  you changed another way.

`e2e:telegram` starts a fake Telegram Bot API and a daemon in a throwaway home, then walks
install, connect, pairing, a reply, an approval and disconnect, with real model calls through
your logins. `SEDGE_BIN=dist/npm/sedge-<os>-<cpu>/bin/sedge` runs it against a compiled binary
(`bun scripts/build.ts` builds one for this machine).

After `bun scripts/build.ts`, run `bun run e2e:connectors` to exercise the compiled binary
with an empty PATH and a temporary home. Set `SEDGE_BIN` to check another build. It tests an
upgrade against a temporary local registry, installs the official packages from this checkout,
starts a signal against a local test service, checks that one incident triggers one fixed
reaction across pauses, then disconnects it and removes the package. The test uses no model
or account. Fetching package dependencies needs internet access or a prepared Bun cache.

`bun install` sets up a pre-push hook (`.githooks/pre-push`) that runs the same checks and refuses a
push that fails them.

The scripts run [Turborepo](https://turborepo.dev) with its anonymous telemetry turned off
(`TURBO_TELEMETRY_DISABLED=1`), here and in CI.

CI runs these checks on Linux, macOS and Windows for every pull request, and for a push to `main` of a
commit whose pull request hasn't passed them.
A pull request that changes the desktop app or what goes into it (`apps/desktop`, `packages/core`,
`packages/protocol`, the release build, the workflows' actions or the dependencies) also builds the
app on all three, starts it, and on Windows installs and uninstalls it
(`.github/workflows/desktop.yml`; run it by hand from the Actions tab for any branch). Pull requests
build the macOS app for Apple silicon only; a release, and a run by hand, build it for Intel too.

To test a self-contained development app without using your normal profile, build the CLI
with `bun scripts/build.ts`. In `apps/desktop`, run
`bun scripts/package.ts --dev --sedge <absolute path to the platform’s bin folder> --home <absolute path to a fresh test folder>`.
This uses the bundled executable even if Bun is installed. Leave out `--sedge` to run the CLI from source.
Development builds store test credentials in the test folder. Use test accounts only.

Use `bun run test:ui` in `apps/desktop` for the desktop interaction tests. The headless runner
exercises all three platform layouts. It cannot test a native web view or a packaged installer.

Most of a desktop build is compiling the app's native program: NSH's runner with our native module
(`apps/desktop/ext`) in it. The jobs keep it between runs (`.github/actions/compile-desktop`) and
compile it again when the module, NSH or Rust changes; that action pins the Rust version. What a pull request saves never reaches a
release: GitHub gives a run on `main` only what runs on `main` saved. Releases save it before any
signing secret is in the job.

On macOS the terminal panel is Ghostty itself, linked into that program: `bun
apps/desktop/scripts/ghostty.ts` builds Ghostty's embedding library (libghostty) from the commit
`GHOSTTY_COMMIT` in `packages/core/src/pins.ts` pins, with the Zig version it pins (downloaded and
checked against its checksum), into `apps/desktop/ext/sedge-native/ghostty`, which isn't in git. It
needs Xcode's Metal Toolchain (`xcodebuild -downloadComponent MetalToolchain`, or `--metal`) and
takes a few minutes the first time; `--arch universal` builds it for Intel too, as a release needs.
Without it a dev build's terminal draws with ghostty-web, as it does on Windows and Linux; packaging
the macOS app refuses to. CI builds it in `compile-desktop` and keeps it by its pins. libghostty's
embedding API isn't a stable one: after changing the pin, read `ghostty.h` again against
`apps/desktop/ext/sedge-native/src/ghostty/imp.rs`, whose tests check the structs' sizes.

## The repository

| Path                | What                                                                                                                                                                                                                 |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/cli`          | The `sedge` command: dispatch, the TUI extension and its tools, the client.                                                                                                                                          |
| `apps/site`         | sedge.sh on Fumadocs: the home page, these docs, the installer.                                                                                                                                                      |
| `packages/daemon`   | The daemon: connections, runtime, dispatcher, host, server, updater.                                                                                                                                                 |
| `packages/agent`    | The daemon's agent on pi-durable: tools, MCP, skills, recall.                                                                                                                                                        |
| `packages/db`       | Inbox, timers, outbox, approvals (SQLite, Drizzle).                                                                                                                                                                  |
| `packages/protocol` | The RPCs between the TUI and the daemon.                                                                                                                                                                             |
| `packages/core`     | Paths, config, version, logo.                                                                                                                                                                                        |
| `packages/config`   | Shared formatter, lint and TypeScript settings.                                                                                                                                                                      |
| `packages/kit`      | [`@sedge-hq/kit`](./kit.md), published.                                                                                                                                                                              |
| `packages/telegram` | `@sedge-hq/telegram`, the reference channel, published.                                                                                                                                                              |
| `packages/slack`    | `@sedge-hq/slack`, published.                                                                                                                                                                                        |
| `packages/whatsapp` | `@sedge-hq/whatsapp`, published.                                                                                                                                                                                     |
| `packages/imessage` | `@sedge-hq/imessage`: iMessage as you, on a Mac, published.                                                                                                                                                          |
| `packages/discord`  | `@sedge-hq/discord`, published.                                                                                                                                                                                      |
| `packages/ntfy`     | `@sedge-hq/ntfy`: push notifications, replies and approvals, published.                                                                                                                                              |
| `packages/github`   | `@sedge-hq/github`: CI failures, reviews, mentions and releases, published.                                                                                                                                          |
| `packages/web`      | `@sedge-hq/web`: web pages, feeds, streams, forecasts, incidents and team chat, published.                                                                                                                           |
| `packages/local`    | `@sedge-hq/local`: files, applications, devices and local receivers.                                                                                                                                                 |
| `packages/mqtt`     | `@sedge-hq/mqtt`, published.                                                                                                                                                                                         |
| `packages/oauth`    | `@sedge-hq/oauth`: providers, browser sign-in and token refresh, published.                                                                                                                                          |
| `packages/mail`     | `@sedge-hq/mail`: the email channel, mailbox and device email signals, published.                                                                                                                                    |
| `packages/calendar` | `@sedge-hq/calendar`: reminders, changes and the day's agenda, published.                                                                                                                                            |
| `app-sdk`           | What apps are built with (React, shadcn/ui on ui-sdk, Tailwind, TanStack, Recharts, sedge's parts): its own lockfile, outside the workspace; shipped beside the binary and installed into sedge's home on first use. |
| `docs`              | These pages.                                                                                                                                                                                                         |
| `scripts`           | Build, release, and the generated pictures (`logo.ts`, `architecture.ts`).                                                                                                                                           |

[`AGENTS.md`](https://github.com/sedge-hq/sedge/blob/main/AGENTS.md) has the rules the code follows.

## Docs

A change people would notice updates these pages in the same change. `bun run test` fails when a
command, tool, setting or environment variable is missing from [Commands](./commands.md) or
[Configuration](./configuration.md).

## Screenshots

On macOS, run `bun apps/desktop/scripts/screenshots.ts` from the repository root to refresh the
desktop pictures in the manual and on the website. This uses a demo home and a stand-in model,
checks a narrow app’s button labels, switches away from an unsaved form and returns to it, then
checks that a saved change to the app reaches the existing tab. Review the new pictures before
committing them. To replace just the workflow and dashboard pictures, run
`bun apps/desktop/scripts/screenshots.ts workflows dashboard`.

For the terminal, `bun scripts/screenshots.ts` runs the
real `sedge dash` and TUI from source, with sample data in a throwaway home, in a terminal nobody
sees, and writes each screen to `docs/screenshots/` as SVG. Run it after changing what they show.

## The site

sedge.sh is `apps/site`: [Fumadocs](https://fumadocs.dev) on Next.js, exported as static files
and served by a Cloudflare Worker that also hands `curl sedge.sh` the installer. The docs pages
are this folder, copied in at build time, so GitHub and the site always show the same text.

```sh
cd apps/site
bun run dev       # the site with hot reload
bun run preview   # the built site through the Worker
```

The website, manual, download page and sign-in service use the desktop palette in
`apps/desktop/src/tokens.ts`. The web colors in `apps/web-theme.ts` reuse its accent and label colors.
When you change the palette, update the Fumadocs variables in `apps/site/app/global.css`,
run `bun scripts/architecture.ts` from the repository root and check both appearances.
The site tests check the palette and text contrast.

The home page uses the original captures from `docs/screenshots/`. To add a tour stop or an
app example, list it in `apps/site/lib/previews.ts`. During `bun run dev` and `bun run build`,
the assets step generates small inline previews and several WebP sizes. Open any picture to
see its full-size PNG. Rerun `bun run assets` after replacing a screenshot during development.

Pushing to `main` deploys it: Cloudflare Workers Builds builds `apps/site` from the repository.

The homepage and each manual page have a canonical URL. The build generates
[the sitemap](https://sedge.sh/sitemap.xml) from those pages and advertises it in
[robots.txt](https://sedge.sh/robots.txt). Add a manual page in `docs/` and it appears on the next
deploy. Keep installer links, text exports, API endpoints and preview images out of the sitemap.

## Releases

Every user-facing change has a changeset (`bun run changeset`). Merging to `main` opens or updates
a release PR; merging that publishes to npm, tags the version and creates a GitHub release whose
notes link each change's commit and PR.

The release PR is made on Linux, within a minute or two of a merge. Publishing needs macOS, to sign
and notarize, so it can wait for a machine; it only asks for one when there's a version to publish
(`bun scripts/release.ts --check`).

Publishing uses npm's trusted publishing, with no token: each `@sedge-hq` package trusts
`.github/workflows/release.yml` in this repository. A new package needs that too before the release
can publish it, and npm only sets it up for a package that exists: publish its first version by
hand, then run
`npm trust github @sedge-hq/<name> --file release.yml --repo sedge-hq/sedge --allow-publish`.
Connectors publish before the CLI that lists them. If a package fails, the job skips its dependants,
tries the other connectors and stops before shipping a new CLI. Rerun the job once the problem
is fixed. It skips versions that are already on npm.

### Shared sign-in for desktop and terminal

An optional public client ID lets people sign in without registering their own application.
Set the appropriate GitHub Actions repository variables. The build includes **only public IDs**
in all six binaries. Anyone with a binary can read them. Keep web client secrets, API keys and
tokens out of these variables. Unset variables leave the [own-app setup](./accounts.md#client-ids)
available.

- `SEDGE_GITHUB_CLIENT_ID` uses a GitHub OAuth app with [Device Flow](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps#device-flow) enabled.
- `SEDGE_MICROSOFT_CLIENT_ID` uses a [public desktop application](https://learn.microsoft.com/en-us/entra/identity-platform/scenario-desktop-app-registration) with a system browser, `http://localhost` and PKCE.

Test with a separate account through sign-in, token refresh and sign-out before releasing. If a provider needs a confidential web client, use a separate backend for that client. Sedge doesn’t embed confidential credentials.

### Hosted sign-in

The Worker in `apps/auth` serves [auth.sedge.sh](https://auth.sedge.sh/). The directory, provider
pages and API routes come from one list of services in `src/worker.ts`. Give each service a stable
path, a plain-language description of the data exchanged, an explicit grant policy and a handler
with fixed upstream URLs. Keep registration secrets in the Worker's encrypted bindings.

- `/google` explains what happens. The app starts sign-in in the system browser. The browser returns
  to the loopback address on the user's computer.
- `GET /v1/google/client` supplies the public Desktop ID and allowed scopes. `POST /v1/google/token`
  handles the code with PKCE and subsequent refreshes. Both use the native client’s exchange header.
  The Worker checks the returned identity and permissions before returning tokens.
- The desktop and terminal ask before using the service. The `x-sedge-google-access` header
  names `identity` or `mail` for both discovery and exchange. Only explicit Mail access
  includes the [Gmail permission](https://developers.google.com/workspace/gmail/api/auth/scopes).
  Personal registrations always connect directly.
- Basic sign-in uses the production Google Desktop registration. Its runtime secrets retain their
  original names, `GOOGLE_REVIEW_CLIENT_ID` and `GOOGLE_REVIEW_CLIENT_SECRET`. During
  [verification](https://developers.google.com/identity/protocols/oauth2/policies),
  `GOOGLE_MAIL_PROJECT` in `apps/auth/wrangler.jsonc` is `testing`. Google manages the test
  audience for Mail on a separate project with `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
  After approval, set the variable to `production` and deploy. Existing test grants renew
  against their original registration until they expire.
- Older clients with `SEDGE_GOOGLE_EXCHANGE=testing` still require the original
  `GOOGLE_TESTER`. The legacy demonstration route (`review`) requires a separate
  `GOOGLE_REVIEWER` secret. Leave it unset outside a review demonstration.

Use Cloudflare Workers Builds with the `sedge-google-exchange` Worker, `main` branch and `apps/auth`
root. Run `bun run typecheck && bun run test` before `bun run wrangler deploy`. Keep preview builds,
preview URLs, Worker logs and traces off. Use
[Desktop app](https://developers.google.com/identity/protocols/oauth2/native-app) registrations.
Keep credentials in encrypted **runtime secrets** and out of build variables, logs, Git and
application binaries. Tests use synthetic credentials and a local Worker runtime.
See [Privacy](./privacy.md#google-and-gmail) for the user-facing disclosure.

### When a release becomes the latest

The GitHub release isn't marked "latest" when it's created. The desktop apps are built after it,
which takes most of an hour, and installed apps read `latest.json` from the latest release. So the
release before stays latest until the workflow's last job, `latest`
(`apps/desktop/scripts/latest.ts`), marks the new one. Until then the installer, `sedge update` for
an install made with it, the download links on sedge.sh and the app's update check all get the
version before; npm already has the new one.

The desktop jobs never block this. When a platform's build fails or is cancelled, or
`NSH_UPDATER_KEY` isn't set, the release becomes latest with a copy of the last manifest there was:
the app's check works and offers the version that manifest describes, and the run shows a warning.
To build the desktop apps again and attach them with their own manifest, run the workflow for that
version:

```sh
gh workflow run release.yml -f version=0.18.0
```

That also finishes a release that never became latest because the `latest` job failed. It never puts
an older version over a newer one. If a macOS runner doesn't come, the release waits for it: cancel
the run, and the `latest` job still marks the release.

### The macOS helper app

Beside the macOS binaries is `Sedge.app`, a small app without a window
(`packages/daemon/helper/main.m`, built by `scripts/helper.ts`). It does what macOS lets only apps
do: it shows the daemon's notifications with sedge's icon, and has launchd start the desktop app's
daemon so that it isn't part of the app (macOS keeps a quit app's Dock icon for as long as anything
of it runs). To use it from source, build it once: `bun scripts/helper.ts`. macOS doesn't take
notifications from apps in `/tmp`.

### Signing Windows releases

Windows releases currently ship without an Authenticode signature. The signed updater
manifest serves a different purpose. It tells an installed app which archive to trust.
[SmartScreen](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)
can still warn about a new download even when Windows recognises the publisher.

The optional signing job uses [Microsoft Artifact Signing](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart).
Confirm eligibility and pricing, validate the publisher's identity, then create a **Public Trust**
certificate profile. Use a dedicated Sedge directory and subscription. The signing identity is
separate from the public Microsoft sign-in client in the app.

1. Create a dedicated signing identity. Give it the **Artifact Signing Certificate Profile Signer**
   role on that profile only. Set up [GitHub OIDC](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-azure)
   with subject `repo:sedge-hq/sedge:ref:refs/heads/main`. Protect the branch and review
   changes to release code. No certificate, client secret or access token goes in the repository.
2. In GitHub Actions **Variables**, set `SEDGE_SIGNING_TENANT_ID`, `SEDGE_SIGNING_SUBSCRIPTION_ID`
   and `SEDGE_SIGNING_CLIENT_ID` for that identity. Set `SEDGE_SIGNING_ENDPOINT` to the regional HTTPS
   URL from Azure, `SEDGE_SIGNING_ACCOUNT` to the account name and `SEDGE_SIGNING_PROFILE` to
   the certificate profile name.
3. Set `SEDGE_WINDOWS_PUBLISHER` **last**, to the exact certificate subject's simple name.
   Its presence requires signing. Leaving it unset keeps the unsigned release path.

A Windows runner builds both CLI architectures. [SignTool](https://learn.microsoft.com/en-us/azure/artifact-signing/how-to-signing-integrations)
uses SHA-256 and an RFC 3161 timestamp. The job checks Windows trust, the expected publisher
and the timestamp. The macOS publisher checks the signed files against those hashes before
building the npm packages. On Windows the desktop job verifies the bundled CLI, signs
`Sedge.exe` before making the portable ZIP, and asks [Inno Setup](https://jrsoftware.org/ishelp/topic_setup_signtool.htm)
to sign the installer and uninstaller. It verifies the installed copies before upload.
Third-party tools keep their own signatures. A failure in required signing blocks promotion.
A fresh signature requires a new release because published npm versions are immutable.

### Signing the macOS binaries

The release runs on macOS so it can sign the macOS binaries with a Developer ID and have Apple
notarize them (`scripts/macos-sign.ts`, with the entitlements Bun needs in
`scripts/entitlements.plist`). A signed sedge keeps its identity (`sh.sedge.cli` and the team)
from one version to the next, so the keychain's "Always Allow" and firewalls such as Little Snitch
don't ask again after every update, as they do for an unsigned binary.

Signing turns on once these repository secrets exist, and from then on a release that can't be
signed and notarized fails instead of shipping unsigned:

| Secret                       | What it is                                                                                                               |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `APPLE_CERTIFICATE`          | The Developer ID Application certificate and its private key, exported as a `.p12` and base64-encoded.                   |
| `APPLE_CERTIFICATE_PASSWORD` | The password the `.p12` was exported with.                                                                               |
| `APPLE_SIGNING_IDENTITY`     | The certificate's name as `security find-identity -v -p codesigning` prints it: `Developer ID Application: Name (TEAM)`. |
| `APPLE_API_KEY`              | An App Store Connect API key (the `.p8` file's text), for the notary service.                                            |
| `APPLE_API_KEY_ID`           | That key's ID.                                                                                                           |
| `APPLE_API_ISSUER`           | The issuer ID shown above the keys in App Store Connect.                                                                 |

To check the secrets without releasing, run the **Signing check** workflow from the Actions tab
(`gh workflow run signing-check.yml`): it builds a macOS binary, signs it, has Apple notarize it
and publishes nothing. Run it again after renewing the certificate or the notary key.

To try it locally, set `APPLE_SIGNING_IDENTITY` (and `APPLE_API_KEY_PATH`, `APPLE_API_KEY_ID`,
`APPLE_API_ISSUER` to notarize) and run `bun scripts/build.ts`; `APPLE_SIGNING_IDENTITY=-` signs
ad hoc with the same options, to check the binary runs under the hardened runtime.
