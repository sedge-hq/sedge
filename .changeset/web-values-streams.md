---
'@sedge-hq/web': minor
---

Two new signals. `web-value` reads one value, or several named `fields`, from a page (a CSS
selector, `@attribute` for an attribute) or a JSON API (a path, with `method`, `body`, `headers`
and a `token` from the keychain), and reports when it changes, with `value` and `previous`. Text
that is plainly a number is read as one (`$1,299.00` is 1299), so `when: value < 500` works. After
`failures` failed looks in a row (default 3) it reports the site `down`, and `up` when it's back.
`stream` keeps a connection to a server-sent events address or a WebSocket and reports each
message, with JSON in `data`; it reconnects with backoff, resumes with `Last-Event-ID`, and can
`send` messages on connecting, for ntfy, Gotify and Home Assistant.
