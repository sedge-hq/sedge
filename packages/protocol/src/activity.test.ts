import { describe, expect, it } from 'vitest';
import { inboxActivity } from './activity';

describe('the user inbox', () => {
    const event = { id: 'task', source: 'timer', createdAt: 7 };
    const alert = {
        id: 's1',
        kind: 'message',
        alert: 'garden',
        text: 'Water the tomatoes',
        thread: 'main',
        createdAt: 6,
    };
    it('mixes fixed alerts with incoming tasks without echoing replies or approvals', () => {
        const { alert: _source, ...reply } = alert;
        const messages = [
            { ...reply, id: 'chat', createdAt: 10 },
            { ...alert, id: 'held', kind: 'approval', createdAt: 9 },
            alert,
        ];
        const events = [event, { ...event, id: 'older', createdAt: 5 }];
        const feed = inboxActivity(events, messages, 2);
        expect(feed).toEqual([
            event,
            expect.objectContaining({
                id: 'alert:s1',
                status: 'alert',
                source: 'garden',
                thread: 'main',
                prompt: 'Water the tomatoes',
            }),
        ]);
        expect(events.map((e) => e.id)).toEqual(['task', 'older']);
        expect(inboxActivity(events, messages, 2)).toEqual(feed);
    });
    it('distinguishes two events with the same fixed alert without changing its message', () => {
        const updates = [
            { ...alert, text: 'Check the shop', alertSummary: 'Site unavailable' },
            {
                ...alert,
                text: 'Check the shop',
                id: 's2',
                createdAt: 8,
                alertSummary: 'Back online',
            },
        ];
        const activity = inboxActivity([], updates, 2);
        expect(activity.map((row) => row.prompt)).toEqual([
            'Check the shop\nEvent · Back online',
            'Check the shop\nEvent · Site unavailable',
        ]);
        expect(activity.map((row) => row.preview)).toEqual([
            'Back online · Check the shop',
            'Site unavailable · Check the shop',
        ]);
        expect(updates.map((row) => row.text)).toEqual(['Check the shop', 'Check the shop']);
    });
    it('keeps the newest message visible when the activity list fills up', () => {
        expect(
            inboxActivity([event], [alert, { ...alert, id: 's2', createdAt: 8 }], 1).map(
                (e) => e.id,
            ),
        ).toEqual(['alert:s2']);
    });
});
