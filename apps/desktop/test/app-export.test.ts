import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { describeSource, lastUpdate, pageCopy, recordsCsv } from '../src/app-export';
import { pageKitSource } from '../scripts/page-kit';
import { PAGE_KIT_CSS, PAGE_KIT_JS } from '../src/page-kit.gen';

const record = (id: string, data: Record<string, unknown>, at: number) => ({
    id,
    data,
    createdAt: at,
    updatedAt: at,
});

describe("an app's records, exported", () => {
    it('as CSV: a column for every field any record has, quoted where it must be', () => {
        const csv = recordsCsv([
            record('a', { title: 'Milk, oat', amount: 3.5 }, 0),
            record('b', { title: 'Say "hi"', tags: ['x'] }, 86_400_000),
        ]);
        const [head, first, second] = csv.split('\n');
        expect(head).toBe('id,title,amount,tags,createdAt,updatedAt');
        expect(first).toBe('a,"Milk, oat",3.5,,1970-01-01T00:00:00.000Z,1970-01-01T00:00:00.000Z');
        expect(second).toContain('"Say ""hi"""');
        expect(second).toContain('"[""x""]"');
    });
});

describe('a copy of the page', () => {
    it('shows the records it had, and refuses to change anything', async () => {
        const html = pageCopy('spend', 'Spending', '<p id="n"></p>', {
            records: [record('a', { title: 'Milk' }, 5)],
            sources: {},
        });
        // The frozen bridge comes first, before sedge's: it answers what the page asks.
        const frozen = /<head><script>([\s\S]*?)<\/script>/.exec(html)![1]!;
        const posted: Array<string> = [];
        const listeners: Record<string, () => void> = {};
        const window = {
            addEventListener: (event: string, f: () => void) => (listeners[event] = f),
        };
        runInNewContext(frozen, {
            window,
            postMessage: (m: string) => posted.push(m),
            addEventListener: window.addEventListener,
            matchMedia: () => ({ matches: true }),
            innerWidth: 800,
            innerHeight: 600,
            setTimeout: (f: () => void) => f(),
            JSON,
        });
        listeners.DOMContentLoaded!();
        const state = posted.map((m) => JSON.parse(m)).find((m) => m.kind === 'state');
        expect(state.state.records).toEqual([
            { id: 'a', title: 'Milk', createdAt: 5, updatedAt: 5 },
        ]);
        (window as unknown as { nsh: { postMessage: (m: string) => void } }).nsh.postMessage(
            JSON.stringify({ kind: 'call', id: 7, method: 'put', args: {} }),
        );
        const answer = posted.map((m) => JSON.parse(m)).find((m) => m.kind === 'answer');
        expect(answer).toMatchObject({ id: 7, error: expect.stringContaining('copy') });
        // A record can't end the script early.
        expect(
            pageCopy('x', 'X', '', {
                records: [record('a', { t: '</script><b>' }, 1)],
                sources: {},
            }),
        ).not.toContain('</script><b>');
    });
});

describe("an app's sources and its Updated", () => {
    it('says what each source is and how it stays current', () => {
        expect(
            describeSource({
                id: 'prs',
                kind: 'mcp',
                server: 'github',
                tool: 'list_prs',
                every: '5m',
            }),
        ).toEqual({
            what: 'github › list_prs',
            how: 'Asked every 5m while the app is open',
        });
        expect(describeSource({ id: 'd', kind: 'signal', signal: 'deploys' }).how).toMatch(/^Live/);
    });

    it('is the latest of its page, its records and its sources', () => {
        expect(lastUpdate(undefined)).toBeUndefined();
        expect(
            lastUpdate({
                page: 10,
                records: [record('a', {}, 30)],
                sources: { s: { value: 1, at: 20 } },
            }),
        ).toBe(30);
        expect(lastUpdate({ records: [], sources: {} })).toBeUndefined();
    });
});

describe('the page blocks and the layout check', () => {
    it('can check a covered web view without waiting on a suspended frame or leaving it narrow', async () => {
        const style = { width: '100%', maxWidth: '', overflow: 'hidden' };
        const measured: string[] = [];
        // A covered window has a layout, but WebKit won't call requestAnimationFrame.
        const page = {
            addEventListener: () => {},
            __sedgeCheck: undefined as unknown as () => Promise<{ widths: number[] }>,
        };
        const code = await Bun.file(new URL('../page-kit/check.js', import.meta.url)).text();
        runInNewContext(code, {
            window: page,
            document: {
                hidden: true,
                documentElement: { clientWidth: 904 },
                body: {
                    innerText: 'My list',
                    style,
                    querySelectorAll: () => {
                        measured.push(style.width);
                        return [];
                    },
                },
            },
        });
        const result = await page.__sedgeCheck();
        expect(result.widths).toEqual([904, 700, 400]);
        expect(measured).toContain('400px');
        expect(style).toEqual({ width: '100%', maxWidth: '', overflow: 'hidden' });
    });

    it('are built into the app from their sources: run `bun scripts/page-kit.ts` after changing them', async () => {
        const fresh = await pageKitSource();
        expect(fresh).toContain(JSON.stringify(PAGE_KIT_JS));
        expect(fresh).toContain(JSON.stringify(PAGE_KIT_CSS));
    });
});
