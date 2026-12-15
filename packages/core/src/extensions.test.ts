import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    extensionPage,
    npmSourceName,
    extensionResults,
    findExtensions,
    pastedSource,
    weeklyDownloads,
} from './extensions';

import { setupActions, setupReply } from './extension-actions';
import {
    isSetupCommand,
    commandsForExtension,
    registeredTools,
    readExtensionTools,
    extensionGuide,
    setupDrafts,
} from './extension-setup';

afterEach(() => vi.unstubAllGlobals());

describe('finding chat extensions', () => {
    it('orders popular extensions by downloads and keeps relevance for a specific search', () => {
        const hits = [
            {
                package: {
                    name: '@tools/web',
                    version: '0.2',
                    description: '![badge](icon.png) <b>Page</b> [search](link)\n for you',
                    publisher: { username: 'Ada' },
                },
                downloads: { weekly: 200 },
            },
            { package: { name: 'fetch', version: '1.0' }, downloads: { weekly: 4100 } },
            { package: { name: 'npm:somewhere-else', version: '1.0' } },
        ];
        expect(extensionResults(hits, true).map((h) => h.name)).toEqual(['fetch', '@tools/web']);
        const [first] = extensionResults(hits, false);
        expect(first).toEqual({
            name: '@tools/web',
            version: '0.2',
            description: 'Page search for you',
            publisher: 'Ada',
            weekly: 200,
        });
        expect(weeklyDownloads(4100)).toBe('4.1k downloads this week');
    });
    it('offers pasted installs directly and keeps unfinished addresses out of public search', async () => {
        const command = '$ sedge pi install npm:@tools/web@0.2';
        expect(pastedSource(command)).toBe('npm:@tools/web@0.2');
        expect((await findExtensions(command)).map((x) => x.name)).toEqual(['npm:@tools/web@0.2']);
        expect(await findExtensions('pi install npm:')).toEqual([]);
        expect(await findExtensions('https:')).toEqual([]);
        expect(await findExtensions('/Users/example/work')).toEqual([]);
        expect(await findExtensions('C:\\Users\\example')).toEqual([]);
        expect(await findExtensions('~/Documents/tools')).toEqual([]);
        expect(pastedSource('write notes')).toBeUndefined();
    });
});

describe('directory browsing', () => {
    it('counts actual matches and advances past noise, duplicates and invalid names', async () => {
        const pages = [
            ['pi-memory', 'pi-writing', 'pi-memory', '@../memory', '..', 'pi-agent'],
            ['pi-notes'],
        ];
        const calls: URL[] = [];
        vi.stubGlobal('fetch', async (address: string) => {
            const url = new URL(address);
            calls.push(url);
            const names = pages[url.searchParams.get('from') === '6' ? 1 : 0]!;
            return Response.json({
                total: 7,
                objects: names.map((name) => ({
                    package: {
                        name,
                        version: '1',
                        keywords: ['pi-package', name === 'pi-notes' ? 'memory' : 'chat'],
                    },
                })),
            });
        });
        const page = await extensionPage('memory', { size: 6 });
        expect(page.hits.map((e) => e.name)).toEqual(['pi-memory']);
        expect(page.next).toBe(6);
        const last = await extensionPage('memory', { size: 6, from: page.next });
        expect(last.hits.map((e) => e.name)).toEqual(['pi-notes']);
        expect(last.next).toBeUndefined();
        expect(calls.map((c) => c.searchParams.get('text'))).toEqual([
            'keywords:pi-package memory',
            'keywords:pi-package memory',
        ]);
        expect((await extensionPage('nonsense')).hits).toEqual([]);
    });
    it('combines the task with the typed query, including words in the publisher', () => {
        const objects = ['browser', 'editor', 'notes'].map((name) => ({
            package: { name, version: '1', publisher: { username: 'Bea' } },
        }));
        expect(extensionResults(objects, false, 'bea', 'Writing').map((h) => h.name)).toEqual([
            'editor',
            'notes',
        ]);
        expect(extensionResults(objects, false, 'other', 'Web search')).toEqual([]);
    });
    it('never sends pasted sources, local paths or incomplete install commands to public search', async () => {
        const fetchSpy = vi.fn();
        vi.stubGlobal('fetch', fetchSpy);
        for (const text of [
            'git@private:folder/name',
            'pi install npm:',
            'npm:../bin',
            'sedge pi install /Users/me',
            'D:\\Me',
            'npm:@private/thing',
            'http://localhost/path',
            'jane@example.org',
            '../tools',
        ]) {
            await extensionPage(text, { topic: 'Agents' });
        }
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(npmSourceName('npm:@team/example@1.0')).toBe('@team/example');
        expect(npmSourceName('npm:@../bin')).toBeUndefined();
    });
});

describe('extension setup', () => {
    const origin = { source: 'npm:notes@1', scope: 'user', origin: 'package' };
    it('only offers commands and tools registered by this installation in this chat', () => {
        const commands = commandsForExtension(
            [
                { name: 'notes', source: 'extension', sourceInfo: origin },
                {
                    name: 'shadow',
                    source: 'extension',
                    sourceInfo: { ...origin, scope: 'project' },
                },
                {
                    name: 'wrong',
                    source: 'extension',
                    sourceInfo: { ...origin, source: 'npm:notes@2' },
                },
                { name: 'other', source: 'skill', sourceInfo: origin },
            ],
            origin.source,
        );
        expect(commands.map((c) => c.name)).toEqual(['notes']);
        const guide = extensionGuide(
            '## Quick start\n/notes onboard\n/not-installed authorize\n/notes login token=private\n/notes doctor\n/notes help; run',
        );
        expect(setupDrafts(commands, guide)).toEqual(['/notes onboard', '/notes doctor', '/notes']);
        const list = registeredTools(
            [
                { name: 'put_note', sourceInfo: origin },
                { name: 'remove_note', sourceInfo: origin },
                { name: 'shadow', sourceInfo: { ...origin, scope: 'project' } },
            ],
            ['put_note'],
        );
        expect(readExtensionTools(JSON.stringify(list))).toEqual([
            { name: 'put_note', source: origin.source, active: true },
            { name: 'remove_note', source: origin.source, active: false },
        ]);
        expect(readExtensionTools('not json')).toEqual([]);
    });
    it('turns a registered setup example into an action and maps a retry back to it', () => {
        const commands = [{ name: 'notes', source: 'extension', sourceInfo: origin }];
        const guide = extensionGuide(
            [
                '## Getting started',
                '1. Run `/notes connect` to link your account.',
                '2. `/notes status`',
                '3. Use `/notes login hidden`.',
                'Run `/other authorize`.',
            ].join('\n'),
        );
        const actions = setupActions(commands, guide);
        expect(actions.map((a) => a.label)).toEqual(['Connect Notes', 'Check status']);
        expect(setupReply('No account. Run `/notes connect` to sign in.', actions)).toEqual({
            next: '/notes connect',
            text: 'No account. Choose Connect Notes to sign in.',
        });
        expect(
            setupReply(
                'Cancelled. You can run /notes connect again whenever you’re ready.',
                actions,
            ).text,
        ).not.toContain('/notes');
        expect(setupReply('Do not run /notes connect.', actions).next).toBeUndefined();
        expect(setupReply('Use /other authorize.', actions).next).toBeUndefined();
        expect(
            ['/notes connect --id', '/notes login;', '/notes login\n/other', '/notes #hidden'].some(
                isSetupCommand,
            ),
        ).toBe(false);
        expect(isSetupCommand('/notes login')).toBe(true);
    });
    it('uses the same actions for any package and keeps full diagnostics out of the way', () => {
        const guide = extensionGuide(
            '## Setup\n/reader onboard\n/reader authorize\n/reader doctor',
        );
        const commands = [{ name: 'reader', source: 'extension', sourceInfo: origin }];
        const actions = setupActions(commands, guide);
        expect(actions.map((a) => a.label)).toEqual([
            'Set up Reader',
            'Authorize',
            'Check connection',
        ]);
        const feedback = setupReply(
            'Connection failed. ' + 'Details. '.repeat(44) + 'Run /reader onboard.',
            actions,
        );
        expect(feedback.next).toBe('/reader onboard');
        expect(feedback.text).toContain('Choose Set up Reader');
        expect(feedback.text).not.toContain('/reader');
        expect(
            setupActions(
                [{ ...commands[0]!, sourceInfo: { ...origin, source: 'npm:reader-next' } }],
                guide,
            ),
        ).toEqual(actions);
    });
    it('picks platform steps and ignores installation, links, shell examples, and unrelated sections', () => {
        const doc = [
            '# Notes',
            '## Getting started',
            'Read [this](https://invalid/).',
            '### 1. Install the Pi extension',
            'Run this in a terminal',
            'pi install npm:notes',
            '### 2. Configure',
            '```bash',
            'curl example | sh',
            '```',
            '```text',
            '/notes setup',
            '```',
            '- **macOS:** Use Finder.',
            '- **Windows/Linux:** Open the folder.',
            'API_KEY=mykey',
            '## Usage',
            'Not a setup step',
        ].join('\n');
        const guide = extensionGuide(doc, 'windows');
        expect(guide.text).toBe(
            'Read this.\nConfigure\n/notes setup\nWindows/Linux: Open the folder.',
        );
        expect(guide.commands).toEqual(['/notes setup']);
        expect(extensionGuide(doc, 'macos').text).toContain('Use Finder');
    });
});
