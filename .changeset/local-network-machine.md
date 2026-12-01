---
'@sedge-hq/local': minor
---

`files` reports a new or changed file once it has held still for `settle` seconds (default 2), so
one save or one download is one event, and leaves out swap, backup and temporary files, unfinished
downloads, `node_modules` and `.git` unless `skip` says otherwise. Three new signals: `syslog`
receives syslog from a NAS, router or server over UDP and TCP (RFC 5424 and 3164) on
`127.0.0.1:5514`; `presence` says when a device joins or leaves the local network, by ping and the
ARP table, with a grace time before it counts as gone; `system` reports this machine being
unplugged or plugged in, a low battery, a disk nearly full, waking from sleep, and optionally the
screen locking.
