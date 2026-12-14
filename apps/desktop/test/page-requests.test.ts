import { describe, expect, it, vi } from 'vitest';
import { pageRequests } from '../src/page-requests';

describe('asking about an app as it opens', () => {
    it('waits for the page before reading, without repeating a request on later snapshots', async () => {
        const sent: number[] = [];
        const page = pageRequests('garden', (m) => sent.push(m.id));
        const check = page.ask('check', {});
        const snapshot = page.ask('snapshot', {});
        expect(sent).toEqual([]);
        page.opened();
        page.opened();
        expect(sent).toHaveLength(2);
        page.answer(sent[1]!, { value: 'Plant mint' });
        page.answer(sent[0]!, { value: { widths: [700, 400] } });
        await expect(check).resolves.toEqual({ widths: [700, 400] });
        await expect(snapshot).resolves.toBe('Plant mint');
    });

    it('does not replay an action on a different document', async () => {
        const sent: string[] = [];
        const page = pageRequests('garden', (m) => sent.push(m.op));
        await expect(page.ask('act', {})).rejects.toThrow(/loading/);
        page.opened();
        const click = page.ask('act', {});
        page.reload();
        await expect(click).rejects.toThrow(/reloaded/);
        page.opened();
        expect(sent).toEqual(['act']);
    });

    it('drops a read when the app closes or takes too long to open', async () => {
        vi.useFakeTimers();
        try {
            const sent: string[] = [];
            const page = pageRequests('garden', (m) => sent.push(m.op));
            const check = page.ask('check', {});
            vi.advanceTimersByTime(30_000);
            await expect(check).rejects.toThrow(/didn't answer/);
            const query = page.ask('query', {});
            page.close();
            await expect(query).rejects.toThrow(/closed/);
            page.opened();
            expect(sent).toEqual([]);
        } finally {
            vi.useRealTimers();
        }
    });
});
