import { defineSignal, field, type Happening, secret } from '@sedge-hq/kit';
import { details, lineOf, load, occurrences } from './calendar';

const DAY = 86_400_000;
type Entry = { id: string; summary: string; data: ReturnType<typeof details> };
interface Snapshot {
    through: number;
    entries: Entry[];
}

/** Compare only the overlap of the two windows. A meeting ageing out isn't a cancellation. */
export const changes = (ics: string, now: Date, days: number, saved?: string) => {
    const through = now.getTime() + days * DAY;
    const entries = occurrences(ics, now, new Date(through)).map((event) => {
        if (!event.uid)
            throw new Error('An event is missing its calendar ID. Check the calendar link.');
        return {
            id: JSON.stringify([event.uid, event.slot]),
            summary: lineOf(event),
            data: details(event),
        };
    });
    const snapshot = JSON.stringify({ through, entries });
    const events: Happening[] = [];
    if (!saved || snapshot === saved) return { snapshot, events };
    const before = JSON.parse(saved) as Snapshot;
    const old = new Map(before.entries.map((e) => [e.id, e]));
    for (const entry of entries) {
        const previous = old.get(entry.id);
        old.delete(entry.id);
        if (!previous && Date.parse(entry.data.start) < before.through) {
            events.push({
                text: 'Added to calendar: ' + entry.summary,
                details: { event: 'added', ...entry.data },
            });
        } else if (previous && JSON.stringify(previous.data) !== JSON.stringify(entry.data)) {
            events.push({
                text:
                    'Calendar updated: ' +
                    entry.summary +
                    (previous.summary !== entry.summary ? ' (was ' + previous.summary + ')' : ''),
                details: { event: 'changed', ...entry.data, previous: previous.data },
            });
        }
    }
    for (const entry of old.values()) {
        if (
            Date.parse(entry.data.start) <= now.getTime() ||
            Date.parse(entry.data.start) >= through
        )
            continue;
        events.push({
            text: 'Removed from upcoming events: ' + entry.summary,
            details: { event: 'removed', ...entry.data },
        });
    }
    return { snapshot, events };
};

export default defineSignal({
    name: 'calendar-changes',
    summary: 'new, rescheduled or removed events on your calendar',
    settings: {
        url: secret(
            'Your private iCal link (.ics or webcal://). Anyone with the link can read this calendar.',
        ),
        days: field.optional(
            field.number('How many days ahead to watch, from 1 to 90. Defaults to 30.'),
        ),
        minutes: field.optional(field.number('Minutes between checks. Defaults to 5.')),
    },
    validate({ days = 30, minutes = 5 }) {
        if (!Number.isInteger(days) || days < 1 || days > 90 || minutes < 1 || minutes > 1440)
            throw new Error('Choose 1–90 days ahead and 1–1440 minutes between checks.');
    },
    async *watch({ url, days = 30, minutes = 5 }, kit) {
        let saved = await kit.memo.get('schedule');
        while (!kit.signal.aborted) {
            const ics = await load(url, minutes, kit);
            const { snapshot, events } = changes(ics, new Date(), days, saved);
            yield* events;
            if (!kit.signal.aborted) {
                await kit.memo.set('schedule', snapshot);
                saved = snapshot;
                kit.status('Watching the next ' + days + (days === 1 ? ' day' : ' days'));
                await kit.sleep(minutes * 60_000);
            }
        }
    },
});
