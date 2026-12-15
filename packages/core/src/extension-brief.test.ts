import { describe, expect, it } from 'vitest';
import { setupEvidence, linkGuide } from './extension-brief';
import { extensionGuide, setupDrafts, packageLine } from './extension-setup';
import { setupActions } from './extension-actions';

const source = 'npm:reader';
const command = {
    name: 'books',
    source: 'extension',
    sourceInfo: { scope: 'user', origin: 'package', source },
};
const sample = {
    name: 'reader',
    platform: 'linux',
    commands: [command],
    tools: [
        { name: 'read_catalog', source, active: true },
        { name: 'due_dates', source, active: true },
    ],
    guide: extensionGuide(
        '## Getting started\n1. Link your card on the library website first.\n2. Run `/books connect` to choose your library.\n3. `/books status`',
    ),
};
const step = (ref: string) => ({
    ref,
    title: 'Choose a library',
    detail: 'Select the one that issued your card.',
});

describe('extension guides', () => {
    it('links buttons to the current extension and puts an explicit prerequisite before the action', () => {
        const evidence = setupEvidence(sample);
        const lookup = (fragment: string) =>
            evidence.brief.facts.find(
                (f) =>
                    f.text.includes(fragment) &&
                    (fragment.startsWith('Connect') ? f.ref.startsWith('action') : true),
            )!.ref;
        const card = lookup('Link your card');
        const connect = lookup('Connect Books');
        const plan = { summary: 'Check due dates.', steps: [step(connect), step(card)] };
        expect(linkGuide(evidence, plan)?.steps.map((s) => s.target)).toEqual([
            { kind: 'note', note: '1. Link your card on the library website first.' },
            { kind: 'action', action: expect.objectContaining({ command: '/books connect' }) },
        ]);
        expect(linkGuide(setupEvidence({ ...sample, commands: [] }), plan)).toBeNull();
        expect(linkGuide(evidence, { ...plan, steps: [step(card), step(card)] })).toBeNull();
    });
    it('offers one first use for a working default, even when a model lists every tool', () => {
        const evidence = setupEvidence({
            ...sample,
            guide: extensionGuide(
                '## Usage\nThis works out of the box. No configuration required.',
            ),
        });
        expect(evidence.brief.facts.map((f) => f.ref)).toEqual(['tool1', 'tool2']);
        const guide = linkGuide(evidence, {
            summary: 'Search books.',
            steps: [step('tool2'), step('tool1')],
        });
        expect(guide?.steps.map((s) => s.target)).toEqual([{ kind: 'tool', label: 'Due dates' }]);
        const needs = setupEvidence({
            ...sample,
            guide: extensionGuide(
                '## Setup\nSearch works out of the box.\nYou must link your account before reading loans.\n/books login',
            ),
        });
        expect(needs.brief.facts.some((f) => f.text.includes('Sign in'))).toBe(true);
    });
    it('preserves unknown commands as editable drafts and ignores disabled tools', () => {
        const evidence = setupEvidence({
            ...sample,
            guide: extensionGuide(''),
            tools: [{ source, name: 'write_to_file', active: false }],
        });
        expect([...evidence.targets.values()]).toEqual([{ kind: 'command', draft: '/books' }]);
        expect(
            setupEvidence({ ...sample, guide: extensionGuide(''), tools: [], commands: [] }).brief
                .facts,
        ).toEqual([]);
    });
    it('can find a documented sign-in without onboarding and never drops required arguments', () => {
        const docs =
            '/books login — link your account.\n/books status [verbose] — check the connection.';
        const actions = setupActions([{ ...command, description: docs }], extensionGuide(''));
        expect(actions.map((a) => a.command)).toEqual(['/books login', '/books status']);
        expect(actions[0]?.hint).toBe('Link your account.');
        for (const suffix of [' password', ' --force', ' <key>', ' user@example.com', ';delete']) {
            const c = { ...command, description: '/books login' + suffix };
            expect(setupDrafts([c], extensionGuide(''))).toEqual(['/books']);
        }
    });
    it('keeps private origins, paths, secret-like values, inactive tools and command syntax out of the request', () => {
        const privateValues = [
            'API_KEY=12345',
            'apiKey: 12345',
            'Bearer example',
            'My address is jane@example.org',
            'Config file in C:\\Users\\Jane',
            'See ~/Documents/personal',
            'Use /Users/Jane/Desktop',
            'Use ..\\data',
            'Use \\\\server\\personal',
            'Run at localhost:9122',
            'Start from ./subfolder/abc',
        ];
        for (const value of privateValues) expect(packageLine(value)).toBe('');
        const evidence = setupEvidence({
            ...sample,
            name: '/Users/Jane/library',
            description: 'This is /private.',
            commands: [{ ...command, description: 'Use /books login, then /other status.' }],
            tools: [
                {
                    name: 'catalog',
                    active: true,
                    source: '/Users/Jane',
                    description: 'API_KEY=12345',
                },
            ],
            guide: extensionGuide(
                [
                    '## Getting started',
                    'Sign in on the website.',
                    ...privateValues,
                    '```sh',
                    'export API_KEY=12345',
                    '```',
                    '/books connect',
                    'Use `/other setup`.',
                ].join('\n'),
            ),
        });
        const sent = JSON.stringify(evidence.brief);
        expect(sent).toContain('Sign in on the website');
        expect(sent).not.toMatch(/\/|12345|Jane|private|localhost/);
        expect(evidence.brief.name).toBe('Chat extension');
    });
});
