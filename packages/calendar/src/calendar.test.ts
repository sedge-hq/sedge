import type { Happening } from '@sedge-hq/kit';
import { afterEach, describe, expect, it } from 'vitest';
import { changes } from './changes';
import calendar, { agenda, occurrences, parseLead, reminders } from './calendar';

const ics = (...events: ReadonlyArray<string>) =>
    ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//test//EN', ...events, 'END:VCALENDAR', ''].join(
        '\r\n',
    );
const vevent = (...lines: ReadonlyArray<string>) =>
    ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n');

const FEED = ics(
    vevent(
        'UID:review',
        'DTSTAMP:20261101T000000Z',
        'DTSTART:20261202T100000Z',
        'DTEND:20261202T104500Z',
        'SUMMARY:Design review',
        'LOCATION:Room 3',
        'ORGANIZER;CN=Ada:mailto:ada@work.test',
    ),
    // Weekly on Tuesdays, 09:00 in Berlin, a zone the feed names but doesn't describe.
    vevent(
        'UID:standup',
        'DTSTAMP:20261101T000000Z',
        'DTSTART;TZID=Europe/Berlin:20261103T090000',
        'DTEND;TZID=Europe/Berlin:20261103T091500',
        'RRULE:FREQ=WEEKLY;BYDAY=TU',
        'SUMMARY:Standup',
    ),
    // One week it moved to 10:00, and the next it's off.
    vevent(
        'UID:standup',
        'DTSTAMP:20261101T000000Z',
        'RECURRENCE-ID;TZID=Europe/Berlin:20261201T090000',
        'DTSTART;TZID=Europe/Berlin:20261201T100000',
        'DTEND;TZID=Europe/Berlin:20261201T101500',
        'SUMMARY:Standup (moved)',
    ),
    vevent(
        'UID:standup',
        'DTSTAMP:20261101T000000Z',
        'RECURRENCE-ID;TZID=Europe/Berlin:20261208T090000',
        'DTSTART;TZID=Europe/Berlin:20261208T090000',
        'DTEND;TZID=Europe/Berlin:20261208T091500',
        'STATUS:CANCELLED',
        'SUMMARY:Standup',
    ),
    vevent(
        'UID:offsite',
        'DTSTAMP:20261101T000000Z',
        'DTSTART;VALUE=DATE:20261202',
        'DTEND;VALUE=DATE:20261203',
        'SUMMARY:Offsite',
    ),
    vevent(
        'UID:dropped',
        'DTSTAMP:20261101T000000Z',
        'DTSTART:20261202T120000Z',
        'DTEND:20261202T130000Z',
        'STATUS:CANCELLED',
        'SUMMARY:Lunch',
    ),
);

describe('reading a calendar', () => {
    it('expands recurring events with their changes, in the zone they name, and drops cancelled ones', () => {
        const found = occurrences(
            FEED,
            new Date('2026-12-01T00:00:00Z'),
            new Date('2026-12-10T00:00:00Z'),
        );
        expect(found.map((e) => [e.title, e.allDay ? 'all day' : e.start.toISOString()])).toEqual([
            ['Standup (moved)', '2026-12-01T09:00:00.000Z'],
            ['Offsite', 'all day'],
            ['Design review', '2026-12-02T10:00:00.000Z'],
        ]);
        expect(found[2]).toMatchObject({
            location: 'Room 3',
            organizer: 'Ada',
            end: new Date('2026-12-02T10:45:00Z'),
        });
        // Berlin is UTC+1 in winter and UTC+2 in summer.
        expect(
            occurrences(
                FEED,
                new Date('2026-11-01T00:00:00Z'),
                new Date('2026-11-04T00:00:00Z'),
            )[0]!.start.toISOString(),
        ).toBe('2026-11-03T08:00:00.000Z');
        expect(
            occurrences(
                FEED,
                new Date('2027-06-01T00:00:00Z'),
                new Date('2027-06-02T00:00:00Z'),
            )[0]!.start.toISOString(),
        ).toBe('2027-06-01T07:00:00.000Z');
    });

    it('reminds once per event, at the shortest lead it is within, and not for all-day events', () => {
        const now = new Date('2026-12-02T09:52:00Z');
        const events = occurrences(FEED, now, new Date('2026-12-03T10:00:00Z'));
        const ten = parseLead('10 minutes');
        expect(reminders(events, [ten], now)).toEqual([
            expect.objectContaining({
                text: expect.stringMatching(/^Starting in 8 minutes: .*Design review \(Room 3\)$/),
                key: `review@2026-12-02T10:00:00.000Z:${ten}`,
                details: expect.objectContaining({
                    title: 'Design review',
                    start: '2026-12-02T10:00:00.000Z',
                    location: 'Room 3',
                }),
            }),
        ]);
        const both = reminders(events, [parseLead('1 day'), ten], now);
        expect(both.map((h) => h.key)).toEqual([`review@2026-12-02T10:00:00.000Z:${ten}`]);
        expect(reminders(events, [ten], new Date('2026-12-02T10:01:00Z'))).toEqual([]);
        expect(() => parseLead('soonish')).toThrow(/isn't a time before/);
        expect(parseLead('1h')).toBe(3_600_000);
    });

    it('hands over the day once, in the hours after the agenda time', () => {
        // Local times: the morning of 2 December wherever this runs.
        const morning = new Date(2026, 11, 2, 7, 45);
        const local = ics(
            vevent(
                'UID:a',
                'DTSTAMP:20261101T000000Z',
                `DTSTART:${stamp(new Date(2026, 11, 2, 10, 0))}`,
                `DTEND:${stamp(new Date(2026, 11, 2, 11, 0))}`,
                'SUMMARY:Dentist',
            ),
            vevent(
                'UID:b',
                'DTSTAMP:20261101T000000Z',
                `DTSTART:${stamp(new Date(2026, 11, 3, 10, 0))}`,
                `DTEND:${stamp(new Date(2026, 11, 3, 11, 0))}`,
                'SUMMARY:Tomorrow’s thing',
            ),
        );
        const day = agenda(local, '07:30', morning);
        expect(day).toMatchObject({
            key: 'agenda:2026-12-2',
            details: { events: [expect.objectContaining({ title: 'Dentist' })] },
        });
        expect(day!.text).toMatch(/^Today \(.+\): 1 event\.\n- .*Dentist$/);
        expect(agenda(local, '07:30', new Date(2026, 11, 2, 7, 0))).toBeUndefined();
        expect(agenda(local, '07:30', new Date(2026, 11, 2, 11, 0))).toBeUndefined();
        expect(agenda(local, '07:30', new Date(2026, 11, 4, 8, 0))?.text).toMatch(
            /nothing on the calendar/,
        );
    });
});

/** A UTC iCal timestamp. */
const stamp = (date: Date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');

let stop: Array<() => Promise<void> | void> = [];
afterEach(async () => {
    for (const done of stop.reverse()) await done();
    stop = [];
});

describe('the calendar signal', () => {
    it('fetches the feed, wakes sedge before an event, and lists events when asked', async () => {
        const soon = new Date(Math.ceil((Date.now() + 5 * 60_000) / 60_000) * 60_000);
        const feed = ics(
            vevent(
                'UID:call',
                'DTSTAMP:20261101T000000Z',
                `DTSTART:${stamp(soon)}`,
                `DTEND:${stamp(new Date(soon.getTime() + 30 * 60_000))}`,
                'SUMMARY:Call with Bob',
            ),
        );
        const server = Bun.serve({
            port: 0,
            fetch: () => new Response(feed, { headers: { 'content-type': 'text/calendar' } }),
        });
        stop.push(() => server.stop(true));
        const happened: Array<Happening> = [];
        const statuses: Array<string> = [];
        const memo = new Map<string, string>();
        const running = calendar.start(
            { url: `${server.url.origin}/cal.ics`, before: ['10 minutes'] },
            {
                status: (line) => void statuses.push(line),
                memoGet: async (key) => memo.get(key),
                memoSet: async (key, value) => void memo.set(key, value),
                happened: async (h) => void happened.push(h),
                received: async () => {},
                claim: async () => false,
            },
        );
        stop.push(() => running.stop());
        for (let i = 0; i < 200 && happened.length === 0; i++) await Bun.sleep(20);
        expect(happened).toEqual([
            expect.objectContaining({
                text: expect.stringMatching(/^Starting in [56] minutes: .*Call with Bob$/),
                key: `call@${soon.toISOString()}:600000`,
            }),
        ]);
        expect(statuses.at(-1)).toMatch(/^next: .*Call with Bob$/);
        expect(await running.act!('events', { from: 'today', days: 2 })).toMatch(/Call with Bob/);
        await expect(running.act!('events', { from: 'someday' })).rejects.toThrow(/isn't a day/);
    });
});

describe('calendar changes', () => {
    const now = new Date('2026-12-01T00:00:00Z');
    it('silently learns the calendar and reports moves, additions and cancellations once', () => {
        const base = changes(FEED, now, 10);
        expect(base.events).toEqual([]);
        const newer = FEED.replaceAll('20261202T100000Z', '20261202T113000Z')
            .replace('LOCATION:Room 3', 'LOCATION:Room 5')
            .replace('SUMMARY:Offsite', 'SUMMARY:Offsite\r\nSTATUS:CANCELLED')
            .replace(
                'END:VCALENDAR',
                vevent('UID:new', 'SUMMARY:Walk', 'DTSTART:20261203T123000Z') + '\r\nEND:VCALENDAR',
            );
        const next = changes(newer, now, 10, base.snapshot);
        expect(next.events.map((e) => e.details)).toMatchObject([
            {
                event: 'changed',
                title: 'Design review',
                location: 'Room 5',
                start: '2026-12-02T11:30:00.000Z',
                previous: { start: '2026-12-02T10:00:00.000Z', location: 'Room 3' },
            },
            { event: 'added', title: 'Walk' },
            { event: 'removed', title: 'Offsite' },
        ]);
        expect(changes(newer, now, 10, next.snapshot).events).toEqual([]);
    });
    it("keeps the original date as a moved weekly meeting's identity and ignores the rolling horizon", () => {
        const base = changes(FEED, now, 10);
        const rescheduled = FEED.replace('20261201T100000', '20261201T110000').replace(
            '20261201T101500',
            '20261201T111500',
        );
        const shifted = changes(rescheduled, now, 10, base.snapshot);
        expect(shifted.events.map((e) => e.details)).toMatchObject([
            { event: 'changed', title: 'Standup (moved)' },
        ]);
        expect(
            changes(rescheduled, new Date('2026-12-06T00:00:00Z'), 10, shifted.snapshot).events,
        ).toEqual([]);
    });
});
