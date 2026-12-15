import { defineSignal, field, type Happening, type Kit, secret } from '@sedge-hq/kit';
import ICAL from 'ical.js';

/** One occurrence of an event: a recurring event has one per time it happens. */
export interface Occurrence {
    readonly uid: string;
    /** Stable slot in a repeating series, even if this occurrence moves. */
    readonly slot?: string;
    readonly title: string;
    readonly start: Date;
    readonly end: Date;
    readonly allDay: boolean;
    readonly location?: string;
    readonly description?: string;
    readonly organizer?: string;
}

// ── Reading a calendar ─────────────────────────────────────────────────────────────────────────

/** The offset of `zone` from UTC at `at`, in ms. */
const offsetIn = (zone: string, at: number) => {
    const parts = Object.fromEntries(
        new Intl.DateTimeFormat('en-US', {
            timeZone: zone,
            hourCycle: 'h23',
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: 'numeric',
            minute: 'numeric',
            second: 'numeric',
        })
            .formatToParts(new Date(at))
            .map((part) => [part.type, Number(part.value)]),
    ) as Record<string, number>;
    const wall = Date.UTC(
        parts.year!,
        parts.month! - 1,
        parts.day!,
        parts.hour!,
        parts.minute!,
        parts.second!,
    );
    return wall - Math.floor(at / 1000) * 1000;
};

const isZone = (zone: string) => {
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: zone });
        return true;
    } catch {
        return false;
    }
};

/**
 * A calendar time as an instant. Feeds often name a zone (`TZID=Europe/Berlin`) without
 * describing it in a VTIMEZONE; ical.js then reads the time as this machine's, so here the named
 * zone is applied instead.
 */
const instant = (time: ICAL.Time, tzid: string | undefined): Date => {
    if (
        !time.isDate &&
        tzid &&
        time.zone === ICAL.Timezone.localTimezone &&
        !ICAL.TimezoneService.has(tzid) &&
        isZone(tzid)
    ) {
        const wall = Date.UTC(
            time.year,
            time.month - 1,
            time.day,
            time.hour,
            time.minute,
            time.second,
        );
        const guess = wall - offsetIn(tzid, wall);
        return new Date(wall - offsetIn(tzid, guess));
    }
    return time.toJSDate();
};

/** The zone a property's time is in, as the feed names it. */
const zoneOf = (component: ICAL.Component, property: string) => {
    const value = component.getFirstProperty(property)?.getParameter('tzid');
    return typeof value === 'string' ? value : undefined;
};

const text = (value: unknown) =>
    typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;

/** Every occurrence that overlaps `from`–`to`, soonest first. Cancelled ones are left out. */
export const occurrences = (ics: string, from: Date, to: Date): Array<Occurrence> => {
    const root = new ICAL.Component(ICAL.parse(ics));
    for (const zone of root.getAllSubcomponents('vtimezone')) {
        const tzid = zone.getFirstPropertyValue('tzid');
        if (typeof tzid === 'string' && !ICAL.TimezoneService.has(tzid))
            ICAL.TimezoneService.register(zone);
    }
    const vevents = root.getAllSubcomponents('vevent');
    // Changes to single occurrences of a recurring event (RECURRENCE-ID) belong to it.
    const exceptions = new Map<string, Array<ICAL.Component>>();
    for (const vevent of vevents) {
        if (!vevent.hasProperty('recurrence-id')) continue;
        const uid = String(vevent.getFirstPropertyValue('uid'));
        exceptions.set(uid, [...(exceptions.get(uid) ?? []), vevent]);
    }
    const found: Array<Occurrence> = [];
    const add = (item: ICAL.Event, start: ICAL.Time, end: ICAL.Time, slot?: string) => {
        if (
            String(item.component.getFirstPropertyValue('status') ?? '').toUpperCase() ===
            'CANCELLED'
        )
            return;
        const zone = zoneOf(item.component, 'dtstart');
        const at = instant(start, zone);
        // An event with no end lasts no time, or all day when it's a date (RFC 5545).
        const until = end
            ? instant(end, zoneOf(item.component, 'dtend') ?? zone)
            : start.isDate
              ? new Date(at.getTime() + 86_400_000)
              : at;
        if (until <= from || at >= to) return;
        const organizer = item.component.getFirstProperty('organizer');
        found.push({
            uid: item.uid,
            ...(slot ? { slot } : {}),
            title: text(item.summary) ?? '(untitled)',
            start: at,
            end: until,
            allDay: start.isDate,
            ...(text(item.location) ? { location: text(item.location)! } : {}),
            ...(text(item.description) ? { description: text(item.description)! } : {}),
            ...(organizer
                ? {
                      organizer:
                          text(organizer.getParameter('cn')) ??
                          String(organizer.getFirstValue()).replace(/^mailto:/i, ''),
                  }
                : {}),
        });
    };
    for (const vevent of vevents) {
        if (vevent.hasProperty('recurrence-id')) continue;
        const event = new ICAL.Event(vevent, {
            exceptions: exceptions.get(String(vevent.getFirstPropertyValue('uid'))) ?? [],
        });
        if (!event.startDate) continue;
        if (!event.isRecurring()) {
            add(event, event.startDate, event.endDate);
            continue;
        }
        const iterator = event.iterator();
        // Bounded, so a feed with a rule that never gets there can't hang it.
        for (let i = 0, next = iterator.next(); next && i < 50_000; i++, next = iterator.next()) {
            const details = event.getOccurrenceDetails(next);
            if (instant(details.startDate, zoneOf(vevent, 'dtstart')) >= to) break;
            add(details.item, details.startDate, details.endDate, next.toString());
        }
    }
    return found.sort((a, b) => a.start.getTime() - b.start.getTime());
};

// ── What it tells sedge ────────────────────────────────────────────────────────────────────────

const UNITS: Record<string, number> = { m: 60_000, h: 3_600_000, d: 86_400_000 };

/** `10 minutes`, `1 hour`, `2 days`, `30m`: in ms. */
export const parseLead = (lead: string) => {
    const match = /^\s*(\d+(?:\.\d+)?)\s*(m|mins?|minutes?|h|hrs?|hours?|d|days?)\s*$/i.exec(lead);
    if (!match)
        throw new Error(`"${lead}" isn't a time before: say like 10 minutes, 1 hour or 1 day.`);
    return Number(match[1]) * UNITS[match[2]!.charAt(0).toLowerCase()]!;
};

const clock = (date: Date) =>
    date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const day = (date: Date) =>
    date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

/** One line: `Tue 2 Dec 10:00–10:45 Standup (Room 3)`. */
export const lineOf = (event: Occurrence, withDay = true) =>
    `${withDay ? `${day(event.start)} ` : ''}${event.allDay ? 'all day' : `${clock(event.start)}–${clock(event.end)}`} ${event.title}${event.location ? ` (${event.location})` : ''}`;

export const details = (event: Occurrence) => ({
    title: event.title,
    start: event.start.toISOString(),
    end: event.end.toISOString(),
    allDay: event.allDay,
    ...(event.location ? { location: event.location } : {}),
    ...(event.organizer ? { organizer: event.organizer } : {}),
    ...(event.description
        ? {
              description:
                  event.description.length > 4000
                      ? `${event.description.slice(0, 4000)}…`
                      : event.description,
          }
        : {}),
});

const until = (ms: number) => {
    const minutes = Math.max(1, Math.round(ms / 60_000));
    if (minutes < 90) return `in ${minutes} minute${minutes === 1 ? '' : 's'}`;
    const hours = Math.round(minutes / 60);
    return hours < 36 ? `in ${hours} hours` : `in ${Math.round(hours / 24)} days`;
};

/** The events starting within one of the `leads` from `now`: one happening per event and lead. */
export const reminders = (
    events: ReadonlyArray<Occurrence>,
    leads: ReadonlyArray<number>,
    now: Date,
): Array<Happening> =>
    events.flatMap((event) => {
        const left = event.start.getTime() - now.getTime();
        if (event.allDay || left <= 0) return [];
        // Only the shortest lead it's within: a 1-day and a 10-minute reminder don't both fire late.
        const lead = [...leads].sort((a, b) => a - b).find((lead) => left <= lead);
        if (lead === undefined) return [];
        return [
            {
                text: `Starting ${until(left)}: ${lineOf(event, left > 18 * 3_600_000)}`,
                key: `${event.uid}@${event.start.toISOString()}:${lead}`,
                details: details(event),
            },
        ];
    });

/** `07:30` today, on this machine's clock. */
const todayAt = (time: string, now: Date) => {
    const match = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(time);
    if (!match) throw new Error(`"${time}" isn't a time of day: say like 07:30.`);
    const at = new Date(now);
    at.setHours(Number(match[1]), Number(match[2]), 0, 0);
    return at;
};

/** The day's events, once, in the three hours after `time` (so a late start still gets it). */
export const agenda = (ics: string, time: string, now: Date): Happening | undefined => {
    const at = todayAt(time, now);
    if (now < at || now.getTime() - at.getTime() > 3 * 3_600_000) return undefined;
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    const today = occurrences(ics, start, end);
    return {
        text:
            today.length === 0
                ? `Today (${day(start)}): nothing on the calendar.`
                : `Today (${day(start)}): ${today.length} event${today.length === 1 ? '' : 's'}.\n${today.map((e) => `- ${lineOf(e, false)}`).join('\n')}`,
        key: `agenda:${start.getFullYear()}-${start.getMonth() + 1}-${start.getDate()}`,
        details: { events: today.map(details) },
    };
};

// ── Fetching ───────────────────────────────────────────────────────────────────────────────────

const cache = new Map<string, { readonly at: number; readonly ics: string }>();

/** The feed, fetched again when it's older than `refresh` minutes. */
export const load = async (url: string, refresh: number, kit: Kit) => {
    const cached = cache.get(url);
    if (cached && Date.now() - cached.at < refresh * 60_000) return cached.ics;
    const response = await fetch(url.replace(/^webcal:/i, 'https:'), {
        headers: { accept: 'text/calendar' },
        signal: AbortSignal.any([kit.signal, AbortSignal.timeout(60_000)]),
    });
    if (!response.ok)
        throw new Error(`The calendar answered ${response.status} ${response.statusText}.`);
    const ics = await response.text();
    if (!/BEGIN:VCALENDAR[\s\S]*END:VCALENDAR/i.test(ics))
        throw new Error("That address doesn't give an iCal calendar.");
    cache.set(url, { at: Date.now(), ics });
    return ics;
};

/** `today`, `tomorrow` or a date like 2026-12-24, as the start of that day here. */
const dayFrom = (text: string | undefined, now: Date) => {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const word = (text ?? 'today').trim().toLowerCase();
    if (word === 'today') return start;
    if (word === 'tomorrow') {
        start.setDate(start.getDate() + 1);
        return start;
    }
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(word);
    if (!match)
        throw new Error(`"${text}" isn't a day: say today, tomorrow or a date like 2026-12-24.`);
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
};

/**
 * A calendar as a sedge signal: it wakes the agent a while before each event (ten minutes, by
 * default) and, if you like, each morning with the day ahead. It reads the calendar's iCal
 * address, which every calendar app can give, so no login is needed; the address is kept as a
 * secret, since anyone with it can read the calendar.
 */
export default defineSignal({
    name: 'calendar',
    summary: 'your calendar: a word before each event, and the day ahead each morning',
    settings: {
        url: secret(
            'The calendar’s iCal link (.ics or webcal://). In Google Calendar, use the secret address in iCal format. Anyone with the link can read events. Avoid publishing a private calendar.',
        ),
        before: field.optional(
            field.list(
                'How long before an event to wake sedge, like 10 minutes or 1 hour (several are fine). Default: 10 minutes.',
            ),
        ),
        agenda: field.optional(
            field.text(
                'A time each day, like 07:30, to hand sedge the day’s events. Default: none.',
            ),
        ),
        refresh: field.optional(
            field.number('How often to fetch the calendar again, in minutes. Default: 5.'),
        ),
    },
    actions: {
        events: {
            description:
                'List the calendar’s events: from a day (today, tomorrow, or a date like 2026-12-24; default today) for some days (default 1).',
            input: {
                from: field.optional(field.text('today, tomorrow, or a date like 2026-12-24.')),
                days: field.optional(field.number('How many days. Default: 1.')),
            },
            run: async ({ from, days }, { url, refresh }, kit) => {
                const start = dayFrom(from, new Date());
                const end = new Date(start);
                end.setDate(end.getDate() + Math.max(1, Math.min(days ?? 1, 92)));
                const found = occurrences(await load(url, refresh ?? 5, kit), start, end);
                return found.length === 0
                    ? `Nothing on the calendar from ${day(start)} to ${day(new Date(end.getTime() - 1))}.`
                    : found.map((event) => lineOf(event)).join('\n');
            },
        },
    },
    every: '1 minute',
    check: async ({ url, before, agenda: time, refresh }, kit) => {
        const leads = (before?.length ? before : ['10 minutes']).map(parseLead);
        const ics = await load(url, refresh ?? 5, kit);
        const now = new Date();
        const ahead = new Date(now.getTime() + Math.max(...leads));
        const upcoming = occurrences(ics, now, ahead);
        const next = upcoming.find((event) => !event.allDay && event.start > now);
        kit.status(next ? `next: ${lineOf(next)}` : 'nothing coming up');
        const day = time ? agenda(ics, time, now) : undefined;
        return [...(day ? [day] : []), ...reminders(upcoming, leads, now)];
    },
});
