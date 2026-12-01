import { describe, expect, it } from 'vitest';
import { highlight, linkTarget, sectionsOf, snippet } from '../src/manual-words';

describe('reading a manual page', () => {
    const page = `---
title: Desktop app
---

Intro text.

## Install

Get it.

\`\`\`sh
## not a heading in code
\`\`\`

### macOS

Drag it.
`;

    it('cuts a page at its headings, not inside code, with the docs’ anchors', () => {
        expect(sectionsOf(page, 'desktop').map((s) => s.id)).toEqual([
            'desktop',
            'desktop#install',
            'desktop#macos',
        ]);
        expect(sectionsOf(page, 'desktop')[0]!.markdown).toBe('Intro text.');
        expect(sectionsOf(page, 'desktop')[1]!.markdown).toContain('## not a heading in code');
    });

    it('reads links between docs pages here, and opens others in the browser', () => {
        expect(linkTarget('./channels-and-signals.md#throttle', 'desktop')).toEqual({
            kind: 'docs',
            id: 'channels-and-signals#throttle',
        });
        expect(linkTarget('#install', 'desktop')).toEqual({ kind: 'docs', id: 'desktop#install' });
        expect(linkTarget('https://sedge.sh/docs/agents', 'desktop')).toEqual({
            kind: 'docs',
            id: 'agents',
        });
        expect(linkTarget('https://github.com/sedge-hq/sedge', 'desktop')).toEqual({
            kind: 'external',
            url: 'https://github.com/sedge-hq/sedge',
        });
    });
});

describe('search results', () => {
    it('marks the words searched for', () => {
        expect(highlight('Throttle quiets a noisy signal', 'noisy throttle')).toEqual([
            { text: 'Throttle', hit: true },
            { text: ' quiets a ', hit: false },
            { text: 'noisy', hit: true },
            { text: ' signal', hit: false },
        ]);
    });

    it('shows a plain line as the snippet', () => {
        expect(snippet('**`debounce`**: wait [until](./x.md) quiet')).toBe(
            'debounce: wait until quiet',
        );
    });
});
