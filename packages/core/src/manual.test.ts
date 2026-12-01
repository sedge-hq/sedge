import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    answerManual,
    findPart,
    MANUAL_PAGE,
    MANUAL_PAGES,
    manualParts,
    searchManual,
} from './manual';

const docs = join(import.meta.dirname, '../../../docs');
const ids = (query: string, limit = 5) =>
    searchManual(manualParts(), query, limit).map((h) => h.id);

const mqtt = {
    name: 'mqtt',
    type: 'signal',
    summary: 'Messages on MQTT topics: sensors, home automation, devices.',
    origin: '@sedge-hq/mqtt',
    fields: [
        {
            name: 'url',
            description: 'The broker, like mqtt://localhost',
            secret: false,
            optional: false,
        },
        { name: 'password', description: "The broker's password", secret: true, optional: true },
    ],
    actions: [
        {
            name: 'publish',
            description: 'Publish a payload to a topic on the broker.',
            fields: [
                { name: 'topic', description: 'Where to publish', secret: false, optional: false },
            ],
        },
    ],
};

describe('the manual', () => {
    it('carries every page of the docs', async () => {
        const meta = JSON.parse(await readFile(join(docs, 'meta.json'), 'utf8')) as {
            pages: Array<string>;
        };
        const pages = meta.pages.filter((p) => !p.startsWith('---'));
        expect(MANUAL_PAGES.map((p) => p.slug)).toEqual(pages);
        for (const page of pages) {
            const part = findPart(manualParts(), page);
            expect(part, page).toBeDefined();
            // The whole page, as it is on disk.
            const text = await readFile(join(docs, `${page}.md`), 'utf8');
            const last = text
                .trim()
                .split('\n')
                .pop()!
                .replace(/\]\(\.\/([\w-]+)\.md/g, '](' + '$1');
            expect(part!.full).toContain(last.replace(/\]\(#/g, `](${page}#`));
        }
    });

    it('finds what quiets a noisy signal', () => {
        expect(ids('too many events from a signal').some((id) => id.includes('throttl'))).toBe(
            true,
        );
        expect(ids('debounce').some((id) => /throttl|batch/.test(id))).toBe(true);
    });

    it('finds the accounts when asked how to log in to gmail', () => {
        expect(ids('log in to gmail', 3).some((id) => id.startsWith('accounts'))).toBe(true);
    });

    it('finds a setting by its own name, down to its table row', () => {
        expect(ids('dailyCost')).toContain('configuration#limits/limits.dailycost');
        expect(ids('SEDGE_HOME')[0]).toBe('configuration#environment-variables/sedge_home');
        expect(ids('when').length).toBeGreaterThan(0);
    });

    it('reads a section with its subsections, and links as ids it can read next', () => {
        const text = answerManual(manualParts(), { read: ['./channels-and-signals.md#signals'] });
        expect(text).toContain('### Named values');
        expect(text).toContain('](channels-and-signals#kinds)');
        expect(text).not.toContain('.md)');
    });

    it('pages a long read, and the next page goes on where the first stopped', () => {
        const read = ['channels-and-signals', 'kit', 'configuration'];
        const first = answerManual(manualParts(), { read });
        const second = answerManual(manualParts(), { read, page: 2 });
        expect(first.length).toBeLessThan(MANUAL_PAGE + 200);
        expect(first).toContain('page: 2');
        expect(second).toContain('[Page 2 of');
        expect(second.slice(0, 200)).not.toBe(first.slice(0, 200));
    });

    it('describes the installed kinds, with their settings and actions', () => {
        const parts = manualParts([mqtt]);
        expect(searchManual(parts, 'publish to a topic').map((h) => h.id)).toContain('kind:mqtt');
        const text = answerManual(parts, { read: ['kind:mqtt'] });
        expect(text).toContain('`password` (secret');
        expect(text).toContain('`topic`: Where to publish');
    });

    it('lists the parts when given nothing, and says what to try when nothing matches', () => {
        const list = answerManual(manualParts([mqtt]), {});
        expect(list).toContain('channels-and-signals#filtering-throttling-and-triage');
        expect(list).toContain('kind:mqtt');
        const none = answerManual(manualParts(), { search: ['zzqxv'], read: ['nope#nothing'] });
        expect(none).toContain("the manual's own words");
        expect(none).toContain('No part has this id');
    });
});
