# @sedge-hq/web

The web for [sedge](https://sedge.sh), the always-on agent. Follow a page, feed or live service.

- **`web-page`**: a page whose text changes (a status page, release notes), with what was added;
  optionally only when it mentions something.
- **`web-value`**: one value on a page or from an API (a price, a stock count, a status), or
  several named ones, reported when it changes; and the site going down and coming back.
- **`feed`**: new posts on an RSS, Atom or JSON Feed (a blog, releases, a forum).
- **`stream`**: messages pushed over server-sent events or a WebSocket (ntfy, Gotify, Home
  Assistant, any live feed), each one an event.

In `sedge`, say "tell me when the Bun release notes change", "tell me when this kettle drops
under £50", "tell me about new posts on this blog" or "wake me for urgent ntfy messages on my
alerts topic".

## web-page and feed

Both learn what's there first and report only what's new. Settings: `url`, and `minutes` between
looks (default 15 for a page, 30 for a feed); `web-page` also takes `contains`, to stay quiet
until the changed page mentions it. Details: `url` (and for a page, the lines `removed`).

For a public site you can paste the blog link. sedge looks for a feed advertised on the
same origin. Use the direct address for a private feed or a different host.

## Profiles, releases and home devices

- `bluesky` checks the latest 100 entries from a public `profile` every five minutes.
  Only original posts count. An optional `contains` phrase is matched on this computer.
- `npm-version` follows a public `package` on npm by link or name. The release `tag` defaults
  to `latest`. It reads the registry every 30 minutes and never installs the package.
- `home-assistant` reads one `entity` from your HTTPS `server` or loopback. Use a dedicated
  account with limited access. Its long-lived `token` grants the account’s permissions.
  Optionally specify the target `state`. Checks run every 30 `seconds` by default.

## web-value

It reads the page or API every `minutes` (default 10), learns the value on the first look, and
reports each change with the value before and after.

- **`select`** picks the value: a CSS selector on a page (`.price`, `#stock`,
  `#stock li:nth-child(2)`), with `@attribute` to read an attribute instead of the text
  (`meta[itemprop="price"]@content`); or a path into JSON (`data.price`, `items[0].name`,
  `rates["EUR"]`). Left out, it's the whole JSON answer, or the page's text.
- **`fields`** reads several values at once, each as `name = selector or path`
  (`price = .price`, `stock = .availability`), and reports the ones that changed together.
- **`method`**, **`body`** and **`headers`** make it an API call: a `body` is POSTed (JSON gets
  `Content-Type: application/json`), so a GraphQL query is `{"query": "{ … }"}`. Headers are
  `Name: value`.
- **`token`** goes to your keychain and is sent as `Authorization: Bearer <token>`, or wherever
  `{token}` appears in the address, a header or the body instead (`X-Api-Key: {token}`).
- **`account`**, instead of `token`: an account you signed in to with sedge, with any OAuth
  provider, your own included (see [Signing in](#signing-in)). Its current token is used the same
  way.
- **`failures`** (default 3): after that many failed looks in a row (an error, a timeout, a
  selector that matches nothing) it reports the site `down`, once, and `up` when it answers again.
  `0` turns this off.

Text that is plainly a number is read as one: `$1,299.00`, `12,99 €`, `1 299,50` and `45%`
become 1299, 12.99, 1299.5 and 45; `1.2k` or `3 left` stay text. So a condition like
`value < 500` works on a price.

Details: `event` (`changed`, `down` or `up`), `url`, `value` (the new value, or an object of the
fields), `previous`, and for fields `changed` (their names); `down` has `error` and `failures`,
`up` has `downFor` (minutes).

Pages are read as HTML, without running their scripts: a value a page only fills in with
JavaScript isn't there to read. Its API usually is; point `web-value` at that instead.

## stream

It connects to `url` and keeps the connection, reconnecting with backoff (1 second up to 5
minutes, or what the server asks) when it drops.

- An `https://` address must answer with `text/event-stream` (server-sent events). It sends
  `Last-Event-ID` when it reconnects, also after a restart, so a server that keeps events sends
  what was missed.
- A `ws://` or `wss://` address is a WebSocket. **`send`** lists messages to send once
  connected, in order; `{token}` in them stands for the token.
- **`headers`** and **`token`** work as for `web-value`.
- **`skip`** drops messages whose SSE event, or JSON `event` or `type`, is one of these
  (default `keepalive`, `ping`, `pong`, `heartbeat`, `open`, `auth_required`, `auth_ok`).

Details: `url`, `event` (the SSE event's name, when it has one), `id` (the SSE id), and `data`
(JSON as values, text otherwise), so `data.priority >= 4` picks urgent ntfy messages.

- **ntfy**: `https://ntfy.sh/<topic>/sse`.
- **Gotify**: `wss://<server>/stream?token={token}`, with the client token as `token`.
- **Home Assistant**: `wss://<home>/api/websocket`, a long-lived access token as `token`, and
  `send` `{"type": "auth", "access_token": "{token}"}` then
  `{"id": 1, "type": "subscribe_events", "event_type": "state_changed"}`. Add the condition
  `data.type = event` so only events wake sedge.

## Signing in

`web-page`, `web-value`, `feed` and `stream` take an optional **`account`**: the name of an account you signed in to in the
browser, with any OAuth 2 provider, your own included
([Accounts](https://github.com/sedge-hq/sedge/blob/main/docs/accounts.md#any-other-oauth-service)).
Each request carries its current token as `Authorization: Bearer <token>` (or where `{token}`
appears, for `web-value` and `stream`), and sedge renews it when it's due. Give a `token` or an
`account`, not both. A 401 tells sedge the token was refused, so `accounts` can say to sign in
again.

## Website availability

Use `uptime` to check a public HTTPS `url` such as `example.org/shop` from this computer.
Leave out credentials and query strings. It reports an outage after two consecutive failed
checks and a recovery on the first successful response. Page edits are ignored. Set `events`
to `Outages only` or `Recoveries only` to hear about one of those changes. You can adjust
`minutes` between checks (default 5) and `failures` before an outage (default 2).

## Forecasts and incidents

`weather` checks an hourly forecast using a town’s latitude and longitude. Choose rain or snow,
heat or cold and a limit for the next 1–24 hours. Data adapted from
[MET Norway](https://api.met.no/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
MET Norway receives your IP address and coordinates rounded to two decimals. sedge caches the
hourly values and applies your settings locally.

`statuspage` checks a public Statuspage link such as `www.githubstatus.com` for new incidents,
updates and recoveries, every five minutes by default. Neither signal needs an account.
For a live `stream`, three failed connections report an interruption and the next message
reports recovery. Server-sent events resume after the last message sedge received.

## Chat and group conversations

Use a dedicated bot and its HTTPS server. Pair a private `matrix`, `mattermost`, `rocketchat` or `zulip`
channel by sending the one-time code shown in sedge. Approvals use a short code and a number.
Matrix requires an invite-only, unencrypted room with just you and the bot. Its server can
read these messages. Mattermost, Rocket.Chat and Zulip use direct messages. For Rocket.Chat use a dedicated bot on version 8.9 or later with an unencrypted one-to-one chat.

To follow a group, choose `matrix-room`, `mattermost-channel`, `rocketchat-channel` or `zulip-topic`. These watch new
posts without pairing their authors. Only connect groups you have permission to share with your
model. A new Matrix room watch ignores older posts, even if you just removed another watch of
that room. Pausing and resuming the same watch keeps your place. See the
[setup instructions](https://sedge.sh/docs/channels-and-signals#private-chats-and-group-updates).

[Channels and signals](https://github.com/sedge-hq/sedge/blob/main/docs/channels-and-signals.md) · MIT
