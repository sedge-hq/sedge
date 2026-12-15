import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { kindChoices, OFFICIAL_KINDS } from '../src/official-kinds';
import { READING } from './sources';

const packages = join(import.meta.dirname, '..', '..', '..', 'packages');

/** Every kind a package brings, as `sedge install` would find it. */
const kindsOf = async (name: string) => {
    const { sedge } = JSON.parse(await readFile(join(packages, name, 'package.json'), 'utf8')) as {
        sedge: { plugins: string[] };
    };
    const modules = await Promise.all(
        sedge.plugins.map((file) => import(join(packages, name, file)) as Promise<object>),
    );
    return modules
        .flatMap((module) => Object.values(module) as Array<Record<string, unknown>>)
        .filter((k) => k && typeof k === 'object' && 'summary' in k)
        .map((k) => ({
            package: name,
            type: k.type ?? k.kind,
            name: k.name,
            summary: k.summary,
        }));
};

it(
    "offers every kind sedge's own packages bring, in their words",
    { timeout: READING },
    async () => {
        const names = [...new Set(OFFICIAL_KINDS.map((kind) => kind.package))];
        const real = (await Promise.all(names.map(kindsOf))).flat();
        const key = (k: { type: unknown; name: unknown }) => `${String(k.type)} ${String(k.name)}`;
        const sorted = <K extends { type: unknown; name: unknown }>(list: K[]) =>
            list.toSorted((a, b) => key(a).localeCompare(key(b)));
        const offered = OFFICIAL_KINDS.map((k) => ({
            package: k.package,
            type: k.type,
            name: k.name,
            summary: k.summary,
        }));
        expect(sorted(offered)).toEqual(sorted(real));
    },
);

it('what is installed is used, what is not is fetched, and your own kinds are there too', () => {
    const installed = [
        { name: 'slack', type: 'channel', summary: 'a newer description' },
        { name: 'pager', type: 'channel', summary: 'mine' },
        { name: 'feed', type: 'signal', summary: 'not a channel' },
    ];
    const choices = kindChoices('channel', installed);
    expect(choices.map((c) => [c.title, c.package ?? 'here'])).toEqual([
        ['Telegram', 'telegram'],
        ['Slack', 'here'],
        ['WhatsApp', 'whatsapp'],
        ['iMessage', 'imessage'],
        ['Discord', 'discord'],
        ['ntfy', 'ntfy'],
        ['Email', 'mail'],
        ['Matrix', 'web'],
        ['Zulip', 'web'],
        ['Mattermost', 'web'],
        ['Rocket.Chat', 'web'],
        ['pager', 'here'],
    ]);
    expect(choices[1]!.summary).toBe('a newer description');
});

it('gives each connector a working package link and every signal a filter reference in the manual', async () => {
    const page = await readFile(join(packages, '..', 'docs', 'channels-and-signals.md'), 'utf8');
    const [kinds, filters] = page.split('### Details for filters');
    const lines = kinds!.split('\n').map((line) => line.split('|').map((s) => s.trim()));
    for (const kind of OFFICIAL_KINDS) {
        const key = '`' + kind.name + '`';
        const row = lines.find((cells) => cells[2] === key);
        expect(row, kind.name).toHaveLength(6);
        expect(row?.[4]).toContain('packages/' + kind.package + ')');
        if (kind.type === 'signal')
            expect(filters!.split('\n').some((line) => line.split('|')[1]?.includes(key))).toBe(
                true,
            );
    }
});
