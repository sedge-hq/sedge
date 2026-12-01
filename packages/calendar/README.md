# @sedge-hq/calendar

Calendars for [sedge](https://sedge.sh), the always-on agent. One signal, **`calendar`**: it
wakes sedge a while before each event, and, if you like, each morning with the day ahead.

It reads the calendar's iCal address (`.ics`, or `webcal://`), which every calendar app gives:

- **Google Calendar:** the calendar's settings → "Secret address in iCal format".
- **iCloud:** share the calendar as a public calendar and copy its link.
- **Outlook:** Settings → Calendar → Shared calendars → Publish a calendar.

No login is needed. Anyone with the address can read the calendar, so it's kept in your keychain.

- **`before`** (default `10 minutes`): how long before each event to wake sedge, with the event's
  title, times, place, organizer and notes. Several are fine (`1 day`, `10 minutes`).
- **`agenda`**: a time like `07:30` to hand sedge the day's events each morning.
- **`refresh`**: how often to fetch the calendar, in minutes (default 5).

In `sedge`, say "brief me ten minutes before each meeting, with what you know about who's in it"
or "every morning at 7:30, tell me what's on today". The agent can also ask, with the **`events`**
action: "what's on tomorrow?".

Recurring events, single occurrences that moved or were cancelled, and all-day events are read as
the calendar has them; times in a zone the calendar names are read in that zone.

[Channels and signals](https://github.com/sedge-hq/sedge/blob/main/docs/channels-and-signals.md) · MIT
