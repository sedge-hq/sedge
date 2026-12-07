import { Script } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
    evalValue,
    findScript,
    nextZoom,
    readTabs,
    selectionScript,
    shortcutFor,
    zoomScript,
} from '../src/browser-keys';

describe('the Browser pane as a browser', () => {
    it('lists the tabs the stream sends, and leaves out what is not a page', () => {
        expect(
            readTabs({
                type: 'tabs',
                tabs: [
                    {
                        tabId: 't1',
                        title: 'Example',
                        url: 'https://example.com/',
                        active: true,
                        type: 'page',
                    },
                    { tabId: 't2', title: '', url: 'https://a.test/', active: false },
                    { tabId: 't3', title: 'worker', url: '', type: 'service_worker' },
                    { nope: true },
                ],
            }),
        ).toEqual([
            { tabId: 't1', title: 'Example', url: 'https://example.com/', active: true },
            // A tab without a title goes by its address.
            { tabId: 't2', title: 'https://a.test/', url: 'https://a.test/', active: false },
        ]);
        expect(readTabs({ type: 'tabs' })).toEqual([]);
    });

    it("knows a browser's shortcuts, and leaves the others to the page", () => {
        expect(shortcutFor('l')).toBe('address');
        expect(shortcutFor('T')).toBe('newTab');
        expect(shortcutFor('[')).toBe('back');
        expect(shortcutFor(']')).toBe('forward');
        expect(shortcutFor('f')).toBe('find');
        expect(shortcutFor('=')).toBe('zoomIn');
        expect(shortcutFor('v')).toBe('paste');
        // ⇧⌘W is the window's, not the tab's.
        expect(shortcutFor('w', true)).toBeNull();
        expect(shortcutFor('b')).toBeNull();
    });

    it('zooms in steps, held to their ends, and back to the page as it was', () => {
        expect(nextZoom(1, 1)).toBe(1.1);
        expect(nextZoom(1, -1)).toBe(0.9);
        expect(nextZoom(3, 1)).toBe(3);
        expect(nextZoom(0.5, -1)).toBe(0.5);
        expect(zoomScript(1)).toContain('= ""');
        expect(zoomScript(1.25)).toContain('= "1.25"');
    });

    it('asks the page with scripts that compile, and reads what they give back', () => {
        for (const script of [selectionScript, findScript('a "quoted" word'), zoomScript(1.5)])
            expect(() => new Script(script)).not.toThrow();
        expect(evalValue(JSON.stringify({ success: true, data: { result: 'picked text' } }))).toBe(
            'picked text',
        );
        expect(evalValue('not json')).toBeNull();
    });
});
